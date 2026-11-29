// Wraps the Firebase model adapters to report which stage is running (drives loading copy and error copy)
// and which SDK inference mode each call used (for the check log / "Under the hood").
//
// PRIVACY:
// - Prompts are recorded ONLY for calls that actually went to the cloud (they are masked by the privacy
//   invariant). runOnDevice prompts contain the raw message and are never stored.
// - Tripwire: given `guard`, any runHybrid/runCloud prompt that still contains a value the masker knows
//   about (containsPii against maskText(guard.text, guard.names).map) is refused with PrivacyViolation
//   BEFORE the real adapter is called. Defence in depth on top of core's own guard.
import { PrivacyViolation, containsPii, maskText, type ModelAdapters } from "@scamshield/core";

export type InferenceModeName = "ONLY_ON_DEVICE" | "PREFER_ON_DEVICE" | "ONLY_IN_CLOUD";
export type StageName = "on-device" | "cloud-verdict" | "second-opinion" | "warmup";
export type AdapterName = "runOnDevice" | "runHybrid" | "runCloud" | "runOnDeviceImage";

export interface CallRecord {
  stage: StageName;
  adapter?: AdapterName;
  mode: InferenceModeName;
  /** Where the SDK says it actually ran (for PREFER_ON_DEVICE this comes from response.inferenceSource). */
  inferenceSource?: "on_device" | "in_cloud";
  ms: number;
  ok: boolean;
  error?: string;
  /** UTF-8 bytes of the prompt when it went to the cloud, else 0. */
  bytesSent?: number;
  /** The exact (masked) prompt, only for calls that went to the cloud. */
  prompt?: string;
  /** Cloud model name, when it went to the cloud. */
  model?: string;
}

export interface TrackHooks {
  onStart?: (stage: StageName) => void;
  onCall?: (call: CallRecord) => void;
  now?: () => number;
  /** Cloud model names, for the log. */
  cloudModels?: { hybrid?: string; cloud?: string };
  /** Tripwire input: the original message and known names. */
  guard?: { text: string; names?: readonly string[] };
  /**
   * Words the user chose to hide ("Hide it" in the preview). Replaced in every cloud-bound prompt before the
   * real adapter runs, whatever core does with CheckOptions.extraNames. Never applied to on-device prompts.
   */
  hidden?: readonly string[];
}

const bytes = (s: string) => new TextEncoder().encode(s).length;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Replace each hidden word (whole word, any case) with a placeholder that can't collide with core's numbering
 * ([PERSON_91], [PERSON_92], ...). These are not swapped back: the user asked for them to stay hidden.
 */
