// Offscreen request handling. Runs the core pipeline with injected adapters (Firebase AI Logic in production,
// fakes in tests). This is the only place raw message text and on-device names live, and only in memory.

import { checkMessage, secondOpinion, shouldEscalate, type CheckOptions, type CheckResult, type ModelAdapters, type SecondOpinion } from "@scamshield/core";
import { errorMessage, type ModelStatus, type OffscreenRequest, type OffscreenResponseFor } from "../lib/messages.ts";

/** Remote Config defaults. TODO(remote-config task): fetch real values with firebase/remote-config. */
export const CONFIG_DEFAULTS = { escalationThreshold: 0.6, cloudEscalationEnabled: true } satisfies CheckOptions;

interface Entry {
  text: string;
  names: string[];
  result: CheckResult;
  opinion?: SecondOpinion;
}

export interface OffscreenDeps {
  adapters: ModelAdapters;
  modelStatus(): Promise<ModelStatus>;
  cloudStatus(): Promise<{ auth: boolean; appCheck: boolean; error?: string }>;
  config?: () => CheckOptions;
  /** Max messages remembered for "Why is this a scam?". Oldest are dropped first. */
  capacity?: number;
}

export function createOffscreenHandler(deps: OffscreenDeps) {
  const memory = new Map<string, Entry>();
  const capacity = deps.capacity ?? 200;
  const opts = () => ({ ...CONFIG_DEFAULTS, ...deps.config?.() });

  function remember(id: string, e: Entry) {
    memory.delete(id);
    memory.set(id, e);
    while (memory.size > capacity) memory.delete(memory.keys().next().value as string);
  }

  async function route(req: OffscreenRequest): Promise<OffscreenResponseFor[OffscreenRequest["type"]]> {
    switch (req.type) {
      case "offscreen:check": {
        const o = opts();
        const { result, names } = await checkMessage(req.text, deps.adapters, o);
        const entry: Entry = { text: req.text, names, result };
        // Low-confidence or Urdu-script on-device verdicts get an automatic masked cloud second opinion.
        if (shouldEscalate(result, o)) {
          try {
            entry.opinion = await secondOpinion(req.text, result, names, deps.adapters, o);
            entry.result = { ...result, stage: 2, sentToCloud: entry.opinion.maskedPayload };
          } catch (e) {
            console.warn("Automatic second opinion failed", e);
          }
        }
        if (entry.result.verdict !== "safe") remember(req.id, entry); // safe messages are never explained
        return { ok: true, result: entry.result };
      }
      case "offscreen:explain": {
        const entry = memory.get(req.id);
        if (!entry) return { ok: false, error: "unknown_message" };
        // The user tapped "Why is this a scam?": that is consent for one masked cloud call.
        entry.opinion ??= await secondOpinion(entry.text, entry.result, entry.names, deps.adapters, opts());
        return { ok: true, opinion: entry.opinion };
      }
      case "offscreen:forget":
        memory.delete(req.id);
        return { ok: true };
      case "offscreen:status": {
        const [model, cloud] = await Promise.all([deps.modelStatus(), deps.cloudStatus()]);
        return { ok: true, model, cloud };
      }
    }
  }

  return {
    async handle<R extends OffscreenRequest>(req: R): Promise<OffscreenResponseFor[R["type"]]> {
      try {
        return (await route(req)) as OffscreenResponseFor[R["type"]];
      } catch (e) {
        return { ok: false, error: errorMessage(e) } as OffscreenResponseFor[R["type"]];
      }
    },
    /** For tests only. */
    _memorySize: () => memory.size,
  };
}
