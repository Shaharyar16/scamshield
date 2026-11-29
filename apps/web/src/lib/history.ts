// Local check history (docs/features/history.md). IndexedDB via lib/db.ts. Never leaves the device.
//
// PRIVACY: a record holds the MASKED preview, masked reasons/advice and metadata. Never the raw message
// and never the red-flag quotes (they are raw substrings). Use `toHistoryRecord` to build records from a
// check result so masking can't be forgotten; `saveCheck` re-masks any preview that still looks unmasked.
//
// For /check (or the orchestrator): after each finished check call
//   saveCheck(toHistoryRecord(out.result, text, out.names, "web", "text"))           -> id
// and after a second opinion
//   updateCheck(id, { secondOpinionTitle: maskText(op.title, out.names).masked, stage: 2 })
import {
  CATEGORY_LABEL,
  looksMaskedForUpload,
  maskText,
  truncateMasked,
  type CheckResult,
  type SecondOpinion,
  type Source,
  type Verdict,
} from "@scamshield/core";
import { getDb, type HistoryRecord, type Site } from "./db";
import { shownVerdict } from "./verdictLabels";

export type { HistoryRecord, Site } from "./db";

/** A record before it's saved. `id` / `createdAt` are filled in when missing. */
export type NewCheck = Omit<HistoryRecord, "id" | "createdAt"> & Partial<Pick<HistoryRecord, "id" | "createdAt">>;

export interface HistoryFilter {
  verdict?: Verdict | "all";
  source?: Source | "any";
  site?: Site | "anywhere";
  /** Case-insensitive match against preview, category label and reasons. */
  q?: string;
}

export const MAX_RECORDS = 1000;
export const PREVIEW_MAX = 200;
export const SCREENSHOT_PREVIEW = "Payment screenshot";

// ---------------------------------------------------------------------------------------------
// Building records (pure)

/** Build a history record from a finished check. Masks the preview, reasons, advice and any second-opinion title. */
export function toHistoryRecord(
  result: CheckResult,
  text: string,
  names: readonly string[],
  site: Site,
  kind: HistoryRecord["kind"] = "text",
  extra: { secondOpinion?: Pick<SecondOpinion, "title">; surface?: HistoryRecord["surface"] } = {},
): NewCheck {
  const mask = (s: string) => maskText(s, [...names]).masked;
  const preview = kind === "screenshot" ? SCREENSHOT_PREVIEW : truncateMasked(mask(text), PREVIEW_MAX).text;
  const rec: NewCheck = {
    kind,
    surface: extra.surface ?? "web",
    site,
    preview,
    verdict: result.verdict,
    confidence: result.confidence,
    category: result.category,
    language: result.language,
    source: result.source,
    latencyMs: Math.round(result.latencyMs),
    stage: result.stage,
    flagReasons: result.redFlags.map((f) => mask(f.reason)).filter(Boolean),
    advice: mask(result.advice ?? ""),
  };
  if (extra.secondOpinion?.title) {
    rec.secondOpinionTitle = mask(extra.secondOpinion.title);
    rec.stage = 2;
  }
  return rec;
}

/** Last line of defence: a preview that would fail the upload rule (7+ digits, email) gets masked again. */
function safePreview(p: string): string {
  if (!p || looksMaskedForUpload(p, 10_000)) return p;
  return truncateMasked(maskText(p).masked, PREVIEW_MAX).text;
}

// ---------------------------------------------------------------------------------------------
// Filtering (pure)

export function matchesSearch(r: HistoryRecord, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  const hay = [r.preview, CATEGORY_LABEL[r.category] ?? "", ...r.flagReasons, r.secondOpinionTitle ?? ""].join("\n").toLowerCase();
  return hay.includes(needle);
}

export function filterChecks(records: readonly HistoryRecord[], f: HistoryFilter = {}): HistoryRecord[] {
  return records.filter(
    (r) =>
      (!f.verdict || f.verdict === "all" || shownVerdict(r.verdict, r.kind === "screenshot") === f.verdict) &&
      (!f.source || f.source === "any" || r.source === f.source) &&
      (!f.site || f.site === "anywhere" || r.site === f.site) &&
      (!f.q || matchesSearch(r, f.q)),
  );
}

// ---------------------------------------------------------------------------------------------
// Storage

export interface HistoryStore {
  put(r: HistoryRecord): Promise<void>;
  get(id: string): Promise<HistoryRecord | undefined>;
  /** Newest first. */
  all(): Promise<HistoryRecord[]>;
  delete(id: string): Promise<void>;
  clear(): Promise<void>;
  count(): Promise<number>;
  /** Delete the `n` oldest records. */
  deleteOldest(n: number): Promise<void>;
}

