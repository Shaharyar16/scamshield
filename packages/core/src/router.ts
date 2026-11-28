// The hybrid pipeline. Core decides WHAT runs WHERE; apps provide the Firebase adapters.

import type { CheckOptions, CheckResult, ModelAdapters, RedFlag, RulesReason, SecondOpinion, ScamCategory, Verdict, Language } from "./types.ts";
import { analyzeHeuristics, rulesVerdict } from "./heuristics.ts";
import { maskText, unmask, containsPii } from "./redact.ts";
import { detectNames, mergeNames } from "./names.ts";
import { verdictPrompt, secondOpinionPrompt } from "./prompts.ts";
import { verdictSchema, secondOpinionSchema, CATEGORIES } from "./schema.ts";

export class PrivacyViolation extends Error {}

interface RawVerdict {
  verdict?: string; confidence?: number; category?: string;
  redFlags?: { quote?: string; reason?: string }[];
  advice?: string; names?: string[]; language?: string;
}

/** Tolerant JSON parse: small models sometimes wrap JSON in code fences or add text. */
export function parseJson<T>(text: string): T {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "");
  try { return JSON.parse(trimmed) as T; } catch { /* fall through */ }
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1)) as T;
  throw new Error("Model did not return JSON");
}

function clamp01(n: unknown, fallback = 0.5): number {
  const v = typeof n === "number" && Number.isFinite(n) ? n : fallback;
  return Math.max(0, Math.min(1, v > 1 ? v / 100 : v));
}

/**
 * Keep only red flags whose quote really appears in the message (so underlines are honest).
 * On the masked path the model quotes placeholders ("send to [PHONE_1]"): `map` swaps them back first.
 * This runs on the client only.
 */
function cleanFlags(flags: RawVerdict["redFlags"], message: string, map?: Record<string, string>): RedFlag[] {
  const lower = message.toLowerCase();
  return (flags ?? [])
    .filter((f): f is RedFlag => typeof f?.quote === "string" && typeof f?.reason === "string" && !!f.quote && !!f.reason)
    .map((f) => (map ? { quote: unmask(f.quote, map), reason: unmask(f.reason, map) } : { quote: f.quote, reason: f.reason }))
    .filter((f) => lower.includes(f.quote.toLowerCase()))
    .slice(0, 4);
}

/** Names that really appear in the message (drops placeholders and anything the model made up). */
function namesInMessage(names: readonly string[], message: string): string[] {
  const lower = message.toLowerCase();
  return mergeNames(names).filter((n) => lower.includes(n.toLowerCase()));
}

/**
 * @param map redaction map when the model saw masked text; used to unmask quotes/advice on the client.
 */
export function normalizeVerdict(raw: RawVerdict, message: string, map?: Record<string, string>) {
  const verdict: Verdict = raw.verdict === "scam" || raw.verdict === "suspicious" || raw.verdict === "safe" ? raw.verdict : "suspicious";
  const category = (CATEGORIES as readonly string[]).includes(raw.category ?? "") ? (raw.category as ScamCategory) : verdict === "safe" ? "none" : "other";
  const language: Language = raw.language === "en" || raw.language === "roman_urdu" || raw.language === "urdu" ? raw.language : "other";
  return {
    verdict,
    confidence: clamp01(raw.confidence),
    category,
    redFlags: cleanFlags(raw.redFlags, message, map),
    advice: (map ? unmask(raw.advice ?? "", map) : raw.advice ?? "").trim() || (verdict === "safe" ? "No action needed." : "Don't reply or share any codes until you've checked another way."),
    names: Array.isArray(raw.names) ? raw.names.filter((n) => typeof n === "string") : [],
    language,
  };
}

export interface CheckOutput {
  result: CheckResult;
  /**
   * Names to mask later (second opinion, reports): found on-device by Nano and/or by the local detector.
   * Kept on the client. Never sent anywhere.
   */
  names: string[];
}

/**
 * Stage 0 + Stage 1. Never sends unmasked text to the cloud.
 */
