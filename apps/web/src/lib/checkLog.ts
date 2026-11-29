// Recent checks log for "Under the hood". Memory + localStorage (every tab of this browser), newest first, max 50.
// PRIVACY: never stores the message. Only metadata and text that already left the device (masked). Every entry goes
// through `sanitizeEntry` before it is kept or saved: known fields only, previews re-masked when they still look
// unmasked, and any cloud prompt or payload that doesn't look masked is dropped.
// The sanitiser is a SAFETY NET, not the masker: callers mask previews first (with the check's names and hidden
// words). On its own it only recognises what maskText can find in text (numbers, emails, CNICs, cards, names it can
// detect); a name it can't detect is caught only when the caller passes it in `names`.
import { looksMaskedForUpload, maskText, truncateMasked } from "@scamshield/core";
import type { Language, RulesReason, Source, Verdict, ScamCategory } from "@scamshield/core";
import { hideWords, type CallRecord } from "./trackedAdapters";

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
  /** Task 9.2b: the learned first check's score (no n-grams: they come from the raw text). */
  learned?: { score: number; used: boolean };
  /** Set when the step failed: why (e.g. "quota", "busy", "privacy", "cloud"). The verdict fields then repeat the first check's. */
  failed?: string;
}

const KEY = "scamshield.checklog.v1";
const MAX = 50;
/** Previews are at most this long (the callers already cut them at 80). */
export const PREVIEW_MAX = 80;
/** Big enough for any real prompt; a cloud prompt is never this long. */
const PROMPT_MAX = 100_000;
const listeners = new Set<() => void>();

const store = (): Storage | undefined => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

/**
 * Text that may be shown in the log: a masked preview. Re-mask it if it still looks unmasked (numbers, emails),
 * then hide any known name (recognised or hidden by the user) that is still in it, whole word, any case.
 */
function safePreview(p: unknown, names: readonly string[] = []): string | undefined {
  if (typeof p !== "string" || !p) return undefined;
  const masked = looksMaskedForUpload(p, 10_000) ? p : maskText(p).masked;
  // Placeholders ("[PERSON_1]", "[link: x.top/…]") are left as they are; only the text between them is searched.
  const hidden = names.length ? masked.split(/(\[[^\]]*\])/).map((part, i) => (i % 2 ? part : hideWords(part, names))).join("") : masked;
  return truncateMasked(hidden, PREVIEW_MAX).text;
}

/** A cloud prompt or payload is kept only if it looks masked; otherwise it is dropped, never stored. */
function safeCloudText(t: unknown): string | undefined {
  return typeof t === "string" && t && looksMaskedForUpload(t, PROMPT_MAX) ? t : undefined;
}

function safeCall(c: CallRecord): CallRecord {
  const out: CallRecord = { stage: c.stage, mode: c.mode, ms: c.ms, ok: c.ok };
  if (c.adapter) out.adapter = c.adapter;
  if (c.inferenceSource) out.inferenceSource = c.inferenceSource;
  if (c.error) out.error = c.error;
  if (typeof c.bytesSent === "number") out.bytesSent = c.bytesSent;
  if (c.model) out.model = c.model;
  // Prompts only exist for calls that went to the cloud. An on-device prompt holds the raw message: never kept.
  const prompt = c.adapter === "runOnDevice" || c.adapter === "runOnDeviceImage" || c.mode === "ONLY_ON_DEVICE" || c.inferenceSource === "on_device" ? undefined : safeCloudText(c.prompt);
  if (prompt) out.prompt = prompt;
  return out;
}

