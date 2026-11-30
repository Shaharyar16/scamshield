// Report flow (docs/features/report-flow.md §4): the masked draft the user previews, the duplicate guard,
// and the one Firestore write. Firestore API checked against the docs and @firebase/firestore typings on
// 2026-11-29: addDoc(collection(db, "reports"), data), serverTimestamp(), FirebaseError.code.
//
// PRIVACY: only toReportFields() output (category, maskedText, site, language) plus createdAt and the
// anonymous uid are written. The raw text, names and the placeholder map never leave this module's caller.
import { buildReport, toReportFields, type CheckResult, type ReportDraft, type ReportSite } from "@scamshield/core";

export type { ReportDraft, ReportSite };

export const REPORTED_KEY = "scamshield.reported.v1";
export const REPORTED_MAX = 200;
/** Firestore queues writes while offline and never rejects, so give up after this long. */
export const SUBMIT_TIMEOUT_MS = 20_000;

export type ReportErrorCode = "offline" | "permission-denied" | "unauthenticated" | "error";

export class ReportError extends Error {
  constructor(readonly code: ReportErrorCode) {
    super(`Report not shared: ${code}`);
  }
}

/** Words the user typed into "Anything else to hide?", trimmed and de-duplicated (case-insensitive). */
export function addHiddenWord(words: readonly string[], word: string): string[] {
  const w = word.trim().replace(/\s+/g, " ");
  if (w.length < 2 || words.some((x) => x.toLowerCase() === w.toLowerCase())) return [...words];
  return [...words, w];
}

/** Build the preview draft. Returns null when core refuses (a known private value survived masking). */
export function makeDraft(
  text: string,
  names: readonly string[],
  hidden: readonly string[],
  result: Pick<CheckResult, "category" | "language">,
): ReportDraft | null {
  try {
    return buildReport(text, [...names, ...hidden], result);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// Duplicate guard: SHA-256 hex of maskedText in localStorage.

export async function hashMasked(maskedText: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(maskedText));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function readReported(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(REPORTED_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export async function alreadyReported(maskedText: string): Promise<boolean> {
  const h = await hashMasked(maskedText);
  return readReported().includes(h);
}

export async function rememberReported(maskedText: string): Promise<void> {
  const h = await hashMasked(maskedText);
  const list = readReported().filter((x) => x !== h);
  list.push(h);
  try {
    localStorage.setItem(REPORTED_KEY, JSON.stringify(list.slice(-REPORTED_MAX)));
  } catch {
    // Storage blocked: the guard just won't remember. Nothing private is lost.
  }
}

// ---------------------------------------------------------------------------------------------
// Writing

/** What submitReport needs from Firebase. Injected so tests can spy on the write. */
export interface ReportWriter {
  /** Resolves to the anonymous uid, or null when sign-in failed. */
  uid(): Promise<string | null>;
  add(doc: Record<string, unknown>): Promise<string>;
}

export function mapReportError(e: unknown): ReportErrorCode {
  if (e instanceof ReportError) return e.code;
  const code = (e as { code?: unknown } | null)?.code;
  if (code === "permission-denied") return "permission-denied";
  if (code === "unauthenticated") return "unauthenticated";
  if (code === "unavailable" || code === "deadline-exceeded") return "offline";
  return "error";
}

export type SubmitResult = { ok: true; id: string } | { ok: true; duplicate: true } | { ok: false; code: ReportErrorCode };

/**
 * Writes exactly one reports/{autoId} doc, unless this masked text was shared before.
 * Never throws: every failure comes back as a code the sheet has copy for.
 */
export async function submitReport(
  draft: Pick<ReportDraft, "maskedText" | "category" | "language" | "hasLongNumber">,
  site: ReportSite,
  writer: ReportWriter,
  opts: { online?: boolean; timeoutMs?: number } = {},
): Promise<SubmitResult> {
  try {
    if (draft.hasLongNumber) return { ok: false, code: "permission-denied" };
    const checked = toReportFields(draft, site);
    if (!checked.ok) return { ok: false, code: "permission-denied" };
    if (await alreadyReported(checked.fields.maskedText)) return { ok: true, duplicate: true };
    if (opts.online === false) return { ok: false, code: "offline" };
    const ms = opts.timeoutMs ?? SUBMIT_TIMEOUT_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new ReportError("offline")), ms);
    });
    try {
      // Sign-in is inside the timeout too: a blocked identitytoolkit / Firestore request never settles.
      const uid = await Promise.race([writer.uid(), timeout]);
      if (!uid) return { ok: false, code: "unauthenticated" };
      const id = await Promise.race([writer.add({ ...checked.fields, uid }), timeout]);
      await rememberReported(checked.fields.maskedText);
      return { ok: true, id };
    } finally {
      clearTimeout(timer);
    }
  } catch (e) {
    return { ok: false, code: mapReportError(e) };
  }
}

/** Marks a local history entry as shared (history.md: HistoryRecord.reported). Failures are ignored. */
export async function markHistoryReported(historyId: string | undefined): Promise<void> {
  if (!historyId) return;
  try {
    const h = await import("./history");
    await h.updateCheck(historyId, { reported: true });
  } catch {
    // History is optional.
  }
}

/** The real writer. Loaded lazily so Firestore stays out of the first page load. */
export async function firestoreWriter(): Promise<ReportWriter> {
  const [{ app, auth, ready }, fs] = await Promise.all([import("./firebase"), import("firebase/firestore")]);
  const db = fs.getFirestore(app);
  return {
    uid: async () => {
      await ready;
      return auth.currentUser?.uid ?? null;
    },
    add: async (fields) => {
      // createdAt must be the server's time (rules: == request.time).
      const ref = await fs.addDoc(fs.collection(db, "reports"), { ...fields, createdAt: fs.serverTimestamp() });
      return ref.id;
    },
  };
}
