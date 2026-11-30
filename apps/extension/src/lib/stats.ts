// Daily counters for the popup (chrome.storage.local) and per-site toggles (chrome.storage.sync).
// Pure functions + a tiny storage interface so the logic is unit-testable without Chrome.

import { isUiLang, type CheckResult, type Source, type UiLang } from "@scamshield/core";
import type { Site } from "./messages.ts";

export interface DailyStats {
  /** Local calendar day, YYYY-MM-DD. Counters reset when it changes. */
  day: string;
  checkedToday: number;
  scamsToday: number;
  suspiciousToday: number;
  /** Where the checks ran. */
  rules: number;
  onDevice: number;
  cloud: number;
  /** "It's not a scam" taps. */
  markedNotScam: number;
  /** Checks that failed inside the extension (offscreen error). */
  errors: number;
  /** Gemini Nano didn't answer in time, so the message got a quick check only (QA3-P2-10). */
  busy: number;
  /**
   * Message ids already counted today (the content script's hashed ids, never text), so a message checked again
   * (page reload, the chat reopened in a new tab) counts once. Newest last, capped.
   */
  counted?: string[];
  /** Counted ids still waiting for Gemini Nano's late answer: only these may be moved by lateUpgrade. */
  lateIds?: string[];
}

/** Local-only user settings (the Tier 2 privacy page writes these too). */
export interface Settings {
  /**
   * Ask before any cloud call. null (default) = automatic: ask first whenever Gemini Nano isn't available on
   * this laptop, because the local name finder can miss names (QA1-P0-01). true / false = the user's choice.
   */
  askBeforeCloud: boolean | null;
  /** Use the masked cloud path while Gemini Nano downloads (privacy-settings.md). */
  cloudWhileDownloading: boolean;
  /** Bigger text in the popup, welcome tab and in-page cards (large-text.md). */
  largeText: boolean;
  /** Link check on hover / focus (link-check.md). */
  linkCheck: boolean;
  /** Offer "Report" on warning cards (report-flow.md; the web app's "Share masked reports"). */
  shareReports: boolean;
  /** UI language of the card, popup and welcome tab (Phase 9.1). English by default; never sent anywhere. */
  uiLang: UiLang;
  /** A Chrome notification (fixed text, no message content) when a scam arrives in a background WhatsApp tab. */
  bgAlerts: boolean;
}
export const DEFAULT_SETTINGS: Settings = { askBeforeCloud: null, cloudWhileDownloading: true, largeText: false, linkCheck: true, shareReports: true, uiLang: "en", bgAlerts: true };
export const SETTINGS_KEY = "settings";
export function settingsFrom(stored: unknown): Settings {
  const t = typeof stored === "object" && stored !== null ? (stored as Partial<Settings>) : {};
  const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
  return {
    askBeforeCloud: typeof t.askBeforeCloud === "boolean" ? t.askBeforeCloud : null,
    cloudWhileDownloading: bool(t.cloudWhileDownloading, DEFAULT_SETTINGS.cloudWhileDownloading),
    largeText: bool(t.largeText, DEFAULT_SETTINGS.largeText),
    linkCheck: bool(t.linkCheck, DEFAULT_SETTINGS.linkCheck),
    shareReports: bool(t.shareReports, DEFAULT_SETTINGS.shareReports),
    uiLang: isUiLang(t.uiLang) ? t.uiLang : DEFAULT_SETTINGS.uiLang,
    bgAlerts: bool(t.bgAlerts, DEFAULT_SETTINGS.bgAlerts),
  };
}

/** Welcome tab progress (onboarding.md). */
export type OnboardingStep = 1 | 2 | 3 | "done";
export const ONBOARDING_KEY = "onboarding";
export function onboardingFrom(stored: unknown): { step: OnboardingStep; completedAt?: number } {
  const t = typeof stored === "object" && stored !== null ? (stored as { step?: unknown; completedAt?: unknown }) : {};
  const step = t.step === 1 || t.step === 2 || t.step === 3 || t.step === "done" ? t.step : 1;
  return typeof t.completedAt === "number" ? { step, completedAt: t.completedAt } : { step };
}

export type SiteToggles = Record<Site, boolean>;
export const DEFAULT_SITES: SiteToggles = { whatsapp: true, gmail: true };

export const STATS_KEY = "stats";
export const SITES_KEY = "sites";
export const DOWNLOAD_KEY = "modelDownload";

