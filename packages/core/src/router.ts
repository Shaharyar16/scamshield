// The hybrid pipeline. Core decides WHAT runs WHERE; apps provide the Firebase adapters.

import type { Calibration, CheckOptions, CheckResult, LearnedInfo, ModelAdapters, RedFlag, RulesReason, SecondOpinion, ScamCategory, Verdict, Language } from "./types.ts";
import { learnedCheck, blendLearned, LEARNED_SHIPS, LEARNED_THRESHOLD, type LearnedResult } from "./learned.ts";
import { analyzeHeuristics, rulesVerdict, guessCategory, findLinks, pickByPriority, RULE_THRESHOLDS, HARD_EVIDENCE, STRONG_SIGNALS, NOT_WARNING_SIGNALS } from "./heuristics.ts";
import { analyzeLink } from "./links.ts";
import { maskText, unmask, containsPii } from "./redact.ts";
import { detectNames, mergeNames } from "./names.ts";
import { signalLabel, nextStepFor } from "./labels.ts";
import { stripUnverifiedContacts, stripUnverifiedList, GENERIC_REPORT_TO } from "./sanitize.ts";
import { guardUrduReply } from "./urduReply.ts";
import { verdictPrompt, secondOpinionPrompt } from "./prompts.ts";
import { verdictSchema, secondOpinionSchema, CATEGORIES } from "./schema.ts";

export { PrivacyViolation } from "./errors.ts";
import { PrivacyViolation } from "./errors.ts";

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
    .map((f) => ({ quote: f.quote, reason: tidySentence(f.reason) }))
    .filter((f) => lower.includes(f.quote.toLowerCase()))
    .slice(0, 4);
}

/**
 * One plain sentence from a model's reason or advice (QA3-P1-03): "Do not click the link; your wallet will
 * likely be compromised" -> "Do not click the link." Keeps the first clause of a semicolon chain, starts with a
 * capital letter and ends with a full stop. Empty in, empty out.
 */
