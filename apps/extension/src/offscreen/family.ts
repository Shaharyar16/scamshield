// Family circle, protected-laptop side (family-circle.md section 4): join with a code, leave, write masked alerts.
// Runs in the offscreen document with the anonymous user. Only alerts built by core buildFamilyAlert (masked,
// keys = ALERT_DOC_KEYS) are written; firestore.rules check every field again.

import type { FirebaseApp } from "firebase/app";
import type { Auth } from "firebase/auth/web-extension";
import {
  addDoc, arrayRemove, arrayUnion, collection, deleteField, doc, getDoc, getFirestore, serverTimestamp, Timestamp, updateDoc,
  type Firestore,
} from "firebase/firestore";
import { ALERT_DOC_KEYS, isValidDeviceLabel, normalizeJoinCode, type FamilyAlertFields } from "@scamshield/core";
import { errorMessage, type FamilyJoinResponse, type FamilyLookupResponse, type FeedbackResponse } from "../lib/messages.ts";
import type { FamilyBackend } from "./handler.ts";

/** Firestore error -> the codes the join screen has copy for. */
function code(e: unknown): string {
  const c = (e as { code?: string })?.code ?? "";
  if (c.includes("permission-denied")) return "denied";
  if (c.includes("unavailable") || (typeof navigator !== "undefined" && !navigator.onLine)) return "offline";
  return errorMessage(e);
}

interface JoinCodeDoc {
  familyId: string;
  familyName: string;
  expiresAt: Timestamp;
}

export function createFamilyBackend(app: FirebaseApp, auth: Auth, ready: Promise<void>): FamilyBackend {
  let db: Firestore | null = null;
  const fs = () => (db ??= getFirestore(app));
  const uid = async () => {
    await ready;
    const u = auth.currentUser?.uid;
    if (!u) throw Object.assign(new Error("Not signed in"), { code: "unavailable" });
    return u;
  };

  async function readCode(input: string): Promise<{ ok: true; code: string; data: JoinCodeDoc } | { ok: false; error: string }> {
    const c = normalizeJoinCode(input);
    if (!c) return { ok: false, error: "bad_code" };
    await uid();
    const snap = await getDoc(doc(fs(), "joinCodes", c));
    if (!snap.exists()) return { ok: false, error: "bad_code" };
    const data = snap.data() as JoinCodeDoc;
    if (!data.expiresAt || data.expiresAt.toMillis() <= Date.now()) return { ok: false, error: "expired" };
    return { ok: true, code: c, data };
  }

  return {
    async lookup(input): Promise<FamilyLookupResponse> {
      try {
        const r = await readCode(input);
        return r.ok ? { ok: true, familyName: r.data.familyName } : r;
      } catch (e) {
        return { ok: false, error: code(e) };
      }
    },

    async join(input, deviceLabel): Promise<FamilyJoinResponse> {
      const label = deviceLabel.trim();
      if (!isValidDeviceLabel(label)) return { ok: false, error: "bad_label" };
      try {
        const r = await readCode(input);
        if (!r.ok) return r;
        const me = await uid();
        // Self-join (rules: members gets exactly our uid appended, labels gets only our label, lastJoinCode = code).
        await updateDoc(doc(fs(), "families", r.data.familyId), { members: arrayUnion(me), [`labels.${me}`]: label, lastJoinCode: r.code });
        return { ok: true, familyId: r.data.familyId, familyName: r.data.familyName };
      } catch (e) {
        return { ok: false, error: code(e) };
      }
    },

    async leave(familyId): Promise<FeedbackResponse> {
      try {
        const me = await uid();
        await updateDoc(doc(fs(), "families", familyId), { members: arrayRemove(me), [`labels.${me}`]: deleteField() });
        return { ok: true };
      } catch (e) {
        const c = code(e);
        return { ok: false, error: c === "denied" ? "not_member" : c };
      }
    },

    async send(familyId, alert: FamilyAlertFields, caughtAt): Promise<FeedbackResponse> {
      try {
        const me = await uid();
        const docData: Record<string, unknown> = { ...alert, uid: me, caughtAt: Timestamp.fromMillis(caughtAt), createdAt: serverTimestamp() };
        // Never write a key the rules don't expect (and never anything but the masked fields).
        for (const k of Object.keys(docData)) if (!(ALERT_DOC_KEYS as readonly string[]).includes(k)) delete docData[k];
        await addDoc(collection(fs(), "families", familyId, "alerts"), docData);
        return { ok: true };
      } catch (e) {
        return { ok: false, error: code(e) };
      }
    },
  };
}
