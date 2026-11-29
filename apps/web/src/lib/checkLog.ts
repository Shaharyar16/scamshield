// Recent checks log for "Under the hood". Memory + sessionStorage (this tab only), newest first, max 50.
// PRIVACY: never stores the message. Only metadata and text that already left the device (masked).
import type { Language, RulesReason, Source, Verdict, ScamCategory } from "@scamshield/core";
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
  /** Masked preview of the message (maskText, max 80 chars). Never the raw text. */
  preview?: string;
  /** Stage-0 signal ids. */
  signals?: string[];
  reason?: RulesReason;
  language?: Language;
  /** Why the cloud second opinion ran. */
  escalation?: { reason: "low_confidence" | "language" | "user_asked"; threshold: number; confidence?: number };
  /** Gemini Nano availability when the check started. */
  availability?: string;
  threshold?: number;
  promptVersion?: string;
  /** For second opinions: the check entry it belongs to. */
  parentId?: string;
  /** Set when the step failed: why (e.g. "quota", "busy", "privacy", "cloud"). The verdict fields then repeat the first check's. */
  failed?: string;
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

// Live updates across tabs (each tab has its own sessionStorage, so entries are copied over).
const channel: BroadcastChannel | null = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("scamshield-hood");
// Node (tests): don't keep the process alive.
(channel as unknown as { unref?: () => void } | null)?.unref?.();
channel?.addEventListener("message", (e: MessageEvent<{ type: "add"; entry: CheckLogEntry } | { type: "clear" }>) => {
  const msg = e.data;
  if (msg?.type === "add") {
    const entry = msg.entry;
    if (entries.some((x) => x.id === entry.id)) return;
    entries = [entry, ...entries].sort((a, b) => b.at - a.at).slice(0, MAX);
  } else if (msg?.type === "clear") entries = [];
  else return;
  save();
  listeners.forEach((l) => l());
});

function save() {
  try {
    globalThis.sessionStorage?.setItem(KEY, JSON.stringify(entries));
  } catch {
    /* storage blocked: memory only */
  }
}

/** False when this tab can't persist the log (private window, blocked storage). */
export function logStorageAvailable(): boolean {
  try {
    const k = "__ss_probe";
    globalThis.sessionStorage?.setItem(k, "1");
    globalThis.sessionStorage?.removeItem(k);
    return !!globalThis.sessionStorage;
  } catch {
    return false;
  }
}

export function logCheck(entry: Omit<CheckLogEntry, "id" | "at"> & { at?: number }): CheckLogEntry {
  const full: CheckLogEntry = { ...entry, at: entry.at ?? Date.now(), id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}` };
  entries = [full, ...entries].slice(0, MAX);
  save();
  listeners.forEach((l) => l());
  try {
    channel?.postMessage({ type: "add", entry: full });
  } catch {
    /* ignore */
  }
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
  try {
    channel?.postMessage({ type: "clear" });
  } catch {
    /* ignore */
  }
}
