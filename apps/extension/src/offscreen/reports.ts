// Report flow, Firestore side (report-flow.md section 4). Runs in the offscreen document with the anonymous user.
// Only core toReportFields output (masked text + enum fields) is written, plus uid and a server timestamp;
// firestore.rules check every field again (hasOnly keys, no 7+ digit run, no email, enums).

import type { FirebaseApp } from "firebase/app";
import type { Auth } from "firebase/auth/web-extension";
import { addDoc, collection, getFirestore, serverTimestamp, type Firestore } from "firebase/firestore";
import type { ReportFields } from "@scamshield/core";

export type ReportWriteError = "offline" | "permission-denied" | "unauthenticated" | "error";
export type ReportWriteResult = { ok: true } | { ok: false; error: ReportWriteError };

/** Writes one `reports` doc. */
export interface ReportWriter {
  write(fields: ReportFields): Promise<ReportWriteResult>;
}

/** Firestore queues writes while offline and resolves only when the server acks, so give up after this long. */
export const REPORT_WRITE_TIMEOUT_MS = 20_000;

export function reportErrorCode(e: unknown): ReportWriteError {
  const c = String((e as { code?: unknown } | null)?.code ?? "");
  if (c.includes("permission-denied")) return "permission-denied";
  if (c.includes("unauthenticated")) return "unauthenticated";
  if (c.includes("unavailable") || c.includes("deadline-exceeded") || (typeof navigator !== "undefined" && !navigator.onLine)) return "offline";
  return "error";
}

export function createReportWriter(app: FirebaseApp, auth: Auth, ready: Promise<void>, timeoutMs = REPORT_WRITE_TIMEOUT_MS): ReportWriter {
  let db: Firestore | null = null;
  const fs = () => (db ??= getFirestore(app));
  return {
    async write(fields) {
      await ready;
      const uid = auth.currentUser?.uid;
      if (!uid) return { ok: false, error: "unauthenticated" };
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const write = addDoc(collection(fs(), "reports"), {
          category: fields.category, maskedText: fields.maskedText, site: fields.site, language: fields.language,
          uid, createdAt: serverTimestamp(),
        });
        const timeout = new Promise<"timeout">((r) => (timer = setTimeout(() => r("timeout"), timeoutMs)));
        const res = await Promise.race([write, timeout]);
        if (res === "timeout") return { ok: false, error: "offline" };
        return { ok: true };
      } catch (e) {
        console.warn("Report not shared", e);
        return { ok: false, error: reportErrorCode(e) };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
