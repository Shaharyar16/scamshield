import { CATEGORY_LABEL, labelsFor, type ScamCategory, type Source, type UiLang, type Verdict } from "@scamshield/core";
import type { Site } from "../../lib/history";
import { translate } from "../../i18n/translate";
import { localFlagReason } from "../../lib/verdictLabels";

const pad = (n: number) => String(n).padStart(2, "0");

/** "Today, 10:42", "Yesterday, 18:05", "12 Nov" (or "12 Nov 2025" in another year). Local time, 24-hour clock. */
export function formatCheckTime(ms: number, now = Date.now(), lang: UiLang = "en"): string {
  const d = new Date(ms);
  const n = new Date(now);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(n) - day(d)) / 86_400_000);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (diff === 0) return translate(lang, "time.today", { hm });
  if (diff === 1) return translate(lang, "time.yesterday", { hm });
  const months = translate(lang, "time.months").split(",");
  const base = `${d.getDate()} ${months[d.getMonth()]}`;
  return d.getFullYear() === n.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

export const HISTORY_SITE_LABEL: Record<Site, string> = { web: "This website", whatsapp: "WhatsApp", gmail: "Gmail" };

/** Lower-case phrase for the row's accessible name. */
export const SOURCE_PHRASE: Record<Source, string> = {
  "on-device": "checked on this laptop",
  cloud: "checked in the cloud, masked",
  rules: "quick check, no AI",
};

/** Longest flag reason that still reads as a row title. */
const TITLE_MAX = 60;

/**
 * The row title: always the category label, like scam and safe rows (QA4-P2-08). The catch-all category "other"
 * would only say "Warning signs found", so it uses the first warning sign instead when that is short enough.
 */
export function historyTitle(category: ScamCategory, flagReasons: readonly string[], lang: UiLang = "en"): string {
  if (category === "other") {
    const first = flagReasons[0]?.trim().replace(/\.$/, "");
    if (first && first.length <= TITLE_MAX) return lang === "en" ? first : localFlagReason(`${first}.`, lang).replace(/[.۔]$/, "");
  }
  if (lang !== "en") return labelsFor(lang).categoryLabel(category in CATEGORY_LABEL ? category : "none");
  return CATEGORY_LABEL[category] ?? CATEGORY_LABEL.none;
}

export const VERDICT_WORD: Record<Verdict, string> = { scam: "Scam", suspicious: "Check first", safe: "Looks safe" };

export const VERDICT_OPTIONS = [
  { id: "all", label: "All" },
  { id: "scam", label: "Scam" },
  { id: "suspicious", label: "Check first" },
  { id: "safe", label: "Looks safe" },
] as const;

export const SOURCE_OPTIONS = [
  { id: "any", label: "Any" },
  { id: "on-device", label: "This laptop" },
  { id: "cloud", label: "Cloud, masked" },
  { id: "rules", label: "Quick check" },
] as const;

export const SITE_OPTIONS = [
  { id: "anywhere", label: "Anywhere" },
  { id: "web", label: "This website" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "gmail", label: "Gmail" },
] as const;

export type VerdictFilter = (typeof VERDICT_OPTIONS)[number]["id"];
export type SourceFilter = (typeof SOURCE_OPTIONS)[number]["id"];
export type SiteFilter = (typeof SITE_OPTIONS)[number]["id"];

export function pick<T extends string>(value: string | null, options: readonly { id: T }[], fallback: T): T {
  return (options.find((o) => o.id === value)?.id ?? fallback) as T;
}