export function tidySentence(text: string): string {
  let t = text.replace(/\s+/g, " ").trim();
  const semi = t.search(/\s*[;؛]\s*/u);
  if (semi > 0) t = t.slice(0, semi).trim();
  t = t.replace(/[,:\-–—\s]+$/u, "");
  if (!t) return "";
  t = t.charAt(0).toUpperCase() + t.slice(1);
  return /[.!?۔]["”’)]?$/u.test(t) ? t : `${t}.`;
}

/** Strong stage-0 signs a model result must never leave out (QA3-P1-03: Nano dropped "enter your 4-digit PIN"). */
export const MUST_SHOW_SIGNALS: readonly string[] = ["credential_ask", "whatsapp_code", "cnic_ask", "money_to_number",
  "fee_to_release", "upfront_fee", "suspicious_domain", "lookalike_domain", "short_link"];

/**
 * Adds the strong stage-0 signs (MUST_SHOW_SIGNALS) the model left out, as extra red flags with the rules' exact
 * quote and plain reason. A sign counts as covered when a model flag's quote overlaps it in the message.
 * Keeps at most `max` flags: when full, the model's last flags make room. Client-side only (quotes are raw text).
 */
export function addMissingRuleFlags(flags: readonly RedFlag[], matches: readonly { signal: string; quote: string }[], message: string, max = 4): RedFlag[] {
  const lower = message.toLowerCase();
  const span = (q: string): [number, number] => { const i = lower.indexOf(q.toLowerCase()); return [i, i + q.length]; };
  const out: (RedFlag & { added?: boolean })[] = [...flags];
  for (const m of matches) {
    if (!MUST_SHOW_SIGNALS.includes(m.signal)) continue;
    const [a, b] = span(m.quote);
    if (a < 0) continue;
    const covered = out.some((f) => { const [c, d] = span(f.quote); return c >= 0 && c < b && a < d; });
    if (covered) continue;
    const flag = { quote: m.quote, reason: signalLabel(m.signal), added: true };
    if (out.length < max) { out.push(flag); continue; }
    let i = out.length - 1;
    while (i >= 0 && out[i].added) i--;
    if (i >= 0) out[i] = flag;
  }
  return out.slice(0, max).map(({ quote, reason }) => ({ quote, reason }));
}

/**
 * The red flags of a stage-1 result, reconciled with stage 0 (QA4-P1-02: Nano's flags were wrong, duplicated,
 * mislabelled and fewer than the quick look's). Client-side only (quotes are raw text).
 * - A model flag whose quote overlaps a rule match becomes that rule's sign: the rule's exact quote and plain
 *   label (the most important rule when several overlap). Model wording is kept only where no rule matched.
 * - A model flag on a harmless link (rated "low") is dropped; so is any quote not in the message.
 * - Duplicates go: one flag per rule, no overlapping quotes.
 * - The MUST_SHOW_SIGNALS the model missed are added, then the quick look's own picks fill the rest.
 * - At most `max`, chosen by importance (hard evidence, strong signs, the model's own flags, the rest), then
 *   ordered by position for numbering.
 */
export function reconcileFlags(flags: readonly RedFlag[], h: Pick<ReturnType<typeof analyzeHeuristics>, "matches" | "candidates">, message: string, max = 4): RedFlag[] {
  const lower = message.toLowerCase();
  const cands: NonNullable<typeof h.candidates> = h.candidates ?? h.matches.map((m) => ({ ...m, index: message.indexOf(m.quote) })).filter((m) => m.index >= 0);
  const overlaps = (a: number, b: number, c: number, d: number) => a < d && c < b;
  const lowLinks = findLinks(message).filter((l) => analyzeLink(l, undefined, () => 0).risk === "low")
    .map((l) => [message.indexOf(l), message.indexOf(l) + l.length] as const).filter(([a]) => a >= 0);
  type Item = { signal?: string; quote: string; reason: string; index: number };
  const items: Item[] = [];
  const add = (it: Item) => {
    if (it.signal && items.some((x) => x.signal === it.signal)) return;
    if (items.some((x) => x.index === it.index && x.quote.toLowerCase() === it.quote.toLowerCase())) return;
    items.push(it);
  };
  const fromRule = (c: { signal: string; quote: string; index: number }): Item => ({ signal: c.signal, quote: c.quote, reason: signalLabel(c.signal), index: c.index });
  for (const f of flags) {
    const i = f.quote ? lower.indexOf(f.quote.toLowerCase()) : -1;
    if (i < 0) continue;
    const end = i + f.quote.length;
    const hit = pickByPriority(cands.filter((c) => overlaps(i, end, c.index, c.index + c.quote.length) ||
      (c.span !== undefined && overlaps(i, end, c.span[0], c.span[1]))), 1)[0];
    if (hit) add(fromRule(hit));
    else if (!lowLinks.some(([a, b]) => overlaps(i, end, a, b))) add({ quote: f.quote, reason: f.reason, index: i });
  }
  for (const c of cands) if (MUST_SHOW_SIGNALS.includes(c.signal)) add(fromRule(c));
  for (const m of h.matches) { const c = cands.find((x) => x.signal === m.signal); if (c) add(fromRule(c)); }
  return pickByPriority(items, max).map(({ quote, reason }) => ({ quote, reason }));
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
    advice: tidySentence(stripUnverifiedContacts(map ? unmask(raw.advice ?? "", map) : raw.advice ?? "", message)) || (verdict === "safe" ? "No action needed." : "Don’t reply or share any codes until you’ve checked another way."),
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
 * Every result carries `learned` (task 9.2b): the learned first check, computed on this device from the raw text and
 * never sent anywhere. It may change a verdict only through applyLearned (ship gate; off by default).
 */
export async function checkMessage(message: string, models: ModelAdapters, opts: CheckOptions = {}): Promise<CheckOutput> {
  const out = await checkMessageStages(message, models, opts);
  return { names: out.names, result: applyLearned(out.result, learnedCheck(message), opts.learnedBlend ?? LEARNED_SHIPS) };
}

/**
 * Attaches the learned first check to a result and, only when `blend` is on (the ship gate passed), lets it raise a
 * stage-0 "safe" (source "rules") to "suspicious" ("Check first"). Never makes "scam", never lowers a verdict, never
 * touches a model verdict (on-device / cloud). `reason` keeps the rules' own value; `learned.used` says it was lifted.
 */
export function applyLearned(result: CheckResult, l: LearnedResult, blend: boolean, threshold: number = LEARNED_THRESHOLD): CheckResult {
  const r4 = (x: number) => Math.round(x * 10000) / 10000;
  const flagged = l.score >= threshold;
  const lift = blend && result.source === "rules" && blendLearned(result.verdict, l.score, true, threshold).used;
  const learned: LearnedInfo = { score: r4(l.score), threshold, flagged, used: lift, top: l.top.map((t) => ({ ...t, weight: r4(t.weight) })) };
  if (!lift) return { ...result, learned };
  return {
    ...result, verdict: "suspicious", category: "other", confidence: 0.5, redFlags: [],
    advice: nextStepFor({ verdict: "suspicious", category: "other" }) ?? "Check with the sender another way before you reply.",
    learned,
  };
}

async function checkMessageStages(message: string, models: ModelAdapters, opts: CheckOptions): Promise<CheckOutput> {
  const now = opts.now ?? (() => performance.now());
  const t0 = now();
  const h = analyzeHeuristics(message, opts.extraKeywords);

  // Plain chat, or only reassuring signs ("paid you back", a google.com/maps link) that calibration turns into
  // "safe" whatever any model says: no model call (Phase 8; same verdict, no wait, nothing sent).
  if (!h.needsModel || !modelCanChangeVerdict(h)) {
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
  const extra = (opts.extraNames ?? []).filter((n): n is string => typeof n === "string" && n.trim().length >= 2).map((n) => n.trim());
  const detected = detectNames(message);
  const available = await models.isOnDeviceAvailable();
  const rulesOnly = (reason: RulesReason): CheckOutput =>
    ({ names: detected, result: { ...rulesOnlyVerdict(h, Math.round(now() - t0)), reason } });

  /** Stage-1 output from the model's answer. `partial`: only verdict, confidence and category are known yet. */
  const finish = (raw: RawVerdict, partial = false): CheckOutput => {
    const c = calibrateVerdict(normalizeVerdict(raw, message, map), h);
    const v = c.verdict === "safe" ? c : { ...c, redFlags: reconcileFlags(c.redFlags, h, message) };
    // On the masked path the model never saw real names (only placeholders), so don't trust its list.
    const names = map ? detected : mergeNames(namesInMessage(v.names, message), detected);
    // No model advice yet: the category's own next step (the quick look's copy).
    const advice = partial && v.verdict !== "safe" ? (nextStepFor(v) ?? v.advice) : v.advice;
    return {
      names,
      result: {
        verdict: v.verdict, confidence: v.confidence, category: v.category, redFlags: v.redFlags, advice,
        language: reconcileLanguage(v.language, h), source: ranOnDevice ? "on-device" : "cloud", latencyMs: Math.round(now() - t0),
        signals: h.signals, stage: 1, sentToCloud: ranOnDevice ? undefined : sentToCloud,
        ...(v.calibrated ? { calibrated: v.calibrated } : {}),
        ...(partial ? { partial: true as const } : {}),
      },
    };
  };
  /** The early verdict as the final answer (the details never came): same verdict, no longer `partial`. */
  const settle = (e: CheckOutput): CheckOutput => {
    const { partial: _partial, ...result } = e.result;
    return { names: e.names, result };
  };

  let timedOut = false;
  let early: CheckOutput | undefined;
  if (available) {
    // Raw text only ever goes to the ONLY_ON_DEVICE adapters (runOnDevice, runOnDeviceStream), which cannot reach
    // the cloud. One retry after a short pause: a fresh Nano session sometimes fails right after another prompt.
    // Still ONLY_ON_DEVICE, so the retry can't reach the cloud. Never more than one retry.
    const prompt = verdictPrompt(message, h.signals);
    // Phase 8: when the app listens, stream the answer. Verdict, confidence and category come first in the JSON, so
    // the early result (same prompt, same answer) is ready seconds before the red flags and advice.
    const listener = opts.onEarlyResult;
    const stream = listener && models.runOnDeviceStream ? models.runOnDeviceStream.bind(models) : undefined;
    let listening = true; // a stream still running after a timeout must not send a late "early" result
    const onText = (soFar: string) => {
      if (early || !listening) return;
      const f = earlyVerdictFields(soFar);
      if (!f) return;
      ranOnDevice = true;
      early = finish(f, true);
      try { listener?.(early.result); } catch { /* a UI bug must never break the check */ }
    };
    // Each attempt races a timeout: a stuck session must not hang the check. A timeout is NOT retried.
    for (let attempt = 0; attempt < 2 && text === undefined && !timedOut && !early; attempt++) {
      if (attempt > 0) await sleep(opts.onDeviceRetryDelayMs ?? 300);
      try {
        const call = stream ? stream(prompt, verdictSchema, onText) : models.runOnDevice(prompt, verdictSchema);
        text = (await withTimeout(call, opts.onDeviceTimeoutMs ?? DEFAULT_ON_DEVICE_TIMEOUT_MS)).text;
        ranOnDevice = true;
      } catch (e) {
        text = undefined; // failed twice: fall through to the masked hybrid path
        timedOut = e instanceof OnDeviceTimeout;
      }
    }
    listening = false;
    // The stream broke or stalled after the verdict: that on-device verdict is the answer (no retry, nothing sent).
    if (text === undefined && early) return settle(early);
    // After a timeout we don't silently go to the cloud: rules-only, unless the app opted in.
    if (timedOut && !opts.cloudAfterTimeout) return rulesOnly("model_timeout");
  }

  if (text === undefined) {
    const gate = cloudGate(opts);
    if (gate !== "ok") {
      // Can't check privately and the cloud isn't allowed: rules-only verdict.
      return rulesOnly(available ? (timedOut ? "model_timeout" : "model_error") : gate === "disabled" ? "on_device_unavailable" : "cloud_not_allowed");
    }
    // PREFER_ON_DEVICE may run in the cloud: mask first (privacy invariant).
    // Nano isn't there to find names, so the local detector supplies them.
    const r = maskText(message, detected, extra);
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
  try { raw = parseJson<RawVerdict>(text); } catch { return early ? settle(early) : rulesOnly("model_error"); }
  return finish(raw);
}

/**
 * Phase 8: verdict, confidence and category from a model answer that is still streaming, once all three values are
 * complete (a number only once something follows it, so "0.9" isn't taken before "0.95" arrives). Any key order.
 * Quotes escaped inside string values can't match. Null until then.
 */
export function earlyVerdictFields(text: string): { verdict: string; confidence: number; category: string } | null {
  const verdict = /(?<!\\)"verdict"\s*:\s*"([a-z_]*)"/.exec(text)?.[1];
  const category = /(?<!\\)"category"\s*:\s*"([a-z_]*)"/.exec(text)?.[1];
  const num = /(?<!\\)"confidence"\s*:\s*(-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)\s*[,}\s]/.exec(text)?.[1];
  if (verdict === undefined || category === undefined || num === undefined) return null;
  return { verdict, confidence: Number(num), category };
}

/**
 * Phase 8: false when no model answer can change the verdict, so stage 1 is skipped: stage 0 found no warning sign
 * and no Remote Config keyword, only reassurance ("paid you back", "No payment is due") and/or harmless links
 * (google.com/maps). calibrateVerdict then turns any model verdict into "safe" (steps 0b and A). Urdu-script text
 * always goes to the model (its language escalation needs an on-device result). A test proves "whatever the model
 * says" over every fixture.
 */
export function modelCanChangeVerdict(h: Pick<ReturnType<typeof analyzeHeuristics>, "signals" | "language">): boolean {
  if (h.language === "urdu") return true;
  if (h.signals.some((s) => s.startsWith("keyword:") || !NOT_WARNING_SIGNALS.includes(s))) return true;
  return !(h.signals.includes("low_risk_link") || h.signals.includes("reassurance"));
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
  // Language escalation only for Urdu script (stage 0 decides; see reconcileLanguage). A model's
  // "other" for plain English text must not send it to the cloud.
  if (r.language === "urdu") return true;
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
  const r = maskText(message, names, opts.extraNames ?? []);
  if (containsPii(r.masked, r.map)) throw new PrivacyViolation("Masking failed; refusing to send to the cloud.");
  const res = await models.runCloud(secondOpinionPrompt(r.masked, first.verdict, first.category, opts.replyLang), secondOpinionSchema);
  const raw = parseJson<RawVerdict & { title?: string; explanation?: string; steps?: unknown[]; reportTo?: unknown[] }>(res.text);
  const v = normalizeVerdict({ verdict: raw.verdict, confidence: raw.confidence, category: raw.category }, message);
  const strings = (xs: unknown[] | undefined) => (Array.isArray(xs) ? xs : []).filter((x): x is string => typeof x === "string");
  // Unmask on the client, then drop phone numbers / short codes / URLs / emails the model added
  // that weren't in the user's message: we can't verify them.
  let text = {
    title: stripUnverifiedContacts(unmask(raw.title ?? "", r.map), message) || "Here’s what we found.",
    explanation: stripUnverifiedContacts(unmask(raw.explanation ?? "", r.map), message),
    steps: stripUnverifiedList(strings(raw.steps).map((s) => unmask(s, r.map)), message).slice(0, 5),
    reportTo: reportToOrGeneric(stripUnverifiedList(strings(raw.reportTo).map((s) => unmask(s, r.map)), message).slice(0, 3), strings(raw.reportTo).length),
  };
  // Urdu reader: never Roman Urdu, English or an internal id (real-world QA 2026-11-30, urduReply.ts).
  if (opts.replyLang === "ur") {
    const { title, explanation, steps, reportTo } = guardUrduReply({ ...text, verdict: v.verdict, category: v.category }, Object.values(r.map));
    text = { title, explanation, steps, reportTo };
  }
  return {
    verdict: v.verdict,
    confidence: v.confidence,
    category: v.category,
    ...text,
    maskedPayload: r.masked,
    stage: 2,
    latencyMs: Math.round(now() - t0),
  };
}

/** Below this model confidence, a verdict without any rule evidence is calibrated down one step. */
export const CALIBRATION_MAX_CONFIDENCE = 0.8; // inclusive: Nano often answers exactly 0.8 on ordinary chat

/**
 * Combine the model's verdict with stage-0 evidence (small models over-flag ordinary chat, e.g.
 * "Can you call me when you're free? Need to discuss the plan for Eid." → suspicious).
 * Only for Latin-script text (our Urdu-script rules are thinner), only when the model is not very sure
 * (confidence < 0.8) and stage 0 found NO strong signal and scored below the suspicious threshold:
 *   suspicious → safe;  scam → suspicious.
 * Never touches a verdict backed by strong signals. It never upgrades, with one exception (the floor below):
 * a fee or money demand plus a scam-looking link is a "scam" even when the model says "suspicious".
 */
export function calibrateVerdict<T extends { verdict: Verdict; confidence: number; category: ScamCategory; redFlags: RedFlag[]; advice: string }>(
  v: T, h: Pick<ReturnType<typeof analyzeHeuristics>, "score" | "signals" | "script" | "risk">,
): T & { calibrated?: Calibration } {
  if (v.verdict === "safe") return v; // never upgrade a "safe"
  // Weak signs only (urgency, a bank or app word, a bare "OTP" mention...) or none at all: never a warning, whatever
  // the model says. Real WhatsApp false alarm 2026-11-30: "Sir ka abhi reply aya come at 2" got "Check first".
  if (!h.risk && !h.signals.some((s) => s.startsWith("keyword:"))) {
    // Keep the more specific reason when there is one (a harmless link, money that already moved, a code notice).
    const reason: Calibration["reason"] = h.signals.includes("low_risk_link") ? "low_risk_link" : h.signals.includes("reassurance") ? "reassurance"
      : h.signals.includes("safety_notice") ? "safety_notice" : "weak_only";
    return { ...v, verdict: "safe" as const, category: "none" as const, redFlags: [], confidence: Math.min(v.confidence, CALIBRATED_MAX_CONFIDENCE),
      advice: "Looks like a normal message.", calibrated: { from: v.verdict, to: "safe" as const, reason } };
  }
  // A calibrated verdict never keeps a meter that contradicts it (QA4-P1-01: "Check first" + "Very sure"):
  // a step down is at most "Fairly sure"; the floor's "scam" is at least as sure as the rules alone.
  const lowered = Math.min(v.confidence, CALIBRATED_MAX_CONFIDENCE);
  const toSafe = (reason: Calibration["reason"]) => ({ ...v, verdict: "safe" as const, category: "none" as const, redFlags: [], confidence: lowered,
    advice: "Looks like a normal message.", calibrated: { from: v.verdict, to: "safe" as const, reason } });
  const toSuspicious = (reason: Calibration["reason"]) => ({ ...v, verdict: "suspicious" as const, confidence: lowered, calibrated: { from: v.verdict, to: "suspicious" as const, reason } });
  const risky = h.signals.filter((s) => !NOT_WARNING_SIGNALS.includes(s));
  const keyword = h.signals.some((s) => s.startsWith("keyword:"));

  // Floor. A fee / money demand AND a scam-looking link (".online", "-pk", "verify-") is a scam pattern on its
  // own. Nano turned the "parcel held at customs, pay here: parcel-delivery-pk.online/pay" email into "Check
  // first", and the extension then switched the fake payment link back on (QA3-P1-01). Same for a PIN / code /
  // CNIC ask with a scam-looking link or a "your account will be blocked" threat (s03, QA4-P1-01).
  if (v.verdict === "suspicious" && hasRuleFloor(h.signals)) {
    const category = v.category === "none" || v.category === "other" ? guessCategory(h.signals) : v.category;
    const confidence = Math.max(v.confidence, Math.min(0.85, 0.4 + h.score / 2)); // rulesVerdict's confidence
    return { ...v, verdict: "scam" as const, category, confidence, calibrated: { from: "suspicious" as const, to: "scam" as const, reason: "rule_floor" as const } };
  }

  // Harmless links only (every link rated "low" by the link check, e.g. google.com/maps) and no other warning
  // sign: a link alone is not a reason to warn (QA4-P1-03, "A friend shares a link" got "Check first").
  if (h.signals.includes("low_risk_link") && risky.length === 0 && !keyword) return toSafe("low_risk_link");

  // A. Reassurance ("paid you back", "No payment is due", "card was used for Rs …"): money already moved and
  //    nothing is asked. With no other warning sign it's safe; otherwise never more than "suspicious".
  //    Real Nano called n12, n15, n28, n38 and n50 scams.
  if (h.signals.includes("reassurance")) {
    if (risky.length === 0 && !keyword) return toSafe("reassurance");
    if (v.verdict === "scam") return toSuspicious("reassurance");
  }

  // B. A genuine "never share this code" notice (no link, no money ask) is never a "scam", in any script and at
  //    any confidence (n33). If the only other signs are the code / verify / urgency / bank words such notices
  //    always contain, it's safe (n13, n25, n31, n32).
  if (h.signals.includes("safety_notice")) {
    const other = risky.filter((s) => !NOTICE_WORDS.includes(s));
    if (v.verdict === "suspicious" && other.length === 0 && !keyword) return toSafe("safety_notice");
    if (v.verdict === "scam") return toSuspicious("safety_notice");
  }

  // C. A "scam" needs hard evidence: an ask for money, a code, an ID, a fee, a link, a fake payment, a new
  //    number... Without any, it's "Check first" (any script). Real Nano turned 9/15 suspicious fixtures into scams.
  if (v.verdict === "scam" && !risky.some((s) => HARD_EVIDENCE.includes(s)) && !keyword) return toSuspicious("weak_evidence");

  // D. No rule evidence at all and the model isn't very sure: one step down. Latin script, or any script when
  //    stage 0 found nothing at all (Urdu-script family chat, n17/n18/n46).
  if (v.confidence > CALIBRATION_MAX_CONFIDENCE) return v;
  if (h.script !== "latin" && h.signals.length > 0) return v;
  if (h.score >= RULE_THRESHOLDS.suspicious || risky.some((s) => STRONG_SIGNALS.includes(s)) || keyword) return v;
  return v.verdict === "suspicious" ? toSafe("no_rule_evidence") : toSuspicious("no_rule_evidence");
}

/** Stage-0 money demands that, together with a scam-looking link, make a "scam" whatever the model says. */
export const FLOOR_MONEY_SIGNALS: readonly string[] = ["upfront_fee", "fee_to_release", "money_request", "money_to_number"];
/** Link signs that count for the floor (a plain link doesn't). */
export const FLOOR_LINK_SIGNALS: readonly string[] = ["suspicious_domain", "lookalike_domain"];
/** Asks for a secret (PIN, code, password, CNIC): a scam with a scam-looking link or a blocking threat. */
export const FLOOR_SECRET_SIGNALS: readonly string[] = ["credential_ask", "whatsapp_code", "cnic_ask"];
/** What makes a secret ask a scam for the floor. */
export const FLOOR_SECRET_PARTNERS: readonly string[] = ["suspicious_domain", "lookalike_domain", "threat_block"];
/** A step down from calibration is at most this sure ("Fairly sure"). */
export const CALIBRATED_MAX_CONFIDENCE = 0.7;

/**
 * True when stage 0 alone has enough hard evidence that a model "suspicious" stays "scam":
 * a money demand + a scam-looking link, or a PIN/code/CNIC ask + a scam-looking link or a blocking threat.
 * Never for a genuine "never share this code" notice.
 */
export function hasRuleFloor(signals: readonly string[]): boolean {
  const has = (list: readonly string[]) => signals.some((s) => list.includes(s));
  if (has(FLOOR_MONEY_SIGNALS) && has(FLOOR_LINK_SIGNALS)) return true;
  return has(FLOOR_SECRET_SIGNALS) && has(FLOOR_SECRET_PARTNERS) && !signals.includes("safety_notice");
}

/** Signals a genuine code notice always carries (asks nothing of you). */
const NOTICE_WORDS: readonly string[] = ["credential_ask", "verify_update", "urgency", "impersonate_official"];

/** Default stage-1 budget. Nano on CPU took up to ~50 s on long emails (QA3), so 60 s was too tight. */
export const DEFAULT_ON_DEVICE_TIMEOUT_MS = 90_000;

/** An on-device call took longer than onDeviceTimeoutMs. */
export class OnDeviceTimeout extends Error {
  constructor(ms: number) { super(`On-device model didn't answer within ${ms} ms.`); this.name = "OnDeviceTimeout"; }
}

/** Race a promise against a timeout (the losing promise keeps running; its result is ignored). */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  if (!(ms > 0) || !Number.isFinite(ms)) return p;
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new OnDeviceTimeout(ms)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, ms)));

