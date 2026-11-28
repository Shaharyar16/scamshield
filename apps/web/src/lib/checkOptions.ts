// Builds core CheckOptions from config (Remote Config later), user settings, model status and connectivity,
// and explains rules-only results in plain words.
import type { CheckOptions, CheckResult } from "@scamshield/core";
import type { AppConfig } from "./config";
import type { Settings } from "./settings";
import type { ModelStatus } from "./firebase";

export interface CheckContext {
  offline: boolean;
  modelStatus: ModelStatus | "checking";
  askBeforeCloud: boolean;
  cloudEnabled: boolean;
  cloudWhileDownloading: boolean;
}

export function buildCheckOptions(
  config: AppConfig,
  settings: Settings,
  modelStatus: ModelStatus | "checking",
  online: boolean,
): { opts: CheckOptions; context: CheckContext } {
  const notReady = modelStatus === "downloading" || modelStatus === "downloadable";
  return {
    opts: {
      escalationThreshold: config.escalationThreshold,
      cloudEscalationEnabled: config.cloudEscalationEnabled,
      extraKeywords: config.extraKeywords,
      // Offline, or Nano still downloading with "use the cloud meanwhile" off, behave like "ask first":
      // core returns a rules-only verdict instead of calling the cloud.
      askBeforeCloud: settings.askBeforeCloud || !online || (notReady && !settings.cloudWhileDownloading),
    },
    context: {
      offline: !online,
      modelStatus,
      askBeforeCloud: settings.askBeforeCloud,
      cloudEnabled: config.cloudEscalationEnabled,
      cloudWhileDownloading: settings.cloudWhileDownloading,
    },
  };
}

export type FallbackReason = "ordinary" | "model_error" | "cloud_disabled" | "offline" | "downloading" | "ask";

/** Why a result is rules-only, in terms the UI can explain. Null for model results. */
export function fallbackReason(result: CheckResult, ctx: CheckContext): FallbackReason | null {
  if (result.source !== "rules") return null;
  switch (result.reason) {
    case undefined:
    case "ordinary":
      return "ordinary";
    case "model_error":
      return "model_error";
    case "on_device_unavailable":
      return "cloud_disabled";
    case "cloud_not_allowed":
      if (ctx.offline) return "offline";
      if (ctx.askBeforeCloud) return "ask";
      if (ctx.modelStatus === "downloading" || ctx.modelStatus === "downloadable") return "downloading";
      return "ask";
  }
}

export const FALLBACK_COPY: Record<Exclude<FallbackReason, "ordinary" | "model_error">, string> = {
  offline: "You’re offline, so we could only do a quick check.",
  downloading: "Gemini Nano is still downloading on this laptop.",
  ask: "You asked us to check with you before using the cloud.",
  cloud_disabled: "Cloud checks are switched off right now.",
};

/** Can the user ask for a (masked) cloud check from this fallback? */
export function canAskCloud(reason: FallbackReason | null, ctx: CheckContext): boolean {
  return (reason === "ask" || reason === "downloading" || reason === "model_error") && ctx.cloudEnabled && !ctx.offline;
}
