// Pure popup logic (unit-tested): which state to show, the split bar, and copy helpers.

import type { UiLang } from "@scamshield/core";
import { t } from "../i18n/strings.ts";
import type { ModelStatus, StatusResponse } from "../lib/messages.ts";
import type { DailyStats, SiteToggles } from "../lib/stats.ts";

export type PopupState =
  | "normal" | "empty" | "offline" | "setup-downloadable" | "setup-downloading" | "unavailable" | "paused" | "error";

export interface PopupInput {
  status: StatusResponse;
  stats: Pick<DailyStats, "checkedToday">;
  sites: SiteToggles;
  online: boolean;
  /** The user tapped "Continue" on the setup view. */
  setupDismissed: boolean;
}

export function popupState({ status, stats, sites, online, setupDismissed }: PopupInput): PopupState {
  if (!status.ok) return "error";
  if (!sites.whatsapp && !sites.gmail) return "paused";
  if (!online) return "offline";
  if (!setupDismissed && status.model === "downloadable") return "setup-downloadable";
  if (!setupDismissed && status.model === "downloading") return "setup-downloading";
  if (status.model === "unavailable") return "unavailable";
  if (stats.checkedToday === 0) return "empty";
  return "normal";
}

/**
 * [Gemini Nano %, quick check %, cloud %] of the split bar, one decimal, summing to 100 (QA3-P2-10).
 * "Checked on this laptop" is only real Gemini Nano verdicts; quick checks (rules only, including Nano
 * timeouts) stayed on the laptop too but had no AI look; cloud = masked text went to Gemini. null when empty.
 */
export function splitWidths(s: Pick<DailyStats, "rules" | "onDevice" | "cloud">): [number, number, number] | null {
  const total = s.rules + s.onDevice + s.cloud;
  if (total <= 0) return null;
  const pct = (n: number) => Math.round((n / total) * 1000) / 10;
  const n = pct(s.onDevice);
  const c = pct(s.cloud);
  return [n, Math.round((100 - n - c) * 10) / 10, c];
}

/** No checks yet (QA5): where checking starts, and somewhere safe to see it work, in a new tab. */
export function emptyLines(practiceUrl: string, lang: UiLang = "en"): string {
  return `<p class="line">${t(lang, "popup.empty")}</p>
    <p class="line try"><a class="link" href="${practiceUrl}" target="_blank" rel="noopener">${t(lang, "popup.tryPractice")}</a> ${t(lang, "popup.tryPracticeNote")}</p>`;
}

export function modelFooter(model: ModelStatus, progress?: number, lang: UiLang = "en"): string {
  if (model === "available") return t(lang, "model.ready");
  if (model === "downloading") return progress !== undefined && progress < 1 ? t(lang, "model.downloadingPct", { pct: Math.round(progress * 100) }) : t(lang, "model.downloading");
  if (model === "downloadable") return t(lang, "model.downloadable");
  return t(lang, "model.unavailable");
}
