// The current check: one shared store for /check and /check/explain.
// - Memory + sessionStorage (this tab only) so a refresh or "Back to the verdict" keeps the result.
//   Only the CURRENT check is kept; starting a new one (or "Check another message") replaces/clears it.
// - Never written to localStorage, the URL or any server.
// - Stale async results are ignored by comparing the check id (new check, or "Stop waiting").
import { getLang } from "../i18n/lang";
import { CloudQuotaExhausted, isDailyQuota } from "./cloudFallback";
import {
  CloudDisabled,
  PROMPT_VERSION,
  PrivacyViolation,
  analyzeHeuristics,
  maskText,
  truncateMasked,
  checkMessage,
  formatLatency,
  rulesOnlyVerdict,
  secondOpinion,
  shouldEscalate,
  type CheckOptions,
  type CheckOutput,
  type CheckResult,
  type ModelAdapters,
  type SecondOpinion,
} from "@scamshield/core";
import { notCheckedYet, type CheckContext } from "./checkOptions";
import { logCheck, type CheckLogEntry } from "./checkLog";
import { trackAdapters, type CallRecord, type StageName } from "./trackedAdapters";

export type CheckPhase = "checking" | "done" | "error";
export type CheckErrorKind = "privacy" | "unknown";
export type OpinionState = "idle" | "loading" | "ready" | "error";
/** "quota": every cloud model we tried is over its daily limit (free tier). "busy": a short-term 429. */
export type OpinionError = "offline" | "disabled" | "needs_confirmation" | "privacy" | "busy" | "quota" | "cloud";

export interface CheckSession {
  id: number;
  text: string;
  /** Words the user chose to hide before a cloud call ("Hide it"). Treated as names everywhere. */
  hidden?: string[];
  phase: CheckPhase;
  /** Date.now() when the check started (for the elapsed-seconds counter). */
  startedAt: number;
  /** Stage-0 result shown instantly while the model reads the message (null for ordinary chat). */
  quick: CheckResult | null;
  /**
   * Phase 8: Gemini Nano's verdict (CheckResult.partial), shown while it is still writing the red flags and advice.
   * Same verdict, confidence and category as the final result. Kept after the check finishes (no second stamp animation).
   */
  early?: CheckResult;
  /** Which model call is running now. */
  running?: StageName;
  /** Stages that were attempted, in order (to tell on-device from cloud failures). */
  attempted: StageName[];
  output?: CheckOutput;
  /** The user stopped waiting (or asked for the quick check after an error): the quick look is final. */
  quickOnly?: boolean;
  error?: CheckErrorKind;
  context: CheckContext;
  opts: CheckOptions;
  opinion?: SecondOpinion;
  opinionState: OpinionState;
  opinionError?: OpinionError;
  opinionStartedAt?: number;
  /** The second opinion was started automatically (low confidence, Urdu script...). */
  opinionAuto?: boolean;
  /** Check log entry id of this check (second opinions link to it). */
  logId?: string;
  /** Local history id of this check, once saved. */
  historyId?: string;
  /** The quick-look history row this confirmed re-check replaces (same message), so one check is one row (QA2W-P2-04). */
  replacesHistoryId?: string;
  /** Masked text the user already approved for the cloud in this check (no second dialog for the same text, QA2W-P2-01). */
  approvedMasked?: string;
  feedback?: { kind: "not_scam" | "is_scam"; at: number };
}

export interface CheckDeps {
  loadAdapters: () => Promise<ModelAdapters>;
  getOptions: () => { opts: CheckOptions; context: CheckContext };
  /** Monotonic clock for latencies. */
  now?: () => number;
  /** Cloud model names for the log (known once Firebase is loaded). */
  cloudModels?: () => { hybrid?: string; cloud?: string };
  /** Save a finished check to local history (masked). Returns the history id. */
  /** `replaceId`: overwrite that history row (same message, confirmed cloud re-check) instead of adding one. */
  saveHistory?: (text: string, output: CheckOutput, replaceId?: string) => Promise<string | undefined>;
  /** Called once per finished check (family alerts). Must never throw. */
  onCompleted?: (text: string, output: CheckOutput) => void;
  /** Record a second opinion on a saved history entry. */
  updateHistory?: (historyId: string, op: SecondOpinion, names: readonly string[]) => Promise<void>;
}

