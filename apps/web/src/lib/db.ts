// The single owner of the local IndexedDB database "scamshield" (docs/features/history.md §4).
// Local only: nothing here is ever synced, uploaded or tied to the anonymous uid.
// Stores: `checks` (history, see lib/history.ts) and `hood` (Under the hood log, see under-the-hood.md).
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Language, ScamCategory, Source, Verdict } from "@scamshield/core";

export type Site = "web" | "whatsapp" | "gmail";

/** One past check. PRIVACY: masked preview + reasons only. Never the raw message, never flag quotes. */
export interface HistoryRecord {
  id: string;
  createdAt: number;
  kind: "text" | "screenshot";
  surface: "web" | "extension";
  site: Site;
  /** maskText(text, names).masked cut to 200 chars at a word boundary; screenshots: "Payment screenshot". */
  preview: string;
  verdict: Verdict;
  confidence: number;
  category: ScamCategory;
  language: Language;
  source: Source;
  latencyMs: number;
  stage: 0 | 1 | 2;
  /** RedFlag.reason only. Quotes are raw substrings of the message, so they are NOT stored. */
  flagReasons: string[];
  advice: string;
  /** Second-opinion title, masked again before storing. */
  secondOpinionTitle?: string;
  feedback?: "not_scam";
  reported?: boolean;
}

/** Under-the-hood entry. The exact shape is owned by lib/hood.ts (under-the-hood.md); the store only needs id + at. */
export interface HoodRecord {
  id: string;
  at: number;
  [key: string]: unknown;
}

export interface ScamShieldDB extends DBSchema {
  checks: {
    key: string;
    value: HistoryRecord;
    indexes: { "by-createdAt": number; "by-verdict": Verdict; "by-source": Source; "by-site": Site };
  };
  hood: { key: string; value: HoodRecord; indexes: { "by-at": number } };
}

export const DB_NAME = "scamshield";
export const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<ScamShieldDB>> | null = null;

/**
 * Opens the database once. Rejects when IndexedDB is missing or blocked (some private windows);
 * callers show the "History can't be saved in this browser window" state. A failed open is retried next call.
 */
export function getDb(): Promise<IDBPDatabase<ScamShieldDB>> {
  if (!dbPromise) {
    if (typeof indexedDB === "undefined") return Promise.reject(new Error("IndexedDB is not available"));
    dbPromise = openDB<ScamShieldDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        const c = db.createObjectStore("checks", { keyPath: "id" });
        c.createIndex("by-createdAt", "createdAt");
        c.createIndex("by-verdict", "verdict");
        c.createIndex("by-source", "source");
        c.createIndex("by-site", "site");
        db.createObjectStore("hood", { keyPath: "id" }).createIndex("by-at", "at");
      },
    }).catch((e: unknown) => {
      dbPromise = null;
      throw e;
    });
  }
  return dbPromise;
}