export function dayKey(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function emptyStats(day: string): DailyStats {
  return { day, checkedToday: 0, scamsToday: 0, suspiciousToday: 0, rules: 0, onDevice: 0, cloud: 0, markedNotScam: 0, errors: 0, busy: 0 };
}

/** Returns today's stats, starting fresh if the stored ones are from another day (or missing/corrupt). */
export function currentStats(stored: unknown, today: string): DailyStats {
  if (typeof stored !== "object" || stored === null || (stored as DailyStats).day !== today) return emptyStats(today);
  return { ...emptyStats(today), ...(stored as DailyStats) };
}

export function addResult(s: DailyStats, r: Pick<CheckResult, "verdict" | "source">): DailyStats {
  return {
    ...s,
    checkedToday: s.checkedToday + 1,
    scamsToday: s.scamsToday + (r.verdict === "scam" ? 1 : 0),
    suspiciousToday: s.suspiciousToday + (r.verdict === "suspicious" ? 1 : 0),
    rules: s.rules + (r.source === "rules" ? 1 : 0),
    onDevice: s.onDevice + (r.source === "on-device" ? 1 : 0),
    cloud: s.cloud + (r.source === "cloud" ? 1 : 0),
  };
}

/**
 * Masked text left the laptop for a message first counted as `from`. Each message is counted once, so
 * "checked on this laptop" (rules + onDevice) really means nothing left the laptop for those messages.
 */
export function shiftToCloud(s: DailyStats, from: Source): DailyStats {
  if (from === "rules" && s.rules > 0) return { ...s, rules: s.rules - 1, cloud: s.cloud + 1 };
  if (from === "on-device" && s.onDevice > 0) return { ...s, onDevice: s.onDevice - 1, cloud: s.cloud + 1 };
  return s;
}

export function addError(s: DailyStats): DailyStats {
  return { ...s, errors: s.errors + 1 };
}

/** Gemini Nano timed out on this message; it got a quick check (QA3-P2-10). */
export function addBusy(s: DailyStats): DailyStats {
  return { ...s, busy: s.busy + 1 };
}

/**
 * Gemini Nano's answer came after the timeout and replaced the quick result `from` (QA3-P0-01). The message is
 * still counted once; it moves from "quick check" (and "busy") to the real on-device verdict.
 */
export function lateUpgrade(s: DailyStats, from: Pick<CheckResult, "verdict" | "source">, to: Pick<CheckResult, "verdict" | "source">): DailyStats {
  const dec = (n: number, yes: boolean) => (yes ? Math.max(0, n - 1) : n);
  const minus: DailyStats = {
    ...s,
    checkedToday: dec(s.checkedToday, true),
    scamsToday: dec(s.scamsToday, from.verdict === "scam"),
    suspiciousToday: dec(s.suspiciousToday, from.verdict === "suspicious"),
    rules: dec(s.rules, from.source === "rules"),
    onDevice: dec(s.onDevice, from.source === "on-device"),
    cloud: dec(s.cloud, from.source === "cloud"),
    busy: dec(s.busy, true),
  };
  return addResult(minus, to);
}

const COUNTED_MAX = 1000;
const LATE_MAX = 50;

/**
 * A finished check of message `id`: counted once per day. A repeat check of the same message leaves the numbers
 * as they are (its first verdict stays counted). `late` = Gemini Nano is still working on it (check-late follows).
 */
export function countCheck(s: DailyStats, id: string, r: Pick<CheckResult, "verdict" | "source">, opts: { timedOut?: boolean; late?: boolean } = {}): DailyStats {
  const counted = s.counted ?? [];
  if (counted.includes(id)) return s;
  const next = opts.timedOut ? addBusy(addResult(s, r)) : addResult(s, r);
  return {
    ...next,
    counted: [...counted, id].slice(-COUNTED_MAX),
    ...(opts.late ? { lateIds: [...(s.lateIds ?? []), id].slice(-LATE_MAX) } : {}),
  };
}

/** The late Gemini Nano answer for `id`: moves the count only if that check was counted as waiting for it. */
export function countLate(s: DailyStats, id: string, from: Pick<CheckResult, "verdict" | "source">, to: Pick<CheckResult, "verdict" | "source">): DailyStats {
  const late = s.lateIds ?? [];
  if (!late.includes(id)) return s;
  return { ...lateUpgrade(s, from, to), lateIds: late.filter((x) => x !== id) };
}

export function addNotScam(s: DailyStats): DailyStats {
  return { ...s, markedNotScam: s.markedNotScam + 1 };
}

/** "Undo" after "It's not a scam". */
export function removeNotScam(s: DailyStats): DailyStats {
  return { ...s, markedNotScam: Math.max(0, s.markedNotScam - 1) };
}

export function siteToggles(stored: unknown): SiteToggles {
  const t = typeof stored === "object" && stored !== null ? (stored as Partial<SiteToggles>) : {};
  return {
    whatsapp: typeof t.whatsapp === "boolean" ? t.whatsapp : DEFAULT_SITES.whatsapp,
    gmail: typeof t.gmail === "boolean" ? t.gmail : DEFAULT_SITES.gmail,
  };
}

/** The slice of chrome.storage.StorageArea we use (so tests can pass an in-memory fake). */
export interface KV {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

/**
 * Serialised read-modify-write of the daily counters. Checks finish concurrently; without the queue two
 * updates could read the same old value and one count would be lost.
 */
export class StatsStore {
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private kv: KV, private today: () => string = () => dayKey()) {}

  read(): Promise<DailyStats> {
    return this.enqueue(async () => currentStats((await this.kv.get(STATS_KEY))[STATS_KEY], this.today()));
  }

  update(fn: (s: DailyStats) => DailyStats): Promise<DailyStats> {
    return this.enqueue(async () => {
      const next = fn(currentStats((await this.kv.get(STATS_KEY))[STATS_KEY], this.today()));
      await this.kv.set({ [STATS_KEY]: next });
      return next;
    });
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const p = this.queue.then(job, job);
    this.queue = p.catch(() => undefined);
    return p;
  }
}
