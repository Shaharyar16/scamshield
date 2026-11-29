// Remote Config (docs/features/remote-config.md). The live source of lib/config.ts.
// API checked against @firebase/remote-config 0.10.0 typings (firebase 13.4) and the docs on 2026-11-29:
//   getRemoteConfig(app), rc.settings { minimumFetchIntervalMillis, fetchTimeoutMillis }, rc.defaultConfig,
//   ensureInitialized, fetchAndActivate, activate, getValue(rc, key).asString()/.getSource()
//   ("static" | "default" | "remote"), rc.lastFetchStatus ("no-fetch-yet" | "success" | "failure" | "throttle"),
//   rc.fetchTimeMillis (-1 before the first fetch), onConfigUpdate(rc, { next, error, complete }) (real-time,
//   JS SDK 12.3.0+; its fetch bypasses minimumFetchIntervalMillis).
// PRIVACY: values only flow down. Nothing about messages, settings or verdicts is sent.
import { useSyncExternalStore } from "react";
import { PROMPT_VERSION, scamWaveConfigFrom, type ScamWaveConfig } from "@scamshield/core";
import { LITE_MODEL, safeModelName } from "./cloudFallback";
import { setConfig, type AppConfig } from "./config";

// TODO(core): these pure helpers belong in packages/core/src/config.ts per the spec (core-engineer).
export const REMOTE_KEYS = [
  "escalation_threshold",
  "cloud_escalation_enabled",
  "scam_keywords_extra",
  "prompt_version",
  "community_enabled",
  "cloud_model_fast",
  "cloud_model_deep",
  "scam_wave_enabled",
  "scam_wave_min_reports",
  "scam_wave_category",
] as const;
export type RemoteKey = (typeof REMOTE_KEYS)[number];
/** Must equal the defaults in remoteconfig.template.json (unit-tested). */
export const REMOTE_DEFAULTS: Record<RemoteKey, string> = {
  escalation_threshold: "0.6",
  cloud_escalation_enabled: "true",
  scam_keywords_extra: "[]",
  prompt_version: PROMPT_VERSION,
  community_enabled: "true",
  cloud_model_fast: LITE_MODEL,
  cloud_model_deep: LITE_MODEL,
  scam_wave_enabled: "true",
  scam_wave_min_reports: "3",
  scam_wave_category: "auto",
};

export interface RemoteValues {
  escalationThreshold: number;
  cloudEscalationEnabled: boolean;
  scamKeywordsExtra: string[];
  promptVersion: string;
  communityEnabled: boolean;
  cloudModelFast: string;
  cloudModelDeep: string;
  scamWave: ScamWaveConfig;
}

function parseBool(v: string, fallback: boolean): boolean {
  const s = v.trim().toLowerCase();
  return s === "true" ? true : s === "false" ? false : fallback;
}

export function parseKeywords(v: string): string[] {
  let arr: unknown;
  try {
    arr = JSON.parse(v);
  } catch {
    return [];
  }
  if (!Array.isArray(arr)) return [];
  const out: string[] = [];
  for (const x of arr) {
    if (typeof x !== "string") continue;
    const k = x.trim().toLowerCase().replace(/\s+/g, " ");
    if (k.length < 2 || k.length > 40 || out.includes(k)) continue;
    out.push(k);
    if (out.length >= 50) break;
  }
  return out;
}

/** Remote strings → typed values. Anything invalid falls back to the built-in default, never throws. */
export function parseRemoteValues(get: (key: RemoteKey) => string): RemoteValues {
  const t = Number(get("escalation_threshold"));
  const pv = get("prompt_version").trim();
  return {
    escalationThreshold: Number.isFinite(t) && t >= 0 && t <= 1 && get("escalation_threshold").trim() !== "" ? t : 0.6,
    cloudEscalationEnabled: parseBool(get("cloud_escalation_enabled"), true),
    scamKeywordsExtra: parseKeywords(get("scam_keywords_extra")),
    promptVersion: /^v\d+$/.test(pv) ? pv : REMOTE_DEFAULTS.prompt_version,
    communityEnabled: parseBool(get("community_enabled"), true),
    cloudModelFast: safeModelName(get("cloud_model_fast"), LITE_MODEL),
    cloudModelDeep: safeModelName(get("cloud_model_deep"), LITE_MODEL),
    scamWave: scamWaveConfigFrom({ enabled: get("scam_wave_enabled"), minReports: get("scam_wave_min_reports"), category: get("scam_wave_category") }),
  };
}

