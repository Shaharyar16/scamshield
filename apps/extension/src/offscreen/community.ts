// Scam-wave read (Phase 9.4, docs/features/scam-wave.md), offscreen side: one read of the 14-day window of masked
// community reports (the same query as the web app's "Scams this week" board), aggregated here with core
// aggregateReports. Only category counts go back to the service worker; masked texts stay in this document.

import type { FirebaseApp } from "firebase/app";
import { collection, getDocs, getFirestore, limit, orderBy, query, Timestamp, where, type Firestore } from "firebase/firestore";
import { aggregateReports, reportLiteFrom, type ReportLite } from "@scamshield/core";
import type { WaveRow } from "../lib/messages.ts";

export const WAVE_WINDOW_MS = 14 * 86_400_000;
export const WAVE_READ_LIMIT = 500;
export const WAVE_READ_TIMEOUT_MS = 10_000;

/** What a Firestore QueryDocumentSnapshot offers (tests pass plain fakes). */
export interface ReportDocLike {
  get(field: string): unknown;
}

/** Docs -> core ReportLite (invalid ones dropped by reportLiteFrom). */
export function reportsFromDocs(docs: readonly ReportDocLike[]): ReportLite[] {
  const out: ReportLite[] = [];
  for (const d of docs) {
    const ts = d.get("createdAt") as { toMillis?: () => number } | null | undefined;
    const r = reportLiteFrom(
      { category: d.get("category"), maskedText: d.get("maskedText"), site: d.get("site"), language: d.get("language"), seed: d.get("seed") },
      typeof ts?.toMillis === "function" ? ts.toMillis() : null,
    );
    if (r) out.push(r);
  }
  return out;
}

/** Category counts only, in aggregateReports' order. */
export function waveRowsFromReports(reports: readonly ReportLite[], now: number, tzOffsetMinutes: number): WaveRow[] {
  return aggregateReports(reports.filter((r) => !r.seed), now, tzOffsetMinutes).rows.map((r) => ({ category: r.category, thisWeek: r.thisWeek, lastWeek: r.lastWeek }));
}

export const localTzOffset = () => -new Date().getTimezoneOffset();

export interface WaveReader {
  rows(): Promise<WaveRow[]>;
}

/** `fetchDocs` is injectable for tests; production runs the Firestore query below. */
export function createWaveReader(
  app: FirebaseApp,
  ready: Promise<void>,
  o: { now?: () => number; fetchDocs?: (sinceMs: number) => Promise<readonly ReportDocLike[]>; timeoutMs?: number } = {},
): WaveReader {
  let db: Firestore | null = null;
  const now = o.now ?? Date.now;
  const fetchDocs =
    o.fetchDocs ??
    (async (sinceMs: number) => {
      // reports: where createdAt >= now - 14 d, newest first, at most 500 (firestore.rules require a limit <= 500).
      const q = query(
        collection((db ??= getFirestore(app)), "reports"),
        where("createdAt", ">=", Timestamp.fromMillis(sinceMs)),
        orderBy("createdAt", "desc"),
        limit(WAVE_READ_LIMIT),
      );
      return (await getDocs(q)).docs;
    });
  return {
    async rows() {
      await ready.catch(() => undefined); // the list rule needs no sign-in; App Check rides along when it is ready
      const t = now();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, rej) => (timer = setTimeout(() => rej(new Error("offline")), o.timeoutMs ?? WAVE_READ_TIMEOUT_MS)));
      try {
        const docs = await Promise.race([fetchDocs(t - WAVE_WINDOW_MS), timeout]);
        return waveRowsFromReports(reportsFromDocs(docs), t, localTzOffset());
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
