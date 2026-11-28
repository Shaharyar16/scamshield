// The hybrid pipeline. Core decides WHAT runs WHERE; apps provide the Firebase adapters.

import type { CheckOptions, CheckResult, ModelAdapters, RedFlag, SecondOpinion, ScamCategory, Verdict, Language } from "./types.ts";
import { analyzeHeuristics } from "./heuristics.ts";
import { redact, unmask, containsPii } from "./redact.ts";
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

/** Keep only red flags whose quote really appears in the message (so underlines are honest). */
function cleanFlags(flags: RawVerdict["redFlags"], message: string): RedFlag[] {
  const lower = message.toLowerCase();
  return (flags ?? [])
    .filter((f): f is RedFlag => !!f?.quote && !!f?.reason)
    .filter((f) => lower.includes(f.quote.toLowerCase()))
    .slice(0, 4);
}

export function normalizeVerdict(raw: RawVerdict, message: string) {
  const verdict: Verdict = raw.verdict === "scam" || raw.verdict === "suspicious" || raw.verdict === "safe" ? raw.verdict : "suspicious";
  const category = (CATEGORIES as readonly string[]).includes(raw.category ?? "") ? (raw.category as ScamCategory) : verdict === "safe" ? "none" : "other";
  const language: Language = raw.language === "en" || raw.language === "roman_urdu" || raw.language === "urdu" ? raw.language : "other";
  return {
    verdict,
    confidence: clamp01(raw.confidence),
    category,
    redFlags: cleanFlags(raw.redFlags, message),
    advice: (raw.advice ?? "").trim() || (verdict === "safe" ? "No action needed." : "Don't reply or share any codes until you've checked another way."),
    names: Array.isArray(raw.names) ? raw.names.filter((n) => typeof n === "string") : [],
    language,
  };
}

export interface CheckOutput {
  result: CheckResult;
  /** Names found on-device, kept on the client for masking later. Never sent anywhere. */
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
        language: "en", source: "rules", latencyMs: Math.round(now() - t0), signals: h.signals, stage: 0,
      },
    };
  }

  let text: string | undefined;
  let ranOnDevice = false;
  let sentToCloud: string | undefined;

  if (await models.isOnDeviceAvailable()) {
    // Raw text only ever goes to the ONLY_ON_DEVICE adapter, which cannot reach the cloud.
    try {
      text = (await models.runOnDevice(verdictPrompt(message, h.signals), verdictSchema)).text;
      ranOnDevice = true;
    } catch {
      text = undefined; // on-device failed: fall through to the masked hybrid path
    }
  }

  if (text === undefined) {
    if (opts.cloudEscalationEnabled === false || opts.askBeforeCloud) {
      // Can't check privately and the user doesn't allow the cloud: rules-only verdict.
      return { names: [], result: rulesOnlyVerdict(h, Math.round(now() - t0)) };
    }
    // PREFER_ON_DEVICE may run in the cloud: mask first (privacy invariant).
    const r = redact(message);
    if (containsPii(r.masked, r.map)) throw new PrivacyViolation("Masking failed; refusing to send to the cloud.");
    const res = await models.runHybrid(verdictPrompt(r.masked, h.signals), verdictSchema);
    text = res.text;
    ranOnDevice = res.ranOnDevice ?? false;
    sentToCloud = r.masked;
  }

  const v = normalizeVerdict(parseJson<RawVerdict>(text), message);

  return {
    names: v.names,
    result: {
      verdict: v.verdict, confidence: v.confidence, category: v.category, redFlags: v.redFlags, advice: v.advice,
      language: v.language, source: ranOnDevice ? "on-device" : "cloud", latencyMs: Math.round(now() - t0),
      signals: h.signals, stage: 1, sentToCloud: ranOnDevice ? undefined : sentToCloud,
    },
  };
}

/** Should we automatically ask the cloud for a second opinion? */
export function shouldEscalate(r: CheckResult, opts: CheckOptions = {}): boolean {
  if (opts.cloudEscalationEnabled === false || opts.askBeforeCloud) return false;
  if (r.source !== "on-device") return false;
  if (r.language === "urdu" || r.language === "other") return true;
  return r.verdict !== "safe" && r.confidence < (opts.escalationThreshold ?? 0.6);
}

/**
 * Stage 2: cloud second opinion. Masks on the client, sends only placeholders, unmasks the answer locally.
 */
export async function secondOpinion(message: string, first: CheckResult, names: string[], models: ModelAdapters, opts: CheckOptions = {}): Promise<SecondOpinion> {
  const now = opts.now ?? (() => performance.now());
  const t0 = now();
  const r = redact(message, names);
  if (containsPii(r.masked, r.map)) throw new PrivacyViolation("Masking failed; refusing to send to the cloud.");
  const res = await models.runCloud(secondOpinionPrompt(r.masked, first.verdict, first.category), secondOpinionSchema);
  const raw = parseJson<{ title?: string; explanation?: string; steps?: string[]; reportTo?: string[] }>(res.text);
  return {
    title: unmask(raw.title ?? "Here's what we found.", r.map),
    explanation: unmask(raw.explanation ?? "", r.map),
    steps: (raw.steps ?? []).map((s) => unmask(s, r.map)).slice(0, 5),
    reportTo: (raw.reportTo ?? []).slice(0, 3),
    maskedPayload: r.masked,
    latencyMs: Math.round(now() - t0),
  };
}

function rulesOnlyVerdict(h: ReturnType<typeof analyzeHeuristics>, latencyMs: number): CheckResult {
  const verdict: Verdict = h.score >= 0.6 ? "scam" : h.score >= 0.25 ? "suspicious" : "safe";
  return {
    verdict, confidence: Math.min(0.85, 0.4 + h.score / 2), category: verdict === "safe" ? "none" : "other",
    redFlags: [], advice: verdict === "safe" ? "No obvious warning signs." : "Be careful: don't share codes or send money until you've checked another way.",
    language: h.script === "latin" ? "en" : "urdu", source: "rules", latencyMs, signals: h.signals, stage: 0,
  };
}
