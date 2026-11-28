import type { Source, Verdict } from "@scamshield/core";
import type { Site } from "../../lib/history";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");

/** "Today, 10:42", "Yesterday, 18:05", "12 Nov" (or "12 Nov 2025" in another year). Local time, 24-hour clock. */
export function formatCheckTime(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const n = new Date(now);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(n) - day(d)) / 86_400_000);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (diff === 0) return `Today, ${hm}`;
  if (diff === 1) return `Yesterday, ${hm}`;
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === n.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

export const HISTORY_SITE_LABEL: Record<Site, string> = { web: "This website", whatsapp: "WhatsApp", gmail: "Gmail" };

/** Lower-case phrase for the row's accessible name. */
export const SOURCE_PHRASE: Record<Source, string> = {
  "on-device": "checked on this laptop",
  cloud: "checked in the cloud, masked",
  rules: "quick look, no AI",
};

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
  { id: "rules", label: "Quick look" },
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
