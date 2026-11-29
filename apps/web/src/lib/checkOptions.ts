// Builds core CheckOptions from config (Remote Config later), user settings, model status and connectivity,
// and explains rules-only results in plain words.
import { signalLabel, type CheckOptions, type CheckResult, type UiLang } from "@scamshield/core";
import type { StringKey } from "../i18n/strings";
import { signalLabels } from "./verdictLabels";
import type { AppConfig } from "./config";
import type { Settings } from "./settings";
import type { ModelStatus } from "./onDevice";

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

export type FallbackReason = "ordinary" | "model_error" | "timeout" | "cloud_disabled" | "offline" | "downloading" | "ask";

/** Why a result is rules-only, in terms the UI can explain. Null for model results. */
export function fallbackReason(result: CheckResult, ctx: CheckContext): FallbackReason | null {
  if (result.source !== "rules") return null;
  switch (result.reason) {
    case undefined:
    case "ordinary":
      return "ordinary";
    case "model_error":
      return "model_error";
    case "model_timeout":
      return ctx.offline ? "offline" : "timeout";
    case "on_device_unavailable":
      return "cloud_disabled";
    case "cloud_not_allowed":
      if (ctx.offline) return "offline";
      if (ctx.askBeforeCloud) return "ask";
      if (ctx.modelStatus === "downloading" || ctx.modelStatus === "downloadable") return "downloading";
      return "ask";
  }
}

/** Keys in i18n/strings.ts. */
export const FALLBACK_COPY: Record<Exclude<FallbackReason, "ordinary" | "model_error">, StringKey> = {
  offline: "fallback.offline",
  downloading: "fallback.downloading",
  ask: "fallback.ask",
  timeout: "fallback.timeout",
  cloud_disabled: "fallback.cloudDisabled",
};

/** Can the user ask for a (masked) cloud check from this fallback? */
export function canAskCloud(reason: FallbackReason | null, ctx: CheckContext): boolean {
  return (reason === "ask" || reason === "downloading" || reason === "model_error" || reason === "timeout") && ctx.cloudEnabled && !ctx.offline;
}

/**
 * QA2W-P1-01: a "safe" that no model read (rules only, but not stage-0 ordinary chat, or the user stopped waiting)
 * must not get a green stamp. The UI shows "Not checked yet" instead, and it isn't saved to history as safe.
 */
export function notCheckedYet(result: Pick<CheckResult, "source" | "verdict" | "reason">, quickOnly = false): boolean {
  if (result.source !== "rules" || result.verdict !== "safe") return false;
  return quickOnly || (result.reason !== undefined && result.reason !== "ordinary");
}

/**
 * Warning signs the rules spotted that have no quote in the message (so they can't be underlined or numbered),
 * as plain labels. Quoted ones are `result.redFlags`, numbered like model flags (QA2W-P1-03).
 */
export function rulesExtraSignals(result: Pick<CheckResult, "signals" | "redFlags">, lang: UiLang = "en"): string[] {
  const quoted = new Set(result.redFlags.map((f) => f.reason));
  const covered = new Set(
    (result.signals ?? []).filter((id) => quoted.has(signalLabel(id))),
  );
  const rest = (result.signals ?? []).filter((id) => !covered.has(id));
  // A specific link sign that is already underlined makes the generic "contains a link" redundant.
  const linkShown = [...covered].some((id) => id === "short_link" || id === "suspicious_domain" || id === "lookalike_domain" || id === "has_link");
  const ids = linkShown ? rest.filter((id) => id !== "has_link") : rest;
  if (lang === "en") return signalLabels(ids).filter((l) => !quoted.has(l));
  // Compare in English (flag reasons are English fixed texts), then word the rest in the UI language.
  return signalLabels(
    ids.filter((id) => {
      const en = signalLabels([id])[0];
      return !en || !quoted.has(en);
    }),
    lang,
  );
}