export function toAppConfig(v: RemoteValues): AppConfig {
  return {
    escalationThreshold: v.escalationThreshold,
    cloudEscalationEnabled: v.cloudEscalationEnabled,
    extraKeywords: v.scamKeywordsExtra,
    communityEnabled: v.communityEnabled,
    promptVersion: v.promptVersion,
    cloudModelFast: v.cloudModelFast,
    cloudModelDeep: v.cloudModelDeep,
    scamWave: v.scamWave,
  };
}

// ---------------------------------------------------------------------------------------------
// Live snapshot store

export type RemoteSource = "static" | "default" | "remote";
export type RemoteStatus = "no-fetch-yet" | "fetching" | "success" | "failure" | "throttle";

export interface RemoteSnapshot {
  values: RemoteValues;
  raw: Record<RemoteKey, string>;
  sources: Record<RemoteKey, RemoteSource>;
  status: RemoteStatus;
  /** Last successful fetch (ms), or null. */
  fetchedAt: number | null;
  /** What the app really uses: this build only has core PROMPT_VERSION. */
  activePromptVersion: string;
  /** True once the real-time listener is open. */
  realtime: boolean;
}

function snapshotFrom(get: (k: RemoteKey) => string, sources: Record<RemoteKey, RemoteSource>, status: RemoteStatus, fetchedAt: number | null, realtime: boolean): RemoteSnapshot {
  const raw = Object.fromEntries(REMOTE_KEYS.map((k) => [k, get(k)])) as Record<RemoteKey, string>;
  return { values: parseRemoteValues((k) => raw[k]), raw, sources, status, fetchedAt, activePromptVersion: PROMPT_VERSION, realtime };
}

const DEFAULT_SNAPSHOT: RemoteSnapshot = snapshotFrom(
  (k) => REMOTE_DEFAULTS[k],
  Object.fromEntries(REMOTE_KEYS.map((k) => [k, "default"])) as Record<RemoteKey, RemoteSource>,
  "no-fetch-yet",
  null,
  false,
);

let snapshot: RemoteSnapshot = DEFAULT_SNAPSHOT;
const listeners = new Set<() => void>();

function publish(next: RemoteSnapshot) {
  snapshot = next;
  setConfig(toAppConfig(next.values));
  for (const l of listeners) l();
}

export function getRemoteSnapshot(): RemoteSnapshot {
  return snapshot;
}

