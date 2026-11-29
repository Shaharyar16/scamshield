// Offscreen request handling. Runs the core pipeline with injected adapters (Firebase AI Logic in production,
// fakes in tests). This is the only place raw message text and on-device names live, and only in memory.

import {
  buildFamilyAlert, canAskCloudAboutDomain, checkMessage, cloudGate, CloudDisabled, linkPrompt, linkSchema, maskText, parseJson,
  PrivacyViolation, secondOpinion, shouldEscalate,
  type CheckOptions, type CheckResult, type FamilyAlertFields, type LinkRisk, type ModelAdapters, type SecondOpinion, type Source,
} from "@scamshield/core";
import {
  errorMessage, type CheckSettings, type ErrorCode, type FamilyJoinResponse, type FamilyLookupResponse, type FeedbackResponse,
  type ModelStatus, type OffscreenRequest, type OffscreenResponseFor, type RemoteSnapshot,
} from "../lib/messages.ts";
import { isQuotaError } from "../lib/cloudModels.ts";

/** Built-in defaults (= remoteconfig.template.json); Remote Config values replace them when available. */
export const CONFIG_DEFAULTS = { escalationThreshold: 0.6, cloudEscalationEnabled: true } satisfies CheckOptions;
/** link-check.md: the on-device read of a domain gets at most this long. */
export const LINK_MODEL_TIMEOUT_MS = 3000;

interface Entry {
  text: string;
  names: string[];
  result: CheckResult;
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
    ...CONFIG_DEFAULTS, ...deps.config?.(), ...(s?.askBeforeCloud ? { askBeforeCloud: true } : {}), ...extra,
  });
  let linkBusy = false;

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
    if (linkBusy || !(await deps.adapters.isOnDeviceAvailable())) return { ok: false, error: "unavailable" };
    const t0 = performance.now();
    linkBusy = true;
    // ONLY_ON_DEVICE, domain + rule ids only. The call may outlive the timeout; linkBusy stops a pile-up.
    const call = deps.adapters.runOnDevice(linkPrompt(domain, reasons), linkSchema).finally(() => (linkBusy = false));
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
    const gate = cloudGate(opts(s));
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
        const o = opts(req.settings);
        const { result, names } = await checkMessage(req.text, deps.adapters, o);
        const entry: Entry = { text: req.text, names, result };
        let alert: FamilyAlertFields | undefined;
        if (result.verdict !== "safe") {
          remember(req.id, entry); // safe messages are never explained
          // Low-confidence or Urdu-script on-device verdicts get a masked cloud second opinion in the
          // background; the card's "Why is this a scam?" picks it up. The check result is not held back.
          if (shouldEscalate(result, o)) entry.opinion = startOpinion(entry, o);
        }
        if (req.family && result.verdict === "scam") {
          try {
            // Masked here, next to the raw text and on-device names; only this leaves the document.
            alert = buildFamilyAlert(req.text, result, names, { site: req.site, deviceLabel: req.family.deviceLabel }) ?? undefined;
          } catch (e) {
            console.warn("No family alert:", errorMessage(e));
          }
        }
        return alert ? { ok: true, result, alert } : { ok: true, result };
      }
      case "offscreen:explain": {
        const entry = memory.get(req.id);
        if (!entry) return { ok: false, error: "unknown_message" };
        try {
          // Tapping "Why is this a scam?" asks for one masked cloud call; with ask-before-cloud on, only
          // "Ask Gemini for more detail" (userAsked) confirms it.
          entry.opinion ??= startOpinion(entry, opts(req.settings, req.userAsked ? { userConfirmed: true } : {}));
          return { ok: true, opinion: await entry.opinion };
        } catch (e) {
          return { ok: false, error: toErrorCode(e, online()) };
        }
      }
      case "offscreen:forget":
        memory.delete(req.id);
        return { ok: true };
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
