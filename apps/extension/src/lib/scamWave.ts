// Scam-wave banner, extension side (Phase 9.4, docs/features/scam-wave.md). Runs in the service worker, with
// chrome.storage.local and the offscreen read injected (unit-tested with a fake Firestore). No new data: only category
// counts from masked reports people chose to share. Nothing about the user's own messages is read.
//
//   Remote Config (already parsed: RemoteValues.scamWave / communityEnabled)
//     -> off, or community_enabled false: no banner and no read
//     -> cached category counts (6 h, chrome.storage.local) or one offscreen read of the 14-day window
//     -> core pickScamWave (a forced scam_wave_category shows even with no reports, e.g. when the read fails)

import { CATEGORIES, pickScamWave, SCAM_WAVE_DEFAULTS, type CommunityRow, type ReportCategory, type ScamWave, type ScamWaveConfig } from "@scamshield/core";
import type { RemoteValues, WaveRow } from "./messages.ts";
import type { KV } from "./stats.ts";

/** chrome.storage.local: { at, rows } (category counts only). */
export const WAVE_CACHE_KEY = "scamWaveCache";
/** chrome.storage.local: the scamWaveDismissKey the user hid ("Hide this for a week"). */
export const WAVE_HIDDEN_KEY = "scamWaveHidden";
export const WAVE_TTL_MS = 6 * 60 * 60_000;

export interface WaveCache {
  at: number;
  rows: WaveRow[];
}

const isReportCategory = (c: unknown): c is ReportCategory =>
  typeof c === "string" && c !== "none" && (CATEGORIES as readonly string[]).includes(c);
const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);

/** Validated category counts (anything odd is dropped). */
export function waveRowsFrom(v: unknown): WaveRow[] {
  if (!Array.isArray(v)) return [];
  const out: WaveRow[] = [];
  for (const r of v.slice(0, 20)) {
    if (!r || typeof r !== "object") continue;
    const x = r as Record<string, unknown>;
    if (isReportCategory(x.category)) out.push({ category: x.category, thisWeek: count(x.thisWeek), lastWeek: count(x.lastWeek) });
  }
  return out;
}

/** A cache entry younger than the TTL (and not from the future), or null. */
export function freshCache(v: unknown, now: number, ttl = WAVE_TTL_MS): WaveCache | null {
  if (!v || typeof v !== "object") return null;
  const at = (v as { at?: unknown }).at;
  if (typeof at !== "number" || !Number.isFinite(at) || at > now || now - at >= ttl) return null;
  return { at, rows: waveRowsFrom((v as { rows?: unknown }).rows) };
}

/** Trimmed rows -> the shape pickScamWave reads (it only looks at category, thisWeek and lastWeek). */
const asCommunityRows = (rows: readonly WaveRow[]): CommunityRow[] =>
  rows.map((r) => ({ ...r, trend: "same", trendText: "", daily: [], example: "" }));

export interface WaveDeps {
  local: KV;
  now: number;
  /** The active Remote Config values (chrome.storage.local["remoteConfig"].values), if any. */
  values?: Partial<RemoteValues> | null;
  /** One read of the 14-day window, aggregated (offscreen:wave-rows). Throws when offline / blocked. */
  fetchRows(): Promise<WaveRow[]>;
}

export function waveConfig(values?: Partial<RemoteValues> | null): ScamWaveConfig {
  const c = values?.scamWave;
  return c ? { enabled: c.enabled !== false, minReports: c.minReports, category: c.category } : SCAM_WAVE_DEFAULTS;
}

/** The wave to show in the popup, or null. Reads Firestore at most once per 6 h. */
export async function loadScamWave(deps: WaveDeps): Promise<ScamWave | null> {
  const cfg = waveConfig(deps.values);
  if (!cfg.enabled || deps.values?.communityEnabled === false) return null;
  let rows: WaveRow[] = [];
  const cached = freshCache((await deps.local.get(WAVE_CACHE_KEY))[WAVE_CACHE_KEY], deps.now);
  if (cached) rows = cached.rows;
  else {
    try {
      rows = waveRowsFrom(await deps.fetchRows());
      await deps.local.set({ [WAVE_CACHE_KEY]: { at: deps.now, rows } satisfies WaveCache });
    } catch {
      // Offline or blocked: not cached, so the next popup open tries again. A forced wave still shows.
      rows = [];
    }
  }
  return pickScamWave({ rows: asCommunityRows(rows) }, cfg);
}
