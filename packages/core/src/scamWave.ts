// Scam-wave alerts (Phase 9.4, docs/features/scam-wave.md). Pure: no DOM, no Firebase, no runtime deps.
// A calm banner, "Going around this week: Courier fee", picked from the masked community reports the
// "Scams this week" board already reads (aggregateReports). Remote Config decides whether it shows and how:
//   scam_wave_enabled      (bool)   master switch
//   scam_wave_min_reports  (number) reports this week needed before a category counts as a wave
//   scam_wave_category     (string) "auto" (or "") = pick from the reports; a category id = always show that one
//                                    (for a wave the team knows about before reports arrive)
// No new data: only categories and counts from reports people chose to share, already masked.
// Android ports this file (same rules, same templates); parity golden: apps/android/tools/scamwave-golden.ts.

import type { CommunitySummary } from "./community.ts";
import type { ReportCategory } from "./report.ts";
import { CATEGORIES } from "./schema.ts";
import { labelsFor, type UiLang } from "./i18n.ts";

export interface ScamWaveConfig {
  enabled: boolean;
  minReports: number;
  /** "" = computed from the reports. */
  category: string;
}

export const SCAM_WAVE_DEFAULTS: ScamWaveConfig = { enabled: true, minReports: 3, category: "" };

export interface ScamWave {
  category: ReportCategory;
  /** Reports in the last 7 local days (0 when forced by Remote Config with no reports yet). */
  thisWeek: number;
  lastWeek: number;
  /** "computed" from reports, or "config" (scam_wave_category). */
  reason: "computed" | "config";
}

export interface ScamWaveStrings {
  /** "{title}" = the board's category title. */
  TITLE: string;
  /** With a count from reports. "{n}" = this week's reports. */
  BODY_COUNT: string;
  BODY_COUNT_ONE: string;
  /** Forced by Remote Config with no reports this week. */
  BODY_CONFIG: string;
  /** Link to the board. */
  SEE_BOARD: string;
  /** Close button's accessible name. */
  DISMISS: string;
}

export const SCAM_WAVE_STRINGS: Record<UiLang, ScamWaveStrings> = {
  en: {
    TITLE: "Going around this week: {title}",
    BODY_COUNT: "{n} masked reports in the last 7 days.",
    BODY_COUNT_ONE: "1 masked report in the last 7 days.",
    BODY_CONFIG: "Many people are getting this kind of message right now.",
    SEE_BOARD: "See scams this week",
    DISMISS: "Hide this for a week",
  },
  ur: {
    TITLE: "اس ہفتے یہ فراڈ عام ہے: {title}",
    BODY_COUNT: "پچھلے 7 دنوں میں {n} رپورٹس (نام اور نمبر چھپا کر)۔",
    BODY_COUNT_ONE: "پچھلے 7 دنوں میں 1 رپورٹ (نام اور نمبر چھپا کر)۔",
    BODY_CONFIG: "آج کل بہت سے لوگوں کو اس طرح کے میسج آ رہے ہیں۔",
    SEE_BOARD: "اس ہفتے کے فراڈ دیکھیں",
    DISMISS: "اسے ایک ہفتے کے لیے چھپائیں",
  },
};

export const SCAM_WAVE_UR_NOTES: Record<string, string> = {
  TITLE: "A small banner at the top of the Check screen, the extension popup and the Android home screen. {title} is the board's category title, e.g. “کوریئر فیس”.",
  BODY_COUNT: "{n} is a number of reports people shared (names and numbers hidden).",
};

/** For scripts/urdu-review.mjs: { en, ur, notes } with matching keys. */
export function scamWaveUrduReview(): { en: ScamWaveStrings; ur: ScamWaveStrings; notes: Record<string, string> } {
  return { en: SCAM_WAVE_STRINGS.en, ur: SCAM_WAVE_STRINGS.ur, notes: SCAM_WAVE_UR_NOTES };
}

const isReportCategory = (c: string): c is ReportCategory => c !== "none" && (CATEGORIES as readonly string[]).includes(c);

/** Read the three Remote Config values (strings from getValue().asString()), falling back to the defaults. */
export function scamWaveConfigFrom(raw: { enabled?: string | boolean; minReports?: string | number; category?: string }): ScamWaveConfig {
  const en = raw.enabled;
  const enabled = typeof en === "boolean" ? en : typeof en === "string" && en.trim() !== "" ? /^(1|true|yes|on)$/i.test(en.trim()) : SCAM_WAVE_DEFAULTS.enabled;
  const n = typeof raw.minReports === "number" ? raw.minReports : Number.parseFloat(String(raw.minReports ?? ""));
  const minReports = Number.isFinite(n) && n >= 1 ? Math.floor(n) : SCAM_WAVE_DEFAULTS.minReports;
  const category = typeof raw.category === "string" ? raw.category.trim() : "";
  return { enabled, minReports, category: isReportCategory(category) ? category : "" };
}

/**
 * The wave to show, or null. Forced category first (scam_wave_category). Otherwise the most-reported category this
 * week ("other" never counts) with at least minReports reports that is new or rising (thisWeek > lastWeek).
 * Ties keep aggregateReports' order (most this week, then most last week, then category order).
 */
export function pickScamWave(summary: Pick<CommunitySummary, "rows">, cfg: ScamWaveConfig): ScamWave | null {
  if (!cfg.enabled) return null;
  if (cfg.category && isReportCategory(cfg.category)) {
    const row = summary.rows.find((r) => r.category === cfg.category);
    return { category: cfg.category, thisWeek: row?.thisWeek ?? 0, lastWeek: row?.lastWeek ?? 0, reason: "config" };
  }
  const row = summary.rows.find((r) => r.category !== "other" && r.thisWeek >= cfg.minReports && r.thisWeek > r.lastWeek);
  return row ? { category: row.category, thisWeek: row.thisWeek, lastWeek: row.lastWeek, reason: "computed" } : null;
}

/** Banner text in the UI language: the board's title for the category and one plain line. */
export function scamWaveText(wave: ScamWave, lang: UiLang): { title: string; body: string; nextStep: string } {
  const l: UiLang = lang === "ur" ? "ur" : "en";
  const S = SCAM_WAVE_STRINGS[l];
  const L = labelsFor(l);
  const title = S.TITLE.replace("{title}", () => L.communityLabel(wave.category).title);
  const body = wave.thisWeek <= 0 ? S.BODY_CONFIG : wave.thisWeek === 1 ? S.BODY_COUNT_ONE : S.BODY_COUNT.replace("{n}", () => String(wave.thisWeek));
  const nextStep = L.nextStepFor({ verdict: "scam", category: wave.category }) ?? "";
  return { title, body, nextStep };
}

/** Key for "Hide this for a week": the category plus the local ISO week it was hidden in. */
export function scamWaveDismissKey(category: ReportCategory, nowMs: number, tzOffsetMinutes = 0): string {
  const day = Math.floor((nowMs + tzOffsetMinutes * 60_000) / 86_400_000);
  // 1970-01-01 was a Thursday; weeks start on Monday.
  return `${category}:${Math.floor((day + 3) / 7)}`;
}