export async function checkMessage(message: string, models: ModelAdapters, opts: CheckOptions = {}): Promise<CheckOutput> {
  const now = opts.now ?? (() => performance.now());
  const t0 = now();
  const h = analyzeHeuristics(message, opts.extraKeywords);

  if (!h.needsModel) {
    return {
      names: [],
      result: {
        verdict: "safe", confidence: 0.9, category: "none", redFlags: [], advice: "Looks like a normal message.",
        language: h.language, source: "rules", latencyMs: Math.round(now() - t0), signals: h.signals, stage: 0,
        reason: "ordinary",
      },
    };
  }

  let text: string | undefined;
  let ranOnDevice = false;
  let sentToCloud: string | undefined;
  let map: Record<string, string> | undefined;
  const detected = detectNames(message);
  const available = await models.isOnDeviceAvailable();
  const rulesOnly = (reason: RulesReason): CheckOutput =>
    ({ names: detected, result: { ...rulesOnlyVerdict(h, Math.round(now() - t0)), reason } });

  if (available) {
    // Raw text only ever goes to the ONLY_ON_DEVICE adapter, which cannot reach the cloud.
    try {
      text = (await models.runOnDevice(verdictPrompt(message, h.signals), verdictSchema)).text;
      ranOnDevice = true;
    } catch {
      text = undefined; // on-device failed: fall through to the masked hybrid path
    }
  }

  if (text === undefined) {
    const gate = cloudGate(opts);
    if (gate !== "ok") {
      // Can't check privately and the cloud isn't allowed: rules-only verdict.
      return rulesOnly(available ? "model_error" : gate === "disabled" ? "on_device_unavailable" : "cloud_not_allowed");
    }
    // PREFER_ON_DEVICE may run in the cloud: mask first (privacy invariant).
    // Nano isn't there to find names, so the local detector supplies them.
    const r = maskText(message, detected);
    if (containsPii(r.masked, r.map)) throw new PrivacyViolation("Masking failed; refusing to send to the cloud.");
    sentToCloud = r.masked;
    map = r.map;
    try {
      const res = await models.runHybrid(verdictPrompt(r.masked, h.signals), verdictSchema);
      text = res.text;
      ranOnDevice = res.ranOnDevice ?? false;
    } catch {
      return rulesOnly("model_error");
    }
  }

  let raw: RawVerdict;
  try { raw = parseJson<RawVerdict>(text); } catch { return rulesOnly("model_error"); }
  const v = normalizeVerdict(raw, message, map);
  // On the masked path the model never saw real names (only placeholders), so don't trust its list.
  const names = map ? detected : mergeNames(namesInMessage(v.names, message), detected);

  return {
    names,
    result: {
      verdict: v.verdict, confidence: v.confidence, category: v.category, redFlags: v.redFlags, advice: v.advice,
      language: v.language, source: ranOnDevice ? "on-device" : "cloud", latencyMs: Math.round(now() - t0),
      signals: h.signals, stage: 1, sentToCloud: ranOnDevice ? undefined : sentToCloud,
    },
  };
}

/** Thrown by secondOpinion when the cloud may not be used. */
export class CloudDisabled extends Error {
  /** disabled = switched off (Remote Config); needs_confirmation = user asked to be asked first. */
  readonly reason: "disabled" | "needs_confirmation";
  constructor(reason: "disabled" | "needs_confirmation") {
    super(reason === "disabled" ? "Cloud checks are switched off." : "The user must confirm before a cloud check.");
    this.name = "CloudDisabled";
    this.reason = reason;
  }
}

/** May this call use a model that can run in the cloud? */
export function cloudGate(opts: CheckOptions = {}): "ok" | "disabled" | "needs_confirmation" {
  if (opts.cloudEscalationEnabled === false) return "disabled";
  if (opts.askBeforeCloud && !opts.userConfirmed) return "needs_confirmation";
  return "ok";
}

/** Should we automatically ask the cloud for a second opinion? */
export function shouldEscalate(r: CheckResult, opts: CheckOptions = {}): boolean {
  // Automatic escalation never happens when the user wants to be asked (userConfirmed is for explicit taps).
  if (opts.cloudEscalationEnabled === false || opts.askBeforeCloud) return false;
  if (r.source !== "on-device") return false;
  if (r.language === "urdu" || r.language === "other") return true;
  return r.verdict !== "safe" && r.confidence < (opts.escalationThreshold ?? 0.6);
}

/**
 * Stage 2: cloud second opinion. Masks on the client, sends only placeholders, unmasks the answer locally.
 */
export async function secondOpinion(message: string, first: CheckResult, names: string[], models: ModelAdapters, opts: CheckOptions = {}): Promise<SecondOpinion> {
  const gate = cloudGate(opts);
  if (gate !== "ok") throw new CloudDisabled(gate);
  const now = opts.now ?? (() => performance.now());
  const t0 = now();
  const r = maskText(message, names);
  if (containsPii(r.masked, r.map)) throw new PrivacyViolation("Masking failed; refusing to send to the cloud.");
  const res = await models.runCloud(secondOpinionPrompt(r.masked, first.verdict, first.category), secondOpinionSchema);
  const raw = parseJson<RawVerdict & { title?: string; explanation?: string; steps?: unknown[]; reportTo?: unknown[] }>(res.text);
  const v = normalizeVerdict({ verdict: raw.verdict, confidence: raw.confidence, category: raw.category }, message);
  const strings = (xs: unknown[] | undefined) => (Array.isArray(xs) ? xs : []).filter((x): x is string => typeof x === "string");
  return {
    verdict: v.verdict,
    confidence: v.confidence,
    category: v.category,
    title: unmask(raw.title ?? "Here's what we found.", r.map),
    explanation: unmask(raw.explanation ?? "", r.map),
    steps: strings(raw.steps).map((s) => unmask(s, r.map)).slice(0, 5),
    reportTo: strings(raw.reportTo).map((s) => unmask(s, r.map)).slice(0, 3),
    maskedPayload: r.masked,
    stage: 2,
    latencyMs: Math.round(now() - t0),
  };
}

/** Rules-only result, used when no model may run privately and the cloud is not allowed. */
export function rulesOnlyVerdict(h: ReturnType<typeof analyzeHeuristics>, latencyMs: number): CheckResult {
  const { verdict, confidence, category } = rulesVerdict(h);
  return {
    verdict, confidence, category,
    redFlags: [], advice: verdict === "safe" ? "No obvious warning signs." : "Be careful: don't share codes or send money until you've checked another way.",
    language: h.language, source: "rules", latencyMs, signals: h.signals, stage: 0,
  };
}
