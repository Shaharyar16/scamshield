// Offscreen request handling. Runs the core pipeline with injected adapters (Firebase AI Logic in production,
// fakes in tests). This is the only place raw message text and on-device names live, and only in memory.

import {
  analyzeHeuristics, modelCanChangeVerdict, buildAskFamilyMessage, buildFamilyAlert, buildReport, canAskCloudAboutDomain, detectNames, rulesOnlyVerdict, toReportFields, checkMessage, cloudGate, CloudDisabled, linkPrompt, linkSchema, maskText, parseJson,
  containsPii, PrivacyViolation, secondOpinion, shouldEscalate,
  type CheckOptions, type CheckResult, type FamilyAlertFields, type LinkRisk, type ModelAdapters, type SecondOpinion, type Source,
} from "@scamshield/core";
import {
  errorMessage, type CheckSettings, type ErrorCode, type FamilyJoinResponse, type FamilyLookupResponse, type FeedbackResponse,
  type ModelStatus, type OffscreenRequest, type OffscreenResponseFor, type RemoteSnapshot, type ReportPreviewResponse, type Site,
} from "../lib/messages.ts";
import type { ReportWriter } from "./reports.ts";
import type { WaveReader } from "./community.ts";
import { isQuotaError } from "../lib/cloudModels.ts";

/** Built-in defaults (= remoteconfig.template.json); Remote Config values replace them when available. */
export const CONFIG_DEFAULTS = { escalationThreshold: 0.6, cloudEscalationEnabled: true } satisfies CheckOptions;
/** link-check.md: the on-device read of a domain gets at most this long. */
export const LINK_MODEL_TIMEOUT_MS = 3000;
/**
 * QA2-P1-02: the on-device verdict gets this long. Core bounds stage 1 itself (`onDeviceTimeoutMs`, reason
 * "model_timeout", never falls back to the cloud); this handler races a little longer as a backstop and then
 * answers with the instant rules result, so a stuck Gemini Nano never leaves a message "checking" forever.
 */
export const ON_DEVICE_TIMEOUT_MS = 90_000;
const BACKSTOP_EXTRA_MS = 5_000;
/**
 * QA3-P0-01: after a timeout, keep waiting this much longer for Gemini Nano's answer and upgrade the card when it
 * comes (the quick card already protects the user meanwhile). One verdict runs at a time, so the next message's
 * budget only starts once this call has finished.
 */
export const LATE_ANSWER_MS = 120_000;

/** An on-device verdict that arrived after the timeout (QA3-P0-01). */
export interface LateAnswer {
  result: CheckResult;
  askFirst?: boolean;
  cloudPreview?: string;
}

/** Chat-list previews (2a) get at most this long with Gemini Nano; then the rules verdict stands. */
export const PREVIEW_TIMEOUT_MS = 30_000;

/** report-flow.md: words the user hid for a report are forgotten after this long, or on submit. */
export const REPORT_SESSION_MS = 10 * 60_000;

/** SHA-256 hex of the masked text (duplicate guard; the hash is all the SW keeps). */
export async function reportHash(maskedText: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(maskedText));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

interface Entry {
  text: string;
  names: string[];
  result: CheckResult;
  site: Site;
  /** Cloud help for this message needs a tap ("Check with Gemini in the cloud (masked)"). */
  askFirst: boolean;
  /** Second opinion, done or in flight (automatic escalation starts it in the background). */
  opinion?: Promise<SecondOpinion>;
}

/** Firestore side of the family circle (offscreen/family.ts in production). */
export interface FamilyBackend {
  lookup(code: string): Promise<FamilyLookupResponse>;
  join(code: string, deviceLabel: string): Promise<FamilyJoinResponse>;
  leave(familyId: string): Promise<FeedbackResponse>;
  send(familyId: string, alert: FamilyAlertFields, caughtAt: number): Promise<FeedbackResponse>;
}

