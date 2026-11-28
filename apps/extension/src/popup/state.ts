// Pure popup logic (unit-tested): which state to show, the split bar, and copy helpers.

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
 * [laptop %, cloud %] of the split bar, one decimal. "Checked on this laptop" = rules + onDevice (nothing left
 * the laptop for those messages); cloud = messages for which masked text went to the cloud. null when empty.
 */
export function splitWidths(s: Pick<DailyStats, "rules" | "onDevice" | "cloud">): [number, number] | null {
  const laptop = s.rules + s.onDevice;
  const total = laptop + s.cloud;
  if (total <= 0) return null;
  const l = Math.round((laptop / total) * 1000) / 10;
  return [l, Math.round((100 - l) * 10) / 10];
}

export function modelFooter(model: ModelStatus, progress?: number): string {
  if (model === "available") return "Gemini Nano ready";
  if (model === "downloading") return progress !== undefined && progress < 1 ? `Gemini Nano downloading, ${Math.round(progress * 100)}%` : "Gemini Nano downloading";
  if (model === "downloadable") return "Gemini Nano not downloaded yet";
  return "Gemini Nano not available";
}