/** Copy only the known fields, with every text field made safe. Anything else (e.g. a raw `text`) is dropped. */
export function sanitizeEntry(e: CheckLogEntry, names: readonly string[] = []): CheckLogEntry {
  const out: CheckLogEntry = {
    id: String(e.id),
    at: Number(e.at),
    kind: e.kind,
    stage: e.stage,
    source: e.source,
    verdict: e.verdict,
    category: e.category,
    confidence: e.confidence,
    latencyMs: e.latencyMs,
    calls: Array.isArray(e.calls) ? e.calls.map(safeCall) : [],
  };
  const payload = safeCloudText(e.maskedPayload);
  if (payload) out.maskedPayload = payload;
  if (typeof e.note === "string") out.note = e.note;
  const preview = safePreview(e.preview, names);
  if (preview) out.preview = preview;
  if (Array.isArray(e.signals)) out.signals = e.signals.filter((x) => typeof x === "string");
  if (e.reason) out.reason = e.reason;
  if (e.language) out.language = e.language;
  if (e.escalation) out.escalation = { reason: e.escalation.reason, threshold: e.escalation.threshold, ...(typeof e.escalation.confidence === "number" ? { confidence: e.escalation.confidence } : {}) };
  if (typeof e.availability === "string") out.availability = e.availability;
  if (typeof e.threshold === "number") out.threshold = e.threshold;
  if (typeof e.promptVersion === "string") out.promptVersion = e.promptVersion;
  if (typeof e.parentId === "string") out.parentId = e.parentId;
  if (typeof e.failed === "string") out.failed = e.failed;
  if (e.learned && typeof e.learned.score === "number" && Number.isFinite(e.learned.score)) out.learned = { score: e.learned.score, used: e.learned.used === true };
  return out;
}

function load(): CheckLogEntry[] {
  try {
    const raw = store()?.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as CheckLogEntry[]) : [];
    return Array.isArray(list) ? list.filter((e) => e && typeof e === "object").map((e) => sanitizeEntry(e)).slice(0, MAX) : [];
  } catch {
    return [];
  }
}

let entries: CheckLogEntry[] = load();
// Write the cleaned copy back, so nothing an older build stored stays on disk unsanitized.
try {
  if (store()?.getItem(KEY)) store()?.setItem(KEY, JSON.stringify(entries));
} catch {
  /* ignore */
}
// Older builds kept the log per tab in sessionStorage: remove that copy.
try {
  globalThis.sessionStorage?.removeItem(KEY);
} catch {
  /* ignore */
}

function save() {
  try {
    store()?.setItem(KEY, JSON.stringify(entries));
  } catch {
    /* storage blocked or full: memory only */
  }
}

function notify() {
  listeners.forEach((l) => l());
}

// Other tabs of this browser: localStorage fires "storage" there, so their logs update live.
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("storage", (e: StorageEvent) => {
    if (e.key !== KEY && e.key !== null) return;
    entries = load();
    notify();
  });
}

/** False when this browser can't persist the log (private window, blocked storage). */
export function logStorageAvailable(): boolean {
  try {
    const s = store();
    if (!s) return false;
    const k = "__ss_probe";
    s.setItem(k, "1");
    s.removeItem(k);
    return true;
  } catch {
    return false;
  }
}

/**
 * Adds an entry. `names`: names found during the check plus the words the user hid. They are only used to re-mask
 * the preview here and are never stored.
 */
export function logCheck(entry: Omit<CheckLogEntry, "id" | "at"> & { at?: number }, names: readonly string[] = []): CheckLogEntry {
  const full = sanitizeEntry({ ...entry, at: entry.at ?? Date.now(), id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}` } as CheckLogEntry, names);
  // Start from what is stored now, so a check made in another tab isn't overwritten.
  const stored = logStorageAvailable() ? load() : entries;
  entries = [full, ...stored.filter((x) => x.id !== full.id)].sort((a, b) => b.at - a.at).slice(0, MAX);
  save();
  notify();
  return full;
}

export function getCheckLog(): readonly CheckLogEntry[] {
  return entries;
}

export function subscribeCheckLog(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** "Clear log": removes the log from this browser (every tab). */
export function clearCheckLog(): void {
  entries = [];
  try {
    store()?.removeItem(KEY);
  } catch {
    /* ignore */
  }
  notify();
}

/** Tests only: re-read the stored log. */
export function __reloadCheckLogForTests(): void {
  entries = load();
}