export interface OffscreenDeps {
  adapters: ModelAdapters;
  modelStatus(): Promise<ModelStatus>;
  cloudStatus(): Promise<{ auth: boolean; appCheck: boolean; error?: string }>;
  /** Active Remote Config values as CheckOptions (escalationThreshold, cloudEscalationEnabled, extraKeywords). */
  config?: () => CheckOptions;
  remoteConfig?: { snapshot(): RemoteSnapshot; refresh(): Promise<RemoteSnapshot> };
  family?: FamilyBackend;
  /** How long to keep waiting for a late on-device answer (default LATE_ANSWER_MS). */
  lateAnswerMs?: number;
  /** On-device verdict budget (default ON_DEVICE_TIMEOUT_MS). */
  onDeviceTimeoutMs?: number;
  /** Firestore `reports` writer (offscreen/reports.ts in production). */
  reports?: ReportWriter;
  /** Scam-wave read of the masked community reports (offscreen/community.ts in production). */
  wave?: WaveReader;
  now?: () => number;
  /** Told when masked text leaves the laptop for a message whose first check stayed local (for the popup split). */
  onCloudUsed?: (from: Source) => void;
  online?: () => boolean;
  /** Max messages remembered for "Why is this a scam?". Oldest are dropped first. */
  capacity?: number;
  linkTimeoutMs?: number;
}

/** Maps pipeline errors to the codes the UI has copy for. */
export function toErrorCode(e: unknown, online = true): ErrorCode {
  if (e instanceof CloudDisabled) return e.reason === "disabled" ? "cloud_disabled" : "ask_first";
  if (e instanceof PrivacyViolation) return "privacy";
  if (!online) return "offline";
  if (isQuotaError(e)) return "busy";
  if (/json|parse/i.test(errorMessage(e))) return "model";
  return "unknown";
}

const asRisk = (r: unknown): LinkRisk | null => (r === "low" || r === "check" || r === "high" ? r : null);