const STORAGE_KEY = "scamshield.session.v1";
const listeners = new Set<() => void>();
let session: CheckSession | null = restore();
let deps: CheckDeps | null = null;
let nextId = (session?.id ?? 0) + 1;
/** In-flight second opinion per check id, so an automatic escalation is never requested twice. */
let opinionInFlight: { id: number; promise: Promise<void> } | null = null;

function restore(): CheckSession | null {
  try {
    const raw = globalThis.sessionStorage?.getItem(STORAGE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as CheckSession;
    // A check that was still running when the page unloaded can't be resumed: keep Gemini Nano's verdict if it had
    // one (its details never came), else the quick look.
    if (s.phase === "checking" && s.early && !s.output) {
      const { partial: _partial, ...result } = s.early;
      return { ...s, phase: "done", running: undefined, output: { result, names: [] } };
    }
    if (s.phase === "checking") return { ...s, phase: "done", quickOnly: true, running: undefined, output: s.output ?? (s.quick ? { result: s.quick, names: [] } : undefined) };
    if (s.opinionState === "loading") return { ...s, opinionState: "idle" };
    return s;
  } catch {
    return null;
  }
}

function persist() {
  try {
    if (session) globalThis.sessionStorage?.setItem(STORAGE_KEY, JSON.stringify(session));
    else globalThis.sessionStorage?.removeItem(STORAGE_KEY);
  } catch {
    /* storage blocked: memory only */
  }
}

function set(next: CheckSession | null) {
  session = next;
  persist();
  listeners.forEach((l) => l());
}

function patch(id: number, p: Partial<CheckSession>) {
  if (!session || session.id !== id) return; // stale
  set({ ...session, ...p });
}

export function configureCheckSession(d: CheckDeps) {
  deps = d;
}

export function getSession(): CheckSession | null {
  return session;
}

export function subscribeSession(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** "Check another message": forget the current check everywhere. */
export function resetSession() {
  opinionInFlight = null;
  set(null);
}

function requireDeps(): CheckDeps {
  if (!deps) throw new Error("configureCheckSession() was not called");
  return deps;
}

/** Instant stage-0 look (no AI). Null when the message is ordinary chat (core answers instantly anyway). */
export function quickLook(text: string, extraKeywords: string[] = [], latencyMs = 0): CheckResult | null {
  const h = analyzeHeuristics(text, extraKeywords);
  return h.needsModel ? rulesOnlyVerdict(h, latencyMs) : null;
}

/**
 * Runs stage 0 + stage 1. Shows the quick look immediately, then the model verdict when it arrives.
 * `userConfirmed` = the user agreed to a masked cloud check for this message.
 */
export async function startCheck(
  text: string,
  options: { userConfirmed?: boolean; extraNames?: readonly string[]; approvedMasked?: string } = {},
): Promise<void> {
  const d = requireDeps();
  const now = d.now ?? (() => performance.now());
  const { opts: base, context } = d.getOptions();
  const hidden = [...(options.extraNames ?? [])];
  // extraNames: core masks these like names (CheckOptions.extraNames); trackAdapters also hides them in cloud prompts.
  const opts = { ...base, ...(options.userConfirmed ? { userConfirmed: true } : {}), ...(hidden.length ? { extraNames: hidden } : {}) } as CheckOptions;
  const id = nextId++;
  const t0 = now();
  opinionInFlight = null;
  // A confirmed cloud check of the message already on screen updates that check's history row instead of adding one.
  const prev = session;
  const replaces = options.userConfirmed && prev && prev.text === text ? (prev.historyId ?? prev.replacesHistoryId) : undefined;
  set({
    id,
    text,
    ...(hidden.length ? { hidden } : {}),
    ...(replaces ? { replacesHistoryId: replaces } : {}),
    ...(options.approvedMasked ? { approvedMasked: options.approvedMasked } : {}),
    phase: "checking",
    startedAt: Date.now(),
    quick: quickLook(text, opts.extraKeywords, 0),
    attempted: [],
    context,
    opts,
    opinionState: "idle",
  });

  const calls: CallRecord[] = [];
  let output: CheckOutput;
  try {
    const adapters = trackAdapters(await d.loadAdapters(), {
      now,
      cloudModels: d.cloudModels?.(),
      guard: { text, names: hidden },
      hidden,
      onStart: (stage) => patch(id, { running: stage, attempted: [...(session?.id === id ? session.attempted : []), stage] }),
      onCall: (c) => calls.push(c),
    });
    // Privacy audit M1: words the user hid are names from here on, so every later masker (check log, local
    // history, family alert, report sheet) hides them too, not only the cloud prompt.
    // Phase 8: Gemini Nano's verdict goes on screen as soon as it is written; the details follow.
    const onEarlyResult = (early: CheckResult) => {
      if (session?.id === id && session.phase === "checking" && !session.quickOnly) patch(id, { early });
    };
    output = withNames(await checkMessage(text, adapters, { ...opts, onEarlyResult }), hidden);
  } catch (e) {
    if (session?.id !== id || session.quickOnly) return;
    const kind: CheckErrorKind = e instanceof PrivacyViolation ? "privacy" : "unknown";
    patch(id, { phase: "error", error: kind, running: undefined });
    logCheck({
      ...logMeta(text, hidden, opts, context),
      signals: session.quick?.signals,
      kind: "check",
      stage: 0,
      source: "rules",
      verdict: session.quick?.verdict ?? "safe",
      category: session.quick?.category ?? "none",
      confidence: session.quick?.confidence ?? 0,
      latencyMs: Math.round(now() - t0),
      calls,
      note: kind === "privacy" ? "Stopped: masking guard failed, nothing was sent" : "Check failed",
    }, hidden);
    return;
  }

  const entry = logCheck({
    ...logMeta(text, output.names, opts, context),
    signals: output.result.signals,
    reason: output.result.reason,
    language: output.result.language,
    kind: "check",
    stage: output.result.stage,
    source: output.result.source,
    verdict: output.result.verdict,
    category: output.result.category,
    confidence: output.result.confidence,
    latencyMs: output.result.latencyMs,
    calls,
    maskedPayload: output.result.sentToCloud,
    ...(output.result.learned ? { learned: { score: output.result.learned.score, used: output.result.learned.used } } : {}),
    // Phase 8: when the verdict was streamed, say when it reached the screen (the latency above is the full result).
    note: output.result.reason ?? (session?.id === id && session.early ? `Verdict on screen after ${formatLatency(session.early.latencyMs)}, red flags and advice after ${formatLatency(output.result.latencyMs)}` : undefined),
  }, output.names);

  if (session?.id !== id || session.quickOnly) return; // replaced, or the user stopped waiting
  patch(id, { phase: "done", output, running: undefined, logId: entry.id });
  void persistHistory(id);

  if (shouldEscalate(output.result, opts)) void startOpinion({ auto: true });
}

const completedIds = new Set<number>();

/** After a check finishes: the family alert hook (once per check) and the local history entry (once). Never throws. */
async function persistHistory(id: number) {
  const s = session;
  if (deps?.onCompleted && s && s.id === id && s.output && !completedIds.has(id)) {
    completedIds.add(id);
    try {
      deps.onCompleted(s.text, s.output);
    } catch {
      // Never let a side effect break the check.
    }
  }
  if (!deps?.saveHistory || !s || s.id !== id || !s.output || s.historyId) return;
  // "Not checked yet" (rules found nothing, no model read it) is not a verdict: keep it out of history (QA2W-P1-01).
  if (notCheckedYet(s.output.result, s.quickOnly)) return;
  try {
    const historyId = await deps.saveHistory(s.text, s.output, s.replacesHistoryId);
    if (historyId) patch(id, { historyId });
  } catch (e) {
    console.warn("Could not save to history", e);
  }
}

/** "Stop waiting": keep the quick look as the answer. The model call keeps running but is ignored. */
export function stopWaiting() {
  if (!session || session.phase !== "checking") return;
  const quick = session.quick;
  patch(session.id, {
    phase: "done",
    quickOnly: true,
    running: undefined,
    output: { result: quick ?? rulesOnlyVerdict(analyzeHeuristics(session.text), 0), names: [] },
  });
  void persistHistory(session.id);
}

/** After an error: show what stage 0 found. */
export function showQuickCheck() {
  if (!session) return;
  const quick = session.quick ?? rulesOnlyVerdict(analyzeHeuristics(session.text), 0);
  patch(session.id, { phase: "done", quickOnly: true, error: undefined, output: { result: quick, names: [] } });
  void persistHistory(session.id);
}

/**
 * Stage 2: masked cloud second opinion for the current check. One in-flight call per check.
 * `userConfirmed` = the user agreed in the confirmation dialog (needed when "ask before cloud" is on).
 */
export function startOpinion(options: { auto?: boolean; userConfirmed?: boolean; extraNames?: readonly string[] } = {}): Promise<void> {
  const s = session;
  if (!s || !s.output) return Promise.resolve();
  if (opinionInFlight && opinionInFlight.id === s.id) return opinionInFlight.promise;
  if (s.opinionState === "ready") return Promise.resolve();
  const d = requireDeps();
  const now = d.now ?? (() => performance.now());
  const id = s.id;
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  if (offline) {
    patch(id, { opinionState: "error", opinionError: "offline" });
    return Promise.resolve();
  }
  // The second opinion answers in the UI language (QA8B-P2-09); the prompt is masked either way.
  const opts: CheckOptions = { ...s.opts, replyLang: getLang(), ...(options.userConfirmed ? { userConfirmed: true } : {}) };
  const hidden = [...new Set([...(s.hidden ?? []), ...(options.extraNames ?? [])])];
  if (hidden.length) patch(id, { hidden });
  patch(id, { opinionState: "loading", opinionError: undefined, opinionStartedAt: Date.now(), opinionAuto: !!options.auto });

  const calls: CallRecord[] = [];
  const run = (async () => {
    try {
      // Words hidden at this step join the names too (log, history update, the session's output).
      const out = withNames(s.output!, hidden);
      if (out !== s.output && session?.id === id) patch(id, { output: out });
      const adapters = trackAdapters(
        await d.loadAdapters(),
        { now, cloudModels: d.cloudModels?.(), guard: { text: s.text, names: out.names }, hidden, onCall: (c) => calls.push(c) },
        "second-opinion",
      );
      // Hidden words are masked like names, so Gemini sees placeholders and the answer is swapped back locally.
      const op = await secondOpinion(s.text, out.result, out.names, adapters, opts);
      logCheck({
        ...logMeta(s.text, out.names, s.opts, s.context),
        escalation: escalationOf(s, !!options.auto),
        signals: out.result.signals,
        parentId: s.logId,
        kind: "second-opinion",
        stage: 2,
        source: "cloud",
        verdict: op.verdict,
        category: op.category,
        confidence: op.confidence,
        latencyMs: op.latencyMs,
        calls,
        maskedPayload: op.maskedPayload,
      }, out.names);
      if (session?.id !== id) return;
      patch(id, { opinion: op, opinionState: "ready", output: { ...out, result: { ...out.result, stage: op.stage } } });
      const hid = session?.historyId;
      if (hid && d.updateHistory) void d.updateHistory(hid, op, out.names).catch((e) => console.warn("Could not update history", e));
    } catch (e) {
      if (session?.id !== id) return;
      let err: OpinionError = "cloud";
      if (e instanceof CloudDisabled) err = e.reason === "disabled" ? "disabled" : "needs_confirmation";
      else if (e instanceof PrivacyViolation) err = "privacy";
      else if (isBusy(e)) err = (e instanceof CloudQuotaExhausted && e.daily) || isDailyQuota(e) ? "quota" : "busy";
      patch(id, { opinionState: "error", opinionError: err });
      if (err !== "disabled" && err !== "needs_confirmation") {
        // QA1-P1-05: a failed call may still have sent the masked text. Log what was attempted and the real time.
        const attempted = calls.some((c) => c.adapter === "runCloud" && c.prompt);
        logCheck({
          ...logMeta(s.text, [...s.output!.names, ...hidden], s.opts, s.context),
          escalation: escalationOf(s, !!options.auto),
          signals: s.output!.result.signals,
          parentId: s.logId,
          kind: "second-opinion",
          stage: 2,
          source: "cloud",
          verdict: s.output!.result.verdict,
          category: s.output!.result.category,
          confidence: 0,
          latencyMs: calls.reduce((sum, c) => sum + c.ms, 0),
          calls,
          maskedPayload: attempted ? maskText(s.text, [...s.output!.names, ...hidden]).masked : undefined,
          failed: err,
          note:
            err === "privacy"
              ? "Stopped: masking guard failed, nothing was sent"
              : err === "quota"
                ? "Failed: Gemini in the cloud hit its daily limit"
                : err === "busy"
                  ? "Failed: Gemini in the cloud was busy"
                  : "Failed: Gemini in the cloud didn’t answer",
        }, [...s.output!.names, ...hidden]);
      }
    } finally {
      if (opinionInFlight?.id === id) opinionInFlight = null;
    }
  })();
  opinionInFlight = { id, promise: run };
  return run;
}

/**
 * The output with extra names (words the user hid) merged in, case-insensitively. Same object when nothing is new,
 * so callers can tell whether the session needs a patch.
 */
export function withNames(out: CheckOutput, extra: readonly string[] | undefined): CheckOutput {
  const add = (extra ?? []).map((w) => w.trim()).filter((w) => w.length >= 2 && !out.names.some((n) => n.toLowerCase() === w.toLowerCase()));
  if (!add.length) return out;
  return { ...out, names: [...out.names, ...new Set(add)] };
}

/** Masked, short preview + run metadata for the check log. Never the raw text. `names` include the words the user hid. */
function logMeta(text: string, names: readonly string[], opts: CheckOptions, ctx: CheckContext) {
  return {
    preview: truncateMasked(maskText(text, [...names]).masked, 80).text,
    availability: ctx.modelStatus,
    threshold: opts.escalationThreshold ?? 0.6,
    promptVersion: PROMPT_VERSION,
  };
}

function escalationOf(s: CheckSession, auto: boolean): CheckLogEntry["escalation"] {
  const r = s.output!.result;
  const threshold = s.opts.escalationThreshold ?? 0.6;
  if (!auto) return { reason: "user_asked", threshold };
  return { reason: r.language === "urdu" || r.language === "other" ? "language" : "low_confidence", threshold, confidence: r.confidence };
}

function isBusy(e: unknown): boolean {
  const msg = String((e as { message?: string } | null)?.message ?? e);
  return /\b429\b|quota|resource[_ ]exhausted|rate.?limit/i.test(msg);
}

/** Feedback on the verdict ("It's not a scam" / "It's a scam"). The session keeps it for Undo. */
export function setFeedback(fb: CheckSession["feedback"] | undefined) {
  if (!session) return;
  patch(session.id, { feedback: fb });
}

// ---------- derived view (pure; unit-tested) ----------

export type CheckView =
  | { kind: "empty" }
  | { kind: "pending"; quick: CheckResult | null; stage: StageName | undefined }
  /** Phase 8: Gemini Nano's verdict is in (result.partial); its red flags and advice are still being written. */
  | { kind: "early"; result: CheckResult }
  | { kind: "result"; result: CheckResult; quickOnly: boolean }
  | { kind: "model-error"; failedStage: "on-device" | "cloud" }
  | { kind: "privacy" }
  | { kind: "error" };

export function deriveView(s: CheckSession | null): CheckView {
  if (!s) return { kind: "empty" };
  if (s.phase === "checking") return s.early ? { kind: "early", result: s.early } : { kind: "pending", quick: s.quick, stage: s.running };
  if (s.phase === "error") return s.error === "privacy" ? { kind: "privacy" } : { kind: "error" };
  const result = s.output?.result;
  if (!result) return { kind: "error" };
  if (!s.quickOnly && result.source === "rules" && result.reason === "model_error") {
    return { kind: "model-error", failedStage: s.attempted.includes("cloud-verdict") ? "cloud" : "on-device" };
  }
  return { kind: "result", result, quickOnly: !!s.quickOnly };
}

/** For tests only. */
export function __resetForTests() {
  session = null;
  opinionInFlight = null;
  nextId = 1;
  completedIds.clear();
  listeners.clear();
}
