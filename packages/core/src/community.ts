// "Scams this week" aggregation (docs/features/community-board.md). Pure, unit-tested.

import type { Language } from "./types.ts";
import type { ReportCategory } from "./report.ts";
import type { ReportSite } from "./labels.ts";
import { CATEGORIES } from "./schema.ts";

export interface ReportLite { category: ReportCategory; maskedText: string; site: ReportSite; language: Language; createdAtMs: number; seed?: boolean }

export interface CommunityRow {
  category: ReportCategory;
  thisWeek: number;
  lastWeek: number;
  trend: "up" | "down" | "same" | "new";
  /** "new this week", "up 48%", "down 9%", "up from 1", "down from 3", "same as last week" */
  trendText: string;
  /** Reports per local day, oldest first; daily[6] = today. */
  daily: number[];
  /** Newest this-week maskedText (else newest last-week). */
  example: string;
}

export interface CommunitySummary {
  rows: CommunityRow[];
  /** Sites with count > 0 over all 14 days; percents sum to exactly 100 (largest remainder). */
  sites: { site: ReportSite; count: number; percent: number }[];
  total: number;
  seedCount: number;
}

const DAY = 86_400_000;
const SITE_ORDER: readonly ReportSite[] = ["whatsapp", "sms", "gmail", "web", "other"];

/** Trend words. Never colour alone: the words carry the meaning. */
export function trendFor(thisWeek: number, lastWeek: number): Pick<CommunityRow, "trend" | "trendText"> {
  if (lastWeek === 0 && thisWeek > 0) return { trend: "new", trendText: "new this week" };
  if (thisWeek === lastWeek) return { trend: "same", trendText: "same as last week" };
  const trend = thisWeek > lastWeek ? "up" : "down";
  if (thisWeek >= 3 && lastWeek >= 3) return { trend, trendText: `${trend} ${Math.round((Math.abs(thisWeek - lastWeek) / lastWeek) * 100)}%` };
  return { trend, trendText: `${trend} from ${lastWeek}` };
}

/** Percentages that sum to 100: largest remainder; ties to the higher count, then site order. */
export function sitePercents(counts: { site: ReportSite; count: number }[]): { site: ReportSite; count: number; percent: number }[] {
  const total = counts.reduce((s, c) => s + c.count, 0);
  if (!total) return [];
  const rows = counts.filter((c) => c.count > 0).map((c) => {
    const exact = (c.count / total) * 100;
    return { ...c, percent: Math.floor(exact), rem: exact - Math.floor(exact) };
  });
  let left = 100 - rows.reduce((s, r) => s + r.percent, 0);
  const order = [...rows].sort((a, b) => b.rem - a.rem || b.count - a.count || SITE_ORDER.indexOf(a.site) - SITE_ORDER.indexOf(b.site));
  for (const r of order) { if (left <= 0) break; if (r.rem > 0) { r.percent++; left--; } }
  return rows
    .sort((a, b) => b.count - a.count || SITE_ORDER.indexOf(a.site) - SITE_ORDER.indexOf(b.site))
    .map(({ site, count, percent }) => ({ site, count, percent }));
}

/**
 * This week = the last 7 local calendar days including today; last week = the 7 before.
 * tzOffsetMinutes = minutes AHEAD of UTC (Pakistan: 300), i.e. -new Date().getTimezoneOffset().
 */
export function aggregateReports(reports: readonly ReportLite[], now: number, tzOffsetMinutes = 0): CommunitySummary {
  const shift = tzOffsetMinutes * 60_000;
  const dayOf = (ms: number) => Math.floor((ms + shift) / DAY);
  const today = dayOf(now);
  const recent = reports
    .map((r) => ({ r, ago: today - dayOf(r.createdAtMs) }))
    .filter((x) => x.ago >= 0 && x.ago <= 13);

  const byCat = new Map<ReportCategory, { thisWeek: number; lastWeek: number; daily: number[]; newestThis?: ReportLite; newestLast?: ReportLite }>();
  for (const { r, ago } of recent) {
    const e = byCat.get(r.category) ?? { thisWeek: 0, lastWeek: 0, daily: [0, 0, 0, 0, 0, 0, 0] };
    if (ago <= 6) {
      e.thisWeek++;
      e.daily[6 - ago]++;
      if (!e.newestThis || r.createdAtMs > e.newestThis.createdAtMs) e.newestThis = r;
    } else {
      e.lastWeek++;
      if (!e.newestLast || r.createdAtMs > e.newestLast.createdAtMs) e.newestLast = r;
    }
    byCat.set(r.category, e);
  }

  const catOrder = (c: ReportCategory) => (CATEGORIES as readonly string[]).indexOf(c);
  const rows: CommunityRow[] = [...byCat.entries()]
    .map(([category, e]) => ({
      category, thisWeek: e.thisWeek, lastWeek: e.lastWeek, ...trendFor(e.thisWeek, e.lastWeek), daily: e.daily,
      example: (e.newestThis ?? e.newestLast)?.maskedText ?? "",
    }))
    .sort((a, b) => b.thisWeek - a.thisWeek || b.lastWeek - a.lastWeek || catOrder(a.category) - catOrder(b.category));

  const siteCounts = SITE_ORDER.map((site) => ({ site, count: recent.filter((x) => x.r.site === site).length }));
  return { rows, sites: sitePercents(siteCounts), total: recent.length, seedCount: recent.filter((x) => x.r.seed).length };
}

/**
 * Map a Firestore report doc to ReportLite. Tolerant of extra fields (seed docs carry `seed: true`,
 * `uid: "seed"`); returns null for anything malformed so one bad doc can't break the board.
 * `createdAtMs` comes from the app (`doc.get("createdAt")?.toMillis()`); pending server timestamps → null.
 */
export function reportLiteFrom(data: Record<string, unknown>, createdAtMs: number | null | undefined): ReportLite | null {
  const cat = data.category;
  const site = data.site;
  const lang = data.language;
  if (typeof cat !== "string" || cat === "none" || !(CATEGORIES as readonly string[]).includes(cat)) return null;
  if (typeof data.maskedText !== "string" || !data.maskedText) return null;
  if (!["whatsapp", "gmail", "sms", "web", "other"].includes(site as string)) return null;
  if (typeof createdAtMs !== "number" || !Number.isFinite(createdAtMs)) return null;
  return {
    category: cat as ReportCategory, maskedText: data.maskedText, site: site as ReportSite,
    language: (["en", "roman_urdu", "urdu", "other"].includes(lang as string) ? lang : "other") as Language,
    createdAtMs, ...(data.seed === true ? { seed: true } : {}),
  };
}

/** SVG polyline points for a 96×30 sparkline of `daily` (oldest left). */
export function sparklinePoints(daily: readonly number[], width = 96, height = 30, pad = 2): string {
  const max = Math.max(1, ...daily);
  const step = daily.length > 1 ? (width - pad * 2) / (daily.length - 1) : 0;
  return daily.map((v, i) => `${(pad + i * step).toFixed(1)},${(height - pad - (v / max) * (height - pad * 2)).toFixed(1)}`).join(" ");
}