/** If the model suggested places to report but all had to be removed, fall back to generic wording. */
function reportToOrGeneric(clean: string[], rawCount: number): string[] {
  return clean.length || rawCount === 0 ? clean : [...GENERIC_REPORT_TO];
}

/**
 * Final language: stage 0 (script + Roman Urdu markers) is the authority on the script.
 * Latin text is never "urdu"/"other" (a small model's "other" for plain English caused needless cloud
 * escalation); Urdu-script text is "urdu". The model only decides between en and roman_urdu for Latin text.
 */
export function reconcileLanguage(model: Language, h: Pick<ReturnType<typeof analyzeHeuristics>, "language" | "script">): Language {
  if (h.language === "urdu") return "urdu";
  if (model === "en" || model === "roman_urdu") return model;
  return h.language;
}

/** Rules-only result, used when no model may run privately and the cloud is not allowed. */
export function rulesOnlyVerdict(h: ReturnType<typeof analyzeHeuristics>, latencyMs: number): CheckResult {
  const { verdict, confidence, category } = rulesVerdict(h);
  // Underline the rules' own warning signs (exact substrings of the message) with plain reasons.
  const redFlags: RedFlag[] = verdict === "safe" ? [] : h.matches.map((m) => ({ quote: m.quote, reason: signalLabel(m.signal) }));
  return {
    verdict, confidence, category,
    // One plain next step that matches the kind of scam (same copy as the web's "What to do" box).
    redFlags, advice: nextStepFor({ verdict, category }) ?? "No obvious warning signs.",
    language: h.language, source: "rules", latencyMs, signals: h.signals, stage: 0,
  };
}
