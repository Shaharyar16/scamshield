// Live Firestore feed for /community (docs/features/community-board.md §4).
// API checked against @firebase/firestore 4.x typings in node_modules (getFirestore(app), query, where, orderBy,
// limit, onSnapshot(query, { includeMetadataChanges }, next, error), Timestamp.fromMillis, DocumentSnapshot.get
// with { serverTimestamps: "estimate" }).
//
// Two listeners:
//  1. the 14-day window (where createdAt >= now-14d, orderBy createdAt desc, limit 500). Range + orderBy on one
//     field use the automatic single-field index, so no composite index is needed.
//  2. only when the window holds < 5 reports: the latest 50 (orderBy createdAt desc, limit 50), shown under an
//     honest "Most recent reports" heading with dates (orchestrator note in the spec).
// Only `category`, `maskedText`, `site`, `language`, `createdAt` and `seed` are read. `uid` is never read or shown.
import { useEffect, useState } from "react";
import {
  collection,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  Timestamp,
  where,
  type QuerySnapshot,
} from "firebase/firestore";
import { reportLiteFrom, type ReportLite } from "@scamshield/core";
import { app } from "../../lib/firebase";
import { DAY_MS, MIN_WINDOW_REPORTS, RECENT_LIMIT, WINDOW_DAYS, WINDOW_LIMIT, boardMode, type BoardMode } from "../../lib/community";

export type FeedStatus = "loading" | "ready" | "offline-empty" | "error";

export interface CommunityFeed {
  status: FeedStatus;
  mode: BoardMode;
  /** The reports to show: the 14-day window, or the most recent ones in "recent" mode. */
  reports: ReportLite[];
  /** True when what's shown came from the local cache, or the browser is offline. */
  offline: boolean;
  /** When the window query was made (for "this week" arithmetic). */
  now: number;
  retry: () => void;
}

/**
 * Give up waiting for the server after this long with nothing to show. An ad blocker that blocks Firestore's
 * Listen channel (net::ERR_BLOCKED_BY_CLIENT) never errors: the SDK just retries, so this is what ends it.
 */
const SERVER_TIMEOUT_MS = 10_000;

function toReports(snap: QuerySnapshot): ReportLite[] {
  const out: ReportLite[] = [];
  for (const d of snap.docs) {
    const ts = d.get("createdAt", { serverTimestamps: "estimate" }) as Timestamp | null | undefined;
    const r = reportLiteFrom(
      {
        category: d.get("category"),
        maskedText: d.get("maskedText"),
        site: d.get("site"),
        language: d.get("language"),
        seed: d.get("seed"),
      },
      ts && typeof ts.toMillis === "function" ? ts.toMillis() : null,
    );
    if (r) out.push(r);
  }
  return out;
}

interface Snap {
  reports: ReportLite[];
  fromCache: boolean;
}

function isOnline(): boolean {
  return typeof navigator === "undefined" || navigator.onLine !== false;
}

/** `enabled` = Remote Config community_enabled: when false, nothing is read from Firestore. */
export function useCommunityReports(enabled = true): CommunityFeed {
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [online, setOnline] = useState(isOnline);
  const [win, setWin] = useState<Snap | null>(null);
  const [winFromServer, setWinFromServer] = useState(false);
  const [recent, setRecent] = useState<Snap | null>(null);
  const [needRecent, setNeedRecent] = useState(false);
  const [error, setError] = useState(false);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);

  // Window listener.
  useEffect(() => {
    if (!enabled) return;
    const started = Date.now();
    setNow(started);
    setWin(null);
    setWinFromServer(false);
    setRecent(null);
    setNeedRecent(false);
    setError(false);
    setTimedOut(false);
    const db = getFirestore(app);
    const q = query(
      collection(db, "reports"),
      where("createdAt", ">=", Timestamp.fromMillis(started - WINDOW_DAYS * DAY_MS)),
      orderBy("createdAt", "desc"),
      limit(WINDOW_LIMIT),
    );
    const timer = window.setTimeout(() => setTimedOut(true), SERVER_TIMEOUT_MS);
    const unsub = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snap) => {
        const reports = toReports(snap);
        const fromCache = snap.metadata.fromCache;
        setWin({ reports, fromCache });
        if (!fromCache) {
          window.clearTimeout(timer);
          setWinFromServer(true);
          setError(false);
          // Once we know the window is thin, keep the recent listener for the rest of the visit.
          if (reports.length < MIN_WINDOW_REPORTS) setNeedRecent(true);
        }
      },
      (e) => {
        console.warn("Scams board: window query failed", e.code ?? e);
        window.clearTimeout(timer);
        setError(true);
      },
    );
    return () => {
      window.clearTimeout(timer);
      unsub();
    };
  }, [attempt, enabled]);

  // Recent listener (only when the window is thin).
  useEffect(() => {
    if (!needRecent) return;
    const db = getFirestore(app);
    const q = query(collection(db, "reports"), orderBy("createdAt", "desc"), limit(RECENT_LIMIT));
    return onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snap) => setRecent({ reports: toReports(snap), fromCache: snap.metadata.fromCache }),
      (e) => {
        console.warn("Scams board: recent query failed", e.code ?? e);
        setError(true);
      },
    );
  }, [needRecent, attempt]);

  const retry = () => setAttempt((n) => n + 1);

  const windowCount = win?.reports.length ?? 0;
  const mode: BoardMode = winFromServer || windowCount >= MIN_WINDOW_REPORTS ? boardMode(windowCount) : "window";
  const shown = mode === "recent" ? recent : win;
  const hasData = (shown?.reports.length ?? 0) > 0;

  let status: FeedStatus;
  if (error && !hasData) status = "error";
  else if (mode === "recent" && !recent) status = "loading";
  else if (winFromServer || hasData) status = "ready";
  else if (!online) status = "offline-empty";
  else if (timedOut) status = "error";
  else status = "loading";

  return {
    status,
    mode,
    reports: shown?.reports ?? [],
    // A cached snapshot right after mount is normal (no banner); a cached one after we had server data means
    // the connection dropped.
    offline: status === "ready" && (!online || (!!shown?.fromCache && winFromServer)),
    now,
    retry,
  };
}
