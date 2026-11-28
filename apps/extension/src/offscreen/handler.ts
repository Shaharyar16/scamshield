// Offscreen request handling. Runs the core pipeline with injected adapters (Firebase AI Logic in production,
// fakes in tests). This is the only place raw message text and on-device names live, and only in memory.

import {
  checkMessage, CloudDisabled, PrivacyViolation, secondOpinion, shouldEscalate,
  type CheckOptions, type CheckResult, type ModelAdapters, type SecondOpinion, type Source,
} from "@scamshield/core";
import { errorMessage, type CheckSettings, type ErrorCode, type ModelStatus, type OffscreenRequest, type OffscreenResponseFor } from "../lib/messages.ts";

/** Remote Config defaults. TODO(remote-config task): fetch real values with firebase/remote-config. */
export const CONFIG_DEFAULTS = { escalationThreshold: 0.6, cloudEscalationEnabled: true } satisfies CheckOptions;

interface Entry {
  text: string;
  names: string[];
  result: CheckResult;
  /** Second opinion, done or in flight (automatic escalation starts it in the background). */
  opinion?: Promise<SecondOpinion>;
}

export interface OffscreenDeps {
  adapters: ModelAdapters;
  modelStatus(): Promise<ModelStatus>;
  cloudStatus(): Promise<{ auth: boolean; appCheck: boolean; error?: string }>;
  config?: () => CheckOptions;
  /** Told when masked text leaves the laptop for a message whose first check stayed local (for the popup split). */
  onCloudUsed?: (from: Source) => void;
  online?: () => boolean;
  /** Max messages remembered for "Why is this a scam?". Oldest are dropped first. */
  capacity?: number;
}

/** Maps pipeline errors to the codes the UI has copy for. */
export function toErrorCode(e: unknown, online = true): ErrorCode {
  if (e instanceof CloudDisabled) return e.reason === "disabled" ? "cloud_disabled" : "ask_first";
  if (e instanceof PrivacyViolation) return "privacy";
  if (!online) return "offline";
  if (/json|parse/i.test(errorMessage(e))) return "model";
  return "unknown";
}

export function createOffscreenHandler(deps: OffscreenDeps) {
  const memory = new Map<string, Entry>();
  const capacity = deps.capacity ?? 200;
  const online = deps.online ?? (() => (typeof navigator === "undefined" ? true : navigator.onLine));
  const opts = (s?: CheckSettings, extra: CheckOptions = {}): CheckOptions => ({
    ...CONFIG_DEFAULTS, ...deps.config?.(), ...(s?.askBeforeCloud ? { askBeforeCloud: true } : {}), ...extra,
  });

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

  async function route(req: OffscreenRequest): Promise<OffscreenResponseFor[OffscreenRequest["type"]]> {
    switch (req.type) {
      case "offscreen:check": {
        const o = opts(req.settings);
        const { result, names } = await checkMessage(req.text, deps.adapters, o);
        const entry: Entry = { text: req.text, names, result };
        if (result.verdict !== "safe") {
          remember(req.id, entry); // safe messages are never explained
          // Low-confidence or Urdu-script on-device verdicts get a masked cloud second opinion in the
          // background; the card's "Why is this a scam?" picks it up. The check result is not held back.
          if (shouldEscalate(result, o)) entry.opinion = startOpinion(entry, o);
        }
        return { ok: true, result };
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