export function subscribeRemote(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** React hook: the active values, sources and fetch status. */
export function useRemoteConfig(): RemoteSnapshot {
  return useSyncExternalStore(subscribeRemote, getRemoteSnapshot, getRemoteSnapshot);
}

// ---------------------------------------------------------------------------------------------
// Firebase wiring (loaded lazily so the first paint doesn't wait for it)

/** Background fetches: at most once a minute (the live demo needs fast propagation; traffic is tiny). */
export const MIN_FETCH_INTERVAL_MS = 60_000;
const REFETCH_EVERY_MS = 5 * 60_000;
const STORAGE_SYNC_MS = 10_000;
/** "Refresh values" right after a fetch shows the throttled line instead of fetching again. */
const MANUAL_MIN_GAP_MS = 10_000;

type RcModule = typeof import("firebase/remote-config");
type Rc = import("firebase/remote-config").RemoteConfig;
let rcPromise: Promise<{ m: RcModule; rc: Rc }> | null = null;
let realtime = false;

function load(): Promise<{ m: RcModule; rc: Rc }> {
  if (!rcPromise) {
    rcPromise = Promise.all([import("firebase/remote-config"), import("./firebaseApp")]).then(([m, fb]) => {
      const rc = m.getRemoteConfig(fb.app);
      rc.settings = { minimumFetchIntervalMillis: MIN_FETCH_INTERVAL_MS, fetchTimeoutMillis: 10_000 };
      rc.defaultConfig = { ...REMOTE_DEFAULTS };
      return { m, rc };
    });
    rcPromise.catch(() => {
      rcPromise = null;
    });
  }
  return rcPromise;
}

function read(m: RcModule, rc: Rc, status?: RemoteStatus): RemoteSnapshot {
  const sources = Object.fromEntries(REMOTE_KEYS.map((k) => [k, m.getValue(rc, k).getSource()])) as Record<RemoteKey, RemoteSource>;
  const fetchedAt = rc.fetchTimeMillis > 0 ? rc.fetchTimeMillis : null;
  return snapshotFrom((k) => m.getValue(rc, k).asString(), sources, status ?? rc.lastFetchStatus, fetchedAt, realtime);
}

/**
 * Multi-tab fix. The SDK keeps the active config in memory but stores it in IndexedDB shared by every tab.
 * When another tab activates a new template first, this tab's activate() sees the same eTag in IndexedDB
 * and returns false, so its in-memory values stay old (verified in @firebase/remote-config 0.10.0 source:
 * activate() compares eTags from storage; real-time skips the callback when storage already has the values).
 * Reloading the in-memory cache from storage (the SDK's own initialization step) fixes that. Internal API,
 * so it's guarded: if it ever disappears, tabs just catch up on their next reload.
 */
async function syncFromStorage(rc: Rc): Promise<void> {
  try {
    await (rc as unknown as { _storageCache?: { loadFromStorage?: () => Promise<void> } })._storageCache?.loadFromStorage?.();
  } catch {
    // Keep the in-memory values.
  }
}

const channel: BroadcastChannel | null = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("scamshield-rc");

function isThrottle(e: unknown): boolean {
  return String((e as { code?: unknown } | null)?.code ?? "").includes("throttle");
}

async function fetchNow(manual: boolean): Promise<RemoteSnapshot> {
  const { m, rc } = await load();
  if (manual && rc.fetchTimeMillis > 0 && Date.now() - rc.fetchTimeMillis < MANUAL_MIN_GAP_MS) {
    publish(read(m, rc, "throttle"));
    return snapshot;
  }
  publish({ ...read(m, rc), status: "fetching" });
  const saved = rc.settings.minimumFetchIntervalMillis;
  try {
    // A manual refresh always goes to the server; background refetches respect the interval.
    if (manual) rc.settings = { ...rc.settings, minimumFetchIntervalMillis: 0 };
    const activated = await m.fetchAndActivate(rc);
    await syncFromStorage(rc);
    publish(read(m, rc));
    if (activated) channel?.postMessage("activated");
  } catch (e) {
    publish(read(m, rc, isThrottle(e) ? "throttle" : "failure"));
  } finally {
    rc.settings = { ...rc.settings, minimumFetchIntervalMillis: saved };
  }
  return snapshot;
}

let started = false;

/** Start once per page: last activated values (IndexedDB), then fetch, real-time updates, refetch on focus. */
export function initRemoteConfig(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  void (async () => {
    try {
      const { m, rc } = await load();
      await m.ensureInitialized(rc).catch(() => undefined);
      publish(read(m, rc));
      if (navigator.onLine) await fetchNow(false);
      try {
        m.onConfigUpdate(rc, {
          next: () => {
            void m
              .activate(rc)
              .then(async (activated) => {
                await syncFromStorage(rc);
                publish(read(m, rc, "success"));
                if (activated) channel?.postMessage("activated");
              })
              .catch(() => undefined);
          },
          error: (e) => {
            realtime = false;
            console.info("Remote Config real-time updates stopped; refetching on focus instead.", e.code);
            publish(read(m, rc));
          },
          complete: () => undefined,
        });
        realtime = true;
        publish(read(m, rc));
      } catch {
        realtime = false;
      }
      if (channel)
        channel.onmessage = () => {
          void syncFromStorage(rc).then(() => publish(read(m, rc)));
        };
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible" && navigator.onLine) void fetchNow(false);
      });
      window.addEventListener("online", () => void fetchNow(false));
      setInterval(() => {
        if (document.visibilityState === "visible" && navigator.onLine) void fetchNow(false);
      }, REFETCH_EVERY_MS);
      // Cheap local read (no network): picks up values another tab activated first (see syncFromStorage).
      setInterval(() => {
        if (document.visibilityState !== "visible") return;
        const before = JSON.stringify(snapshot.raw);
        void syncFromStorage(rc).then(() => {
          const next = read(m, rc);
          if (JSON.stringify(next.raw) !== before) publish(next);
        });
      }, STORAGE_SYNC_MS);
    } catch (e) {
      console.info("Remote Config unavailable; using built-in defaults.", e);
      started = false;
    }
  })();
}

/** "Refresh values" on Under the hood. */
export function refreshRemoteConfig(): Promise<RemoteSnapshot> {
  initRemoteConfig();
  return fetchNow(true).catch(() => snapshot);
}