const idbStore: HistoryStore = {
  async put(r) {
    await (await getDb()).put("checks", r);
  },
  async get(id) {
    return (await getDb()).get("checks", id);
  },
  async all() {
    const rows = await (await getDb()).getAllFromIndex("checks", "by-createdAt");
    return rows.reverse();
  },
  async delete(id) {
    await (await getDb()).delete("checks", id);
  },
  async clear() {
    await (await getDb()).clear("checks");
  },
  async count() {
    return (await getDb()).count("checks");
  },
  async deleteOldest(n) {
    const tx = (await getDb()).transaction("checks", "readwrite");
    let cursor = await tx.store.index("by-createdAt").openCursor();
    while (cursor && n > 0) {
      await cursor.delete();
      n--;
      cursor = await cursor.continue();
    }
    await tx.done;
  },
};

/** In-memory store with the same behaviour (tests, and a fallback nobody relies on). */
export function memoryStore(): HistoryStore {
  const rows = new Map<string, HistoryRecord>();
  const sorted = () => [...rows.values()].sort((a, b) => b.createdAt - a.createdAt);
  return {
    async put(r) {
      rows.set(r.id, structuredClone(r));
    },
    async get(id) {
      const r = rows.get(id);
      return r && structuredClone(r);
    },
    async all() {
      return sorted().map((r) => structuredClone(r));
    },
    async delete(id) {
      rows.delete(id);
    },
    async clear() {
      rows.clear();
    },
    async count() {
      return rows.size;
    },
    async deleteOldest(n) {
      for (const r of sorted().reverse().slice(0, n)) rows.delete(r.id);
    },
  };
}

let store: HistoryStore = idbStore;
export function __setHistoryStoreForTests(s: HistoryStore | null): void {
  store = s ?? idbStore;
}

// Live updates: same tab (listeners) and other tabs (BroadcastChannel). Messages carry no data.
const listeners = new Set<() => void>();
let channel: BroadcastChannel | null = null;
function getChannel(): BroadcastChannel | null {
  if (channel || typeof BroadcastChannel === "undefined") return channel;
  try {
    channel = new BroadcastChannel("scamshield-history");
    channel.onmessage = () => listeners.forEach((l) => l());
  } catch {
    channel = null;
  }
  return channel;
}
function changed(): void {
  listeners.forEach((l) => l());
  try {
    getChannel()?.postMessage("changed");
  } catch {
    /* ignore */
  }
}
export function subscribeHistory(listener: () => void): () => void {
  listeners.add(listener);
  getChannel();
  return () => listeners.delete(listener);
}

function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Insert or replace a record. Returns its id. Enforces the 1000-record cap. */
export async function saveCheck(entry: NewCheck): Promise<string> {
  const rec: HistoryRecord = {
    ...entry,
    id: entry.id ?? newId(),
    createdAt: entry.createdAt ?? Date.now(),
    preview: safePreview(entry.preview),
  };
  await store.put(rec);
  const n = await store.count();
  if (n > MAX_RECORDS) await store.deleteOldest(n - MAX_RECORDS);
  changed();
  return rec.id;
}

/** Spec name (history.md §4). */
export function addCheck(r: Omit<HistoryRecord, "id" | "createdAt">): Promise<string> {
  return saveCheck(r);
}

export async function updateCheck(id: string, patch: Partial<Omit<HistoryRecord, "id">>): Promise<void> {
  const cur = await store.get(id);
  if (!cur) return;
  const next = { ...cur, ...patch, id };
  if (patch.preview !== undefined) next.preview = safePreview(patch.preview);
  await store.put(next);
  changed();
}

/** Newest first, at most 1000, filtered in memory. */
export async function listChecks(filter?: HistoryFilter): Promise<HistoryRecord[]> {
  const rows = (await store.all()).slice(0, MAX_RECORDS);
  return filter ? filterChecks(rows, filter) : rows;
}

export async function deleteOne(id: string): Promise<void> {
  await store.delete(id);
  changed();
}

export async function deleteAll(): Promise<void> {
  await store.clear();
  changed();
}

/** Spec names (history.md §4). */
export const deleteCheck = deleteOne;
export const deleteAllChecks = deleteAll;

/** Resolves true when the history database can be opened in this browser window. */
export async function historyAvailable(): Promise<boolean> {
  if (store !== idbStore) return true;
  try {
    await getDb();
    return true;
  } catch {
    return false;
  }
}