export function createOffscreenHandler(deps: OffscreenDeps) {
  const memory = new Map<string, Entry>();
  const capacity = deps.capacity ?? 200;
  const online = deps.online ?? (() => (typeof navigator === "undefined" ? true : navigator.onLine));
  const opts = (s?: CheckSettings, extra: CheckOptions = {}): CheckOptions => ({
    ...CONFIG_DEFAULTS, ...deps.config?.(), ...(s?.askBeforeCloud !== false ? { askBeforeCloud: true } : {}),
    ...(s?.uiLang === "ur" ? { replyLang: "ur" as const } : {}), ...extra, // null = ask (audit L3)
  });
  let linkBusy = false;
  const now = deps.now ?? Date.now;
  /** Ids the user marked "It's not a scam": a late Gemini Nano answer must not put their text back (audit L1). */
  const forgotten = new Set<string>();

  // One Gemini Nano call at a time (message verdicts and link reads). A check's budget starts when it gets the
  // model, not when it was queued, and a link read never runs while a message is waiting (QA3-P0-01).
  let modelTail: Promise<void> = Promise.resolve();
  let modelUsers = 0;
  async function acquireModel(): Promise<() => void> {
    let release!: () => void;
    const mine = new Promise<void>((r) => (release = r));
    const prev = modelTail;
    modelTail = prev.then(() => mine);
    modelUsers++;
    await prev;
    let done = false;
    return () => {
      if (done) return;
      done = true;
      modelUsers--;
      release();
    };
  }
  /** On-device answers that came after the timeout, per message id (picked up by offscreen:check-late). */
  const late = new Map<string, Promise<(LateAnswer & { replaced: Pick<CheckResult, "verdict" | "source"> }) | null>>();
  /** Extra words the user chose to hide, per message, for the open report preview. */
  const reportWords = new Map<string, { words: string[]; at: number }>();

  function wordsFor(id: string): string[] {
    const s = reportWords.get(id);
    if (!s || now() - s.at > REPORT_SESSION_MS) {
      reportWords.delete(id);
      return [];
    }
    return s.words;
  }

  /** Masked draft for a remembered message: on-device names + the user's hidden words. Never returns names or the map. */
  function draftFor(id: string, word?: string): { ok: true; draft: ReturnType<typeof buildReport>; entry: Entry } | { ok: false; error: string } {
    const entry = memory.get(id);
    if (!entry || entry.result.verdict === "safe") return { ok: false, error: "unknown_message" };
    let words = wordsFor(id);
    if (word) {
      words = [...new Set([...words, word])].slice(-20);
      reportWords.set(id, { words, at: now() });
    }
    try {
      return { ok: true, draft: buildReport(entry.text, [...entry.names, ...words], entry.result), entry };
    } catch (e) {
      if (e instanceof PrivacyViolation) return { ok: false, error: "privacy" };
      throw e;
    }
  }

  function preview(id: string, word?: string): ReportPreviewResponse {
    const d = draftFor(id, word);
    if (!d.ok) return d;
    const { maskedText, truncated, hasLongNumber, category, language } = d.draft;
    return { ok: true, maskedText, truncated, hasLongNumber, category, language, site: d.entry.site };
  }

  function remember(id: string, e: Entry) {
    memory.delete(id);
    memory.set(id, e);
    while (memory.size > capacity) memory.delete(memory.keys().next().value as string);
  }

  /** Starts a second opinion and reports the cloud use once it has actually been sent. */
  function startOpinion(entry: Entry, o: CheckOptions): Promise<SecondOpinion> {
    const p = secondOpinion(entry.text, entry.result, entry.names, deps.adapters, o).then((op) => {
      if (entry.result.source !== "cloud") deps.onCloudUsed?.(entry.result.source);
      return op;
    });
    p.catch(() => {
      if (entry.opinion === p) entry.opinion = undefined; // allow "Try again"
    });
    return p;
  }

  async function linkModel(domain: string, reasons: Parameters<typeof linkPrompt>[1]): Promise<OffscreenResponseFor["offscreen:link-model"]> {
    // Message checks come first: no link read while one is running or waiting.
    if (linkBusy || modelUsers > 0 || !(await deps.adapters.isOnDeviceAvailable())) return { ok: false, error: "unavailable" };
    const t0 = performance.now();
    linkBusy = true;
    const release = await acquireModel();
    // ONLY_ON_DEVICE, domain + rule ids only. The call may outlive the timeout; it keeps the model until it ends.
    const call = deps.adapters.runOnDevice(linkPrompt(domain, reasons), linkSchema).finally(() => {
      linkBusy = false;
      release();
    });
    const timeout = new Promise<"timeout">((r) => setTimeout(() => r("timeout"), deps.linkTimeoutMs ?? LINK_MODEL_TIMEOUT_MS));
    try {
      const res = await Promise.race([call, timeout]);
      if (res === "timeout") return { ok: false, error: "timeout" };
      const raw = parseJson<{ risk?: unknown; reason?: unknown }>(res.text);
      const risk = asRisk(raw.risk);
      if (!risk || typeof raw.reason !== "string") return { ok: false, error: "failed" };
      return { ok: true, risk, reason: raw.reason, latencyMs: Math.round(performance.now() - t0) };
    } catch {
      return { ok: false, error: "failed" };
    }
  }

  async function linkCloud(domain: string, reasons: Parameters<typeof linkPrompt>[1], s?: CheckSettings): Promise<OffscreenResponseFor["offscreen:link-cloud"]> {
    if (!canAskCloudAboutDomain(domain)) return { ok: false, error: "privacy" };
    // The "Ask Gemini about this link" tap is the consent here (domain only, no message text), so only an explicit
    // "Always ask" holds it back; the card offers that button only then (linkWatcher cloudAllowed).
    const gate = cloudGate({ ...opts(s), askBeforeCloud: s?.askBeforeCloud === true });
    if (gate === "disabled") return { ok: false, error: "cloud_disabled" };
    if (gate === "needs_confirmation") return { ok: false, error: "ask_first" };
    if (!online()) return { ok: false, error: "offline" };
    // Mask first (privacy invariant); core writes a bare host as "[link: host]", so unwrap that form.
    const masked = maskText(domain).masked;
    const sent = masked.match(/^\[link: ([^\]\s]+)\]$/)?.[1] ?? masked;
    const t0 = performance.now();
    try {
      const res = await deps.adapters.runCloud(linkPrompt(sent, reasons), linkSchema);
      const raw = parseJson<{ risk?: unknown; reason?: unknown }>(res.text);
      const risk = asRisk(raw.risk);
      if (!risk || typeof raw.reason !== "string") return { ok: false, error: "model" };
      return { ok: true, risk, reason: raw.reason, latencyMs: Math.round(performance.now() - t0), sent };
    } catch (e) {
      console.warn("Link cloud check failed", e);
      return { ok: false, error: toErrorCode(e, online()) };
    }
  }

  async function route(req: OffscreenRequest): Promise<OffscreenResponseFor[OffscreenRequest["type"]]> {
    switch (req.type) {
      case "offscreen:check": {
        // Ask first by default (QA1-P0-01, QA4-P2-07, same as the web app): nothing goes to the cloud, not even a
        // background second opinion, until the user has seen the masked text and tapped "Send the masked copy".
        // Only "Never ask" (askBeforeCloud === false) skips the question.
        let askFirst = req.settings?.askBeforeCloud !== false;
        const askFirstBefore = askFirst;
        forgotten.delete(req.id); // a new check of this message starts fresh
        const o = opts(req.settings, askFirst ? { askBeforeCloud: true } : {});
        const budget = deps.onDeviceTimeoutMs ?? ON_DEVICE_TIMEOUT_MS;
        // Ordinary chat (and reassurance-only messages, whose verdict no model can change) never reaches the model,
        // so it doesn't wait for it either.
        const h0 = analyzeHeuristics(req.text, o.extraKeywords);
        const release = h0.needsModel && modelCanChangeVerdict(h0) ? await acquireModel() : () => undefined;
        let held = false;
        let result!: CheckResult;
        let names!: string[];
        let timedOut = false;
        /** Phase 8: `result` is Gemini Nano's early verdict; its red flags and advice come as the late answer. */
        let early = false;
        let lateAnswer: Promise<LateAnswer | null> | undefined;
        try {
          // Remember the on-device call so an answer that comes after the timeout isn't thrown away.
          let inflight: Promise<{ text: string }> | undefined;
          const stream = deps.adapters.runOnDeviceStream;
          const tracked: ModelAdapters = {
            ...deps.adapters,
            runOnDevice: (p, s) => (inflight = deps.adapters.runOnDevice(p, s)),
            ...(stream ? { runOnDeviceStream: (p: string, s: object, cb: (t: string) => void) => (inflight = stream(p, s, cb)) } : {}),
          };
          // Phase 8: stream Gemini Nano's answer and answer the card with its verdict as soon as it is written.
          // Not for family-linked laptops: their masked alert is built from the final result (with Nano's names).
          let onEarly: ((r: CheckResult) => void) | undefined;
          const earlyResult = new Promise<CheckResult>((r) => (onEarly = r));
          const listen = stream && !req.family ? { onEarlyResult: (r: CheckResult) => onEarly?.(r) } : {};
          // Core bounds stage 1 itself (reason "model_timeout", nothing sent to the cloud); ours is only a backstop.
          const run = checkMessage(req.text, tracked, { ...o, onDeviceTimeoutMs: budget, ...listen });
          let timer: ReturnType<typeof setTimeout> | undefined;
          const out = await Promise.race([
            run,
            earlyResult.then((r) => ({ early: r }) as const),
            new Promise<"timeout">((r) => (timer = setTimeout(() => r("timeout"), budget + BACKSTOP_EXTRA_MS))),
          ]);
          clearTimeout(timer);
          if (out !== "timeout" && "early" in out) {
            // The verdict now; the full on-device result (same verdict, Nano's red flags, advice and names) as the
            // late answer. The model stays ours until it is done. Core's own budget bounds the rest of the call.
            early = true;
            held = true;
            result = out.early;
            names = detectNames(req.text);
            const first = out.early;
            const p = run
              .then((full) => {
                if (forgotten.has(req.id)) return null; // "It's not a scam" came first: keep nothing
                const o2 = opts(req.settings, askFirstBefore ? { askBeforeCloud: true } : {});
                const entry: Entry = { text: req.text, names: full.names, result: full.result, site: req.site, askFirst: askFirstBefore };
                if (full.result.verdict !== "safe") {
                  remember(req.id, entry);
                  if (shouldEscalate(full.result, o2)) entry.opinion = startOpinion(entry, o2);
                } else memory.delete(req.id);
                let cp: string | undefined;
                if (askFirstBefore && full.result.verdict !== "safe" && o2.cloudEscalationEnabled !== false) {
                  const r = maskText(req.text, full.names);
                  if (!containsPii(r.masked, r.map)) cp = r.masked;
                }
                return {
                  result: full.result, replaced: { verdict: first.verdict, source: first.source },
                  ...(askFirstBefore ? { askFirst: true, ...(cp !== undefined ? { cloudPreview: cp } : {}) } : {}),
                };
              })
              .catch(() => null)
              .finally(() => release());
            late.set(req.id, p);
            void p.then(() => setTimeout(() => late.delete(req.id), 60_000));
            lateAnswer = p;
          } else if (out === "timeout") {
            run.catch(() => undefined);
            const h = analyzeHeuristics(req.text, o.extraKeywords);
            result = { ...rulesOnlyVerdict(h, budget + BACKSTOP_EXTRA_MS), reason: "model_timeout" };
            names = detectNames(req.text);
            timedOut = true;
          } else {
            ({ result, names } = out);
            timedOut = result.reason === "model_timeout";
          }
          if (timedOut && inflight) {
            held = true; // the model stays ours until Nano answers (or gives up)
            const call = inflight;
            const quick = result;
            let capTimer: ReturnType<typeof setTimeout> | undefined;
            const capped = Promise.race([call, new Promise<null>((r) => (capTimer = setTimeout(() => r(null), deps.lateAnswerMs ?? LATE_ANSWER_MS)))]);
            const p = capped
              .then(async (raw) => {
                if (!raw) return null;
                // Run the same pipeline again with the answer Nano already gave (ONLY_ON_DEVICE, already checked).
                const o2 = opts(req.settings, askFirstBefore ? { askBeforeCloud: true } : {});
                const again = await checkMessage(req.text, { ...deps.adapters, isOnDeviceAvailable: async () => true, runOnDevice: async () => raw }, { ...o2, onDeviceTimeoutMs: budget });
                if (again.result.source !== "on-device") return null;
                if (forgotten.has(req.id)) return null; // "It's not a scam" came first: keep nothing
                const upgraded: Entry = { text: req.text, names: again.names, result: again.result, site: req.site, askFirst: askFirstBefore };
                if (again.result.verdict !== "safe") remember(req.id, upgraded);
                else memory.delete(req.id);
                let cp: string | undefined;
                if (askFirstBefore && again.result.verdict !== "safe" && o2.cloudEscalationEnabled !== false) {
                  const r = maskText(req.text, again.names);
                  if (!containsPii(r.masked, r.map)) cp = r.masked;
                }
                return {
                  result: again.result, replaced: { verdict: quick.verdict, source: quick.source },
                  ...(askFirstBefore ? { askFirst: true, ...(cp !== undefined ? { cloudPreview: cp } : {}) } : {}),
                };
              })
              .catch(() => null)
              .finally(() => {
                clearTimeout(capTimer);
                release();
              });
            late.set(req.id, p);
            void p.then(() => setTimeout(() => late.delete(req.id), 60_000));
            lateAnswer = p;
          }
        } finally {
          if (!held) release();
        }
        // After a timeout the masked cloud check is offered, never sent on its own.
        if (timedOut) askFirst = true;
        const entry: Entry = { text: req.text, names, result, site: req.site, askFirst };
        let alert: FamilyAlertFields | undefined;
        if (result.verdict !== "safe") {
          remember(req.id, entry); // safe messages are never explained
          // Low-confidence or Urdu-script on-device verdicts get a masked cloud second opinion in the
          // background; the card's "Why is this a scam?" picks it up. The check result is not held back.
          // An early verdict waits for the full result (and Nano's names, for masking) before any cloud call.
          if (!timedOut && !early && shouldEscalate(result, o)) entry.opinion = startOpinion(entry, o);
        }
        if (req.family && result.verdict === "scam") {
          try {
            // Masked here, next to the raw text and on-device names; only this leaves the document.
            alert = buildFamilyAlert(req.text, result, names, { site: req.site, deviceLabel: req.family.deviceLabel }) ?? undefined;
          } catch (e) {
            console.warn("No family alert:", errorMessage(e));
          }
        }
        // The exact masked text a tap on "Check with Gemini in the cloud (masked)" would send (secondOpinion masks
        // the same way). Only when the cloud is actually allowed after a tap.
        let cloudPreview: string | undefined;
        // Not with an early verdict: the late answer brings the preview masked with Gemini Nano's names too.
        if (askFirst && !early && result.verdict !== "safe" && o.cloudEscalationEnabled !== false) {
          const r = maskText(req.text, names);
          if (!containsPii(r.masked, r.map)) cloudPreview = r.masked;
        }
        const extra = {
          ...(askFirst ? { askFirst, ...(cloudPreview !== undefined ? { cloudPreview } : {}) } : {}),
          ...(timedOut ? { timedOut } : {}),
          // Nano is still working on it: the content script asks for the late answer (offscreen:check-late).
          ...(lateAnswer ? { late: true } : {}),
        };
        return alert ? { ok: true, result, ...extra, alert } : { ok: true, result, ...extra };
      }
      case "offscreen:preview-check": {
        // whatsapp-warning.md 2a: one chat-list preview line. Rules, plus Gemini Nano (ONLY_ON_DEVICE) only when no
        // message check is running or waiting. NEVER the hybrid or cloud adapters, never escalated, nothing kept.
        const o: CheckOptions = {
          ...CONFIG_DEFAULTS, ...deps.config?.(),
          cloudEscalationEnabled: false, askBeforeCloud: true, userConfirmed: false, cloudAfterTimeout: false, onDeviceTimeoutMs: PREVIEW_TIMEOUT_MS,
        };
        const h = analyzeHeuristics(req.text, o.extraKeywords);
        if (!h.needsModel || !modelCanChangeVerdict(h)) return { ok: true, verdict: "safe", source: "rules" };
        const rules = (): OffscreenResponseFor["offscreen:preview-check"] => ({ ok: true, verdict: rulesOnlyVerdict(h, 0).verdict, source: "rules" });
        // The rules already say scam, or the model is busy with a real message: no Nano call for a preview.
        if (rulesOnlyVerdict(h, 0).verdict === "scam" || modelUsers > 0 || linkBusy) return rules();
        const noCloud = async (): Promise<never> => {
          throw new CloudDisabled("disabled");
        };
        const release = await acquireModel();
        let inflight: Promise<unknown> | undefined;
        const localOnly: ModelAdapters = {
          isOnDeviceAvailable: () => deps.adapters.isOnDeviceAvailable(),
          runOnDevice: (p, schema) => {
            const call = deps.adapters.runOnDevice(p, schema);
            inflight = call;
            return call;
          },
          runHybrid: noCloud,
          runCloud: noCloud,
        };
        try {
          const out = await checkMessage(req.text, localOnly, o);
          const src = out.result.source;
          if (src === "cloud") return rules(); // cannot happen (both cloud adapters throw); never report it as checked
          return { ok: true, verdict: out.result.verdict, source: src };
        } catch {
          return rules();
        } finally {
          // A timed-out Nano call keeps the model until it really ends (one Nano call at a time).
          if (inflight) void inflight.catch(() => undefined).finally(release);
          else release();
        }
      }
      case "offscreen:check-late": {
        const p = late.get(req.id);
        if (!p) return { ok: false, error: "none" };
        const a = await p;
        late.delete(req.id);
        return a ? { ok: true, ...a } : { ok: false, error: "none" };
      }
      case "offscreen:explain": {
        const entry = memory.get(req.id);
        if (!entry) return { ok: false, error: "unknown_message" };
        try {
          // Tapping "Why is this a scam?" asks for one masked cloud call; with ask-before-cloud on, only
          // "Ask Gemini for more detail" (userAsked) confirms it.
          entry.opinion ??= startOpinion(entry, opts(req.settings, { ...(entry.askFirst ? { askBeforeCloud: true } : {}), ...(req.userAsked ? { userConfirmed: true } : {}) }));
          return { ok: true, opinion: await entry.opinion };
        } catch (e) {
          return { ok: false, error: toErrorCode(e, online()) };
        }
      }
      case "offscreen:forget":
        forgotten.add(req.id);
        if (forgotten.size > 500) forgotten.delete(forgotten.values().next().value as string);
        memory.delete(req.id);
        reportWords.delete(req.id);
        return { ok: true };
      case "offscreen:report-preview":
        return preview(req.id, req.word);
      case "offscreen:ask-family": {
        // ask-family.md: masked here, next to the raw text, Gemini Nano's names and the words the user hid in the
        // report preview. Links become [link]; core throws PrivacyViolation if any detail would remain.
        const entry = memory.get(req.id);
        if (!entry) return { ok: false, error: "unknown_message" };
        try {
          const m = buildAskFamilyMessage(entry.text, entry.result, entry.names, req.lang, wordsFor(req.id));
          return m ? { ok: true, text: m.text } : { ok: false, error: "not_offered" };
        } catch (e) {
          if (e instanceof PrivacyViolation) return { ok: false, error: "privacy" };
          return { ok: false, error: "error" };
        }
      }
      case "offscreen:wave-rows": {
        if (!deps.wave) return { ok: false, error: "unavailable" };
        if (!online()) return { ok: false, error: "offline" };
        try {
          return { ok: true, rows: await deps.wave.rows() };
        } catch (e) {
          return { ok: false, error: toErrorCode(e, online()) === "offline" ? "offline" : "error" };
        }
      }
      case "offscreen:report-submit": {
        const d = draftFor(req.id);
        if (!d.ok) return d;
        // Same checks as firestore.rules, before anything is sent.
        const f = toReportFields(d.draft, d.entry.site);
        if (!f.ok) return { ok: false, error: f.reason };
        const hash = await reportHash(f.fields.maskedText);
        if (req.reported.includes(hash)) return { ok: true, already: true, hash };
        if (!online()) return { ok: false, error: "offline" };
        if (!deps.reports) return { ok: false, error: "error" };
        const res = await deps.reports.write(f.fields);
        if (!res.ok) return res;
        reportWords.delete(req.id);
        return { ok: true, already: false, hash };
      }
      case "offscreen:status": {
        const [model, cloud] = await Promise.all([deps.modelStatus(), deps.cloudStatus()]);
        return { ok: true, model, cloud, cloudEnabled: opts().cloudEscalationEnabled !== false };
      }
      case "offscreen:link-model":
        return linkModel(req.domain, req.reasons);
      case "offscreen:link-cloud":
        return linkCloud(req.domain, req.reasons, req.settings);
      case "offscreen:rc": {
        if (!deps.remoteConfig) return { ok: false, error: "unavailable" };
        return { ok: true, snapshot: req.refresh ? await deps.remoteConfig.refresh() : deps.remoteConfig.snapshot() };
      }
      case "offscreen:family-lookup":
        return deps.family ? deps.family.lookup(req.code) : { ok: false, error: "unavailable" };
      case "offscreen:family-join":
        return deps.family ? deps.family.join(req.code, req.deviceLabel) : { ok: false, error: "unavailable" };
      case "offscreen:family-leave":
        return deps.family ? deps.family.leave(req.familyId) : { ok: false, error: "unavailable" };
      case "offscreen:family-send":
        if (!online()) return { ok: false, error: "offline" };
        return deps.family ? deps.family.send(req.familyId, req.alert, req.caughtAt) : { ok: false, error: "unavailable" };
    }
  }

  return {
    async handle<R extends OffscreenRequest>(req: R): Promise<OffscreenResponseFor[R["type"]]> {
      try {
        return (await route(req)) as OffscreenResponseFor[R["type"]];
      } catch (e) {
        return { ok: false, error: toErrorCode(e, online()) === "unknown" ? errorMessage(e) : toErrorCode(e, online()) } as OffscreenResponseFor[R["type"]];
      }
    },
    /** For tests only. */
    _memorySize: () => memory.size,
  };
}
