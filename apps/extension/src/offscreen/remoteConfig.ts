// Remote Config in the offscreen document (remote-config.md "Extension"). Checks never wait for a fetch: they use
// whatever is active (defaults, or the last activated values the SDK persisted in IndexedDB).

import type { FirebaseApp } from "firebase/app";
import { fetchAndActivate, getRemoteConfig, getValue, isSupported, type RemoteConfig } from "firebase/remote-config";
import { REMOTE_KEYS, type RemoteKey, type RemoteSnapshot } from "../lib/messages.ts";
import { defaultSnapshot, parseRemoteValues, PROMPT_VERSION, REMOTE_DEFAULTS } from "../lib/remoteValues.ts";

const REFETCH_MS = 5 * 60_000;

export interface RemoteConfigHandle {
  snapshot(): RemoteSnapshot;
  refresh(): Promise<RemoteSnapshot>;
  /** Resolves after the first activate attempt (tests / logs). */
  ready: Promise<void>;
}

export function initRemoteConfig(app: FirebaseApp, onSnapshot: (s: RemoteSnapshot) => void): RemoteConfigHandle {
  let rc: RemoteConfig | null = null;
  let snap = defaultSnapshot();
  let fetching = false;

  const read = (): RemoteSnapshot => {
    if (!rc) return { ...snap, status: fetching ? "fetching" : snap.status };
    const r = rc;
    const raw = Object.fromEntries(REMOTE_KEYS.map((k) => [k, getValue(r, k).asString()])) as Record<RemoteKey, string>;
    const values = parseRemoteValues((k) => raw[k]);
    return {
      values, raw,
      sources: Object.fromEntries(REMOTE_KEYS.map((k) => [k, getValue(r, k).getSource()])) as RemoteSnapshot["sources"],
      status: fetching ? "fetching" : r.lastFetchStatus,
      fetchedAt: r.fetchTimeMillis > 0 ? r.fetchTimeMillis : null,
      // Only v1 exists in this build, so any other requested version falls back to it.
      activePromptVersion: PROMPT_VERSION,
    };
  };

  const refresh = async (): Promise<RemoteSnapshot> => {
    if (!rc) return snap;
    fetching = true;
    try {
      await fetchAndActivate(rc);
    } catch (e) {
      console.warn("Remote Config fetch failed; using active values", e);
    } finally {
      fetching = false;
    }
    snap = read();
    onSnapshot(snap);
    return snap;
  };

  const ready = (async () => {
    try {
      // The SDK needs IndexedDB; isSupported() says whether this context has what it needs.
      if (!(await isSupported())) {
        console.warn("Remote Config not supported in this document; using built-in defaults");
        onSnapshot(snap);
        return;
      }
      rc = getRemoteConfig(app);
      rc.settings = { minimumFetchIntervalMillis: 60_000, fetchTimeoutMillis: 10_000 };
      rc.defaultConfig = { ...REMOTE_DEFAULTS };
      snap = read();
      await refresh();
      setInterval(() => void refresh(), REFETCH_MS);
    } catch (e) {
      console.warn("Remote Config init failed; using built-in defaults", e);
      onSnapshot(snap);
    }
  })();

  return { snapshot: () => (rc ? read() : snap), refresh, ready };
}