export function hideWords(prompt: string, words: readonly string[] | undefined): string {
  let out = prompt;
  (words ?? [])
    .map((w) => w.trim())
    .filter((w) => w.length >= 2)
    .forEach((w, i) => {
      out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(w)}(?![\\p{L}\\p{N}])`, "giu"), `[PERSON_${91 + i}]`);
    });
  return out;
}
const errText = (e: unknown) => {
  const name = (e as { name?: string } | null)?.name;
  const msg = String((e as { message?: string } | null)?.message ?? e).slice(0, 160);
  return name && name !== "Error" ? `${name}: ${msg}` : msg;
};

export function trackAdapters(adapters: ModelAdapters, hooks: TrackHooks = {}, kind: "check" | "second-opinion" | "warmup" = "check"): ModelAdapters {
  const now = hooks.now ?? (() => performance.now());
  const guardMap = hooks.guard ? maskText(hooks.guard.text, hooks.guard.names ?? []).map : null;

  function tripwire(stage: StageName, adapter: AdapterName, mode: InferenceModeName, prompt: string) {
    if (guardMap && containsPii(prompt, guardMap)) {
      hooks.onCall?.({ stage, adapter, mode, ms: 0, ok: false, error: "Refused by the privacy tripwire: unmasked data in a cloud-bound prompt", bytesSent: 0 });
      throw new PrivacyViolation("Tripwire: a cloud-bound prompt contained unmasked personal data.");
    }
  }

  return {
    isOnDeviceAvailable: () => adapters.isOnDeviceAvailable(),

    runOnDevice: async (prompt, schema) => {
      const stage: StageName = kind === "warmup" ? "warmup" : "on-device";
      hooks.onStart?.(stage);
      const t0 = now();
      try {
        const r = await adapters.runOnDevice(prompt, schema);
        hooks.onCall?.({ stage, adapter: "runOnDevice", mode: "ONLY_ON_DEVICE", inferenceSource: "on_device", ms: Math.round(now() - t0), ok: true, bytesSent: 0 });
        return r;
      } catch (e) {
        hooks.onCall?.({ stage, adapter: "runOnDevice", mode: "ONLY_ON_DEVICE", ms: Math.round(now() - t0), ok: false, error: errText(e), bytesSent: 0 });
        throw e;
      }
    },

    // Same as runOnDevice (ONLY_ON_DEVICE, raw text, never recorded), streamed. Absent when the real adapter has none.
    ...(adapters.runOnDeviceStream
      ? {
          runOnDeviceStream: async (prompt: string, schema: object, onText: (soFar: string) => void) => {
            const stage: StageName = kind === "warmup" ? "warmup" : "on-device";
            hooks.onStart?.(stage);
            const t0 = now();
            try {
              const r = await adapters.runOnDeviceStream!(prompt, schema, onText);
              hooks.onCall?.({ stage, adapter: "runOnDevice", mode: "ONLY_ON_DEVICE", inferenceSource: "on_device", ms: Math.round(now() - t0), ok: true, bytesSent: 0 });
              return r;
            } catch (e) {
              hooks.onCall?.({ stage, adapter: "runOnDevice", mode: "ONLY_ON_DEVICE", ms: Math.round(now() - t0), ok: false, error: errText(e), bytesSent: 0 });
              throw e;
            }
          },
        }
      : {}),

    runHybrid: async (rawPrompt, schema) => {
      const prompt = hideWords(rawPrompt, hooks.hidden);
      const stage: StageName = "cloud-verdict";
      tripwire(stage, "runHybrid", "PREFER_ON_DEVICE", prompt);
      hooks.onStart?.(stage);
      const t0 = now();
      try {
        const r = await adapters.runHybrid(prompt, schema);
        const cloud = !r.ranOnDevice;
        hooks.onCall?.({
          stage,
          adapter: "runHybrid",
          mode: "PREFER_ON_DEVICE",
          inferenceSource: cloud ? "in_cloud" : "on_device",
          ms: Math.round(now() - t0),
          ok: true,
          bytesSent: cloud ? bytes(prompt) : 0,
          ...(cloud ? { prompt, model: hooks.cloudModels?.hybrid } : {}),
        });
        return r;
      } catch (e) {
        // We can't tell where a failed hybrid call went, so the (masked) prompt is kept for inspection.
        hooks.onCall?.({ stage, adapter: "runHybrid", mode: "PREFER_ON_DEVICE", ms: Math.round(now() - t0), ok: false, error: errText(e), prompt });
        throw e;
      }
    },

    runCloud: async (rawPrompt, schema) => {
      const prompt = hideWords(rawPrompt, hooks.hidden);
      const stage: StageName = "second-opinion";
      tripwire(stage, "runCloud", "ONLY_IN_CLOUD", prompt);
      hooks.onStart?.(stage);
      const t0 = now();
      try {
        const r = await adapters.runCloud(prompt, schema);
        hooks.onCall?.({ stage, adapter: "runCloud", mode: "ONLY_IN_CLOUD", inferenceSource: "in_cloud", ms: Math.round(now() - t0), ok: true, bytesSent: bytes(prompt), prompt, model: hooks.cloudModels?.cloud });
        return r;
      } catch (e) {
        hooks.onCall?.({ stage, adapter: "runCloud", mode: "ONLY_IN_CLOUD", inferenceSource: "in_cloud", ms: Math.round(now() - t0), ok: false, error: errText(e), bytesSent: bytes(prompt), prompt, model: hooks.cloudModels?.cloud });
        throw e;
      }
    },
  };
}
