// Wraps the Firebase model adapters to report which stage is running (drives loading copy and error copy)
// and which SDK inference mode each call used (for the check log / "Under the hood").
// Never records prompts: runOnDevice prompts contain the raw message.
import type { ModelAdapters } from "@scamshield/core";

export type InferenceModeName = "ONLY_ON_DEVICE" | "PREFER_ON_DEVICE" | "ONLY_IN_CLOUD";
export type StageName = "on-device" | "cloud-verdict" | "second-opinion" | "warmup";

export interface CallRecord {
  stage: StageName;
  mode: InferenceModeName;
  /** Where the SDK says it actually ran (for PREFER_ON_DEVICE this comes from response.inferenceSource). */
  inferenceSource?: "on_device" | "in_cloud";
  ms: number;
  ok: boolean;
}

export interface TrackHooks {
  onStart?: (stage: StageName) => void;
  onCall?: (call: CallRecord) => void;
  now?: () => number;
}

export function trackAdapters(adapters: ModelAdapters, hooks: TrackHooks = {}, kind: "check" | "second-opinion" | "warmup" = "check"): ModelAdapters {
  const now = hooks.now ?? (() => performance.now());
  async function wrap<T>(stage: StageName, mode: InferenceModeName, run: () => Promise<T>, source: (r: T) => CallRecord["inferenceSource"]): Promise<T> {
    hooks.onStart?.(stage);
    const t0 = now();
    try {
      const r = await run();
      hooks.onCall?.({ stage, mode, inferenceSource: source(r), ms: Math.round(now() - t0), ok: true });
      return r;
    } catch (e) {
      hooks.onCall?.({ stage, mode, ms: Math.round(now() - t0), ok: false });
      throw e;
    }
  }
  return {
    isOnDeviceAvailable: () => adapters.isOnDeviceAvailable(),
    runOnDevice: (prompt, schema) =>
      wrap(kind === "warmup" ? "warmup" : "on-device", "ONLY_ON_DEVICE", () => adapters.runOnDevice(prompt, schema), () => "on_device"),
    runHybrid: (prompt, schema) =>
      wrap("cloud-verdict", "PREFER_ON_DEVICE", () => adapters.runHybrid(prompt, schema), (r) => (r.ranOnDevice ? "on_device" : "in_cloud")),
    runCloud: (prompt, schema) => wrap("second-opinion", "ONLY_IN_CLOUD", () => adapters.runCloud(prompt, schema), () => "in_cloud"),
  };
}
