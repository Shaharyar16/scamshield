// Recent checks log for "Under the hood". Memory + sessionStorage (this tab only), newest first, max 50.
// PRIVACY: never stores the message. Only metadata and text that already left the device (masked).
import type { Source, Verdict, ScamCategory } from "@scamshield/core";
import type { CallRecord } from "./trackedAdapters";

export interface CheckLogEntry {
  id: string;
  at: number;
  kind: "check" | "second-opinion";
  /** 0 rules, 1 verdict model, 2 cloud second opinion. */
  stage: 0 | 1 | 2;
  source: Source;
  verdict: Verdict;
  category: ScamCategory;
  confidence: number;
  latencyMs: number;
  /** SDK calls made, with the inference mode and where they ran. */
  calls: CallRecord[];
  /** Exactly the masked text that was sent, if anything left the device. */
  maskedPayload?: string;
  /** Rules-only reason or failure note. */
  note?: string;
}

const KEY = "scamshield.checklog.v1";
const MAX = 50;
const listeners = new Set<() => void>();

function load(): CheckLogEntry[] {
  try {
    const raw = globalThis.sessionStorage?.getItem(KEY);
    return raw ? (JSON.parse(raw) as CheckLogEntry[]) : [];
  } catch {
    return [];
  }
}

let entries: CheckLogEntry[] = load();

export function logCheck(entry: Omit<CheckLogEntry, "id" | "at"> & { at?: number }): CheckLogEntry {
  const full: CheckLogEntry = { ...entry, at: entry.at ?? Date.now(), id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}` };
  entries = [full, ...entries].slice(0, MAX);
  try {
    globalThis.sessionStorage?.setItem(KEY, JSON.stringify(entries));
  } catch {
    /* storage blocked: memory only */
  }
  listeners.forEach((l) => l());
  return full;
}

export function getCheckLog(): readonly CheckLogEntry[] {
  return entries;
}

export function subscribeCheckLog(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function clearCheckLog(): void {
  entries = [];
  try {
    globalThis.sessionStorage?.removeItem(KEY);
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l());
}
