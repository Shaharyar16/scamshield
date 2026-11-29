// "Scams this week" board helpers (docs/features/community-board.md). Pure: no Firebase here, so tests
// run in Node. The live Firestore subscription is in pages/community/useCommunityReports.ts.
import type { UiLang } from "@scamshield/core";
import { translate } from "../i18n/translate";
import {
  aggregateReports,
  sitePercents,
  type CommunitySummary,
  type ReportLite,
  type ReportSite,
} from "@scamshield/core";

export const DAY_MS = 86_400_000;
/** The board's live window. */
export const WINDOW_DAYS = 14;
/** Read limit for the window query (the rules allow ≤ 500). */
export const WINDOW_LIMIT = 500;
/** Below this many reports in the window, the board shows the most recent reports instead (orchestrator note). */
export const MIN_WINDOW_REPORTS = 5;
export const RECENT_LIMIT = 50;
/** Masked examples are cut to this many characters. */
export const EXAMPLE_MAX = 160;

export type CommunityFilter = "all" | "whatsapp" | "sms" | "email" | "roman_urdu";

export const FILTERS: { id: CommunityFilter; label: string; emptyName: string }[] = [
  { id: "all", label: "All", emptyName: "" },
  { id: "whatsapp", label: "WhatsApp", emptyName: "WhatsApp" },
  { id: "sms", label: "SMS", emptyName: "SMS" },
  { id: "email", label: "Email", emptyName: "email" },
  { id: "roman_urdu", label: "Roman Urdu", emptyName: "Roman Urdu messages" },
];

export function applyFilter(reports: readonly ReportLite[], f: CommunityFilter): ReportLite[] {
  switch (f) {
    case "whatsapp":
      return reports.filter((r) => r.site === "whatsapp");
    case "sms":
      return reports.filter((r) => r.site === "sms");
    case "email":
      return reports.filter((r) => r.site === "gmail");
    case "roman_urdu":
      return reports.filter((r) => r.language === "roman_urdu");
    default:
      return [...reports];
  }
}

/** Minutes ahead of UTC for the viewer's clock (PKT = 300). */
export function localTzOffset(): number {
  return -new Date().getTimezoneOffset();
}

export type BoardMode = "window" | "recent";

/** Window mode when the last 14 days hold at least 5 reports; otherwise the honest "Most recent reports" list. */
export function boardMode(windowCount: number): BoardMode {
  return windowCount >= MIN_WINDOW_REPORTS ? "window" : "recent";
}

export interface RecentSummary {
  /** Newest first. */
  items: ReportLite[];
  sites: CommunitySummary["sites"];
  total: number;
  seedCount: number;
}

const SITE_ORDER: readonly ReportSite[] = ["whatsapp", "sms", "gmail", "web", "other"];

export function summarizeRecent(reports: readonly ReportLite[]): RecentSummary {
  const items = [...reports].sort((a, b) => b.createdAtMs - a.createdAtMs);
  const sites = sitePercents(SITE_ORDER.map((site) => ({ site, count: items.filter((r) => r.site === site).length })));
  return { items, sites, total: items.length, seedCount: items.filter((r) => r.seed).length };
}

export function summarizeWindow(reports: readonly ReportLite[], now: number, tz = localTzOffset()): CommunitySummary {
  return aggregateReports(reports, now, tz);
}

/** "Reports per day this week: 0, 1, 0, 2, 0, 0, 1" */
export function sparkLabel(daily: readonly number[]): string {
  return `Reports per day this week: ${daily.join(", ")}`;
}

export function reportsWord(n: number): string {
  return n === 1 ? "1 report" : `${n} reports`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Today", "Yesterday", "12 Nov", or "12 Nov 2025" for another year. Local time. */
export function formatReportDate(ms: number, now: number, lang: UiLang = "en"): string {
  const d = new Date(ms);
  const n = new Date(now);
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(n) - startOf(d)) / DAY_MS);
  if (days === 0) return translate(lang, "time.todayOnly");
  if (days === 1) return translate(lang, "time.yesterdayOnly");
  const months = lang === "en" ? MONTHS : translate(lang, "time.months").split(",");
  const base = `${d.getDate()} ${months[d.getMonth()]}`;
  return d.getFullYear() === n.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}
