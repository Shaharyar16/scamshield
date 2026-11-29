// Family circle: Firestore + Auth wrappers over the pure builders in familyDocs.ts.
// APIs checked against @firebase/auth and @firebase/firestore typings in node_modules and
// https://firebase.google.com/docs/auth/web/account-linking (linkWithPopup; on auth/credential-already-in-use
// sign in with GoogleAuthProvider.credentialFromError(e) via signInWithCredential).
//
// PRIVACY: an alert carries only what buildFamilyAlert (core) produces: category, a masked snippet (<= 120 chars,
// containsPii + upload-rule checked), laptop label, site, action, source; plus uid and times. Never message text.
import {
  GoogleAuthProvider,
  linkWithPopup,
  onAuthStateChanged,
  signInAnonymously,
  signInWithCredential,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  addDoc,
} from "firebase/firestore";
import { buildFamilyAlert, generateJoinCode, normalizeJoinCode, type AlertSite, type CheckOutput } from "@scamshield/core";
import { app, auth } from "./firebase";
import {
  alertDoc,
  alertFrom,
  checkCode,
  codeInfoFrom,
  familyFrom,
  joinCodeDoc,
  joinErrorFrom,
  joinUpdate,
  newFamilyDoc,
  readLocalFamily,
  removeMemberUpdate,
  writeLocalFamily,
  type FamilyAlert,
  type FamilyDoc,
  type JoinCodeInfo,
  type JoinError,
} from "./familyDocs";

const db = () => getFirestore(app);
const fv = { arrayUnion, arrayRemove, deleteField, serverTimestamp };
const ts = (ms: number) => Timestamp.fromMillis(ms);

export type { FamilyAlert, FamilyDoc, JoinCodeInfo, JoinError };

export const isGoogleUser = (u: User | null) => !!u && !u.isAnonymous && u.providerData.some((p) => p.providerId === "google.com");

export function watchAuth(cb: (u: User | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

export type SignInResult = { ok: true } | { ok: false; reason: "closed" | "failed" };

/**
 * Upgrade the anonymous user to Google, keeping the uid (linkWithPopup). If that Google account already exists,
 * sign in to it instead (uid changes; local history is unaffected). Must run from a click (popup).
 */
export async function signInWithGoogle(): Promise<SignInResult> {
  const provider = new GoogleAuthProvider();
  try {
    if (auth.currentUser?.isAnonymous) await linkWithPopup(auth.currentUser, provider);
    else await signInWithPopup(auth, provider);
    return { ok: true };
  } catch (e) {
    const code = (e as { code?: string }).code ?? "";
    if (code === "auth/credential-already-in-use" || code === "auth/email-already-in-use") {
      const cred = GoogleAuthProvider.credentialFromError(e as never);
      if (cred) {
        try {
          await signInWithCredential(auth, cred);
          return { ok: true };
        } catch (e2) {
          console.warn("Family: sign-in with existing Google account failed", e2);
          return { ok: false, reason: "failed" };
        }
      }
    }
    if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request" || code === "auth/user-cancelled") return { ok: false, reason: "closed" };
    console.warn("Family: Google sign-in failed", code || e);
    return { ok: false, reason: "failed" };
  }
}

/** Sign out of Google and go back to an anonymous session (the rest of the app needs one). */
export async function signOutGoogle(): Promise<void> {
  await signOut(auth);
  await signInAnonymously(auth);
}

/** The caller's family (member of at most one). The rules allow this query because it filters on `members`. */
export function watchMyFamily(uid: string, cb: (f: { id: string; family: FamilyDoc } | null, fromCache: boolean) => void, onError: (e: unknown) => void): () => void {
  const q = query(collection(db(), "families"), where("members", "array-contains", uid), limit(1));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      const d = snap.docs[0];
      const ms = d?.get("createdAt", { serverTimestamps: "estimate" }) as Timestamp | null | undefined;
      const family = d ? familyFrom(d.data(), ms?.toMillis?.() ?? null) : null;
      cb(d && family ? { id: d.id, family } : null, snap.metadata.fromCache);
    },
    onError,
  );
}

/** Newest 50 alerts, live. */
export function watchAlerts(familyId: string, cb: (alerts: FamilyAlert[], fromCache: boolean) => void, onError: (e: unknown) => void): () => void {
  const q = query(collection(db(), "families", familyId, "alerts"), orderBy("createdAt", "desc"), limit(50));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      const out: FamilyAlert[] = [];
      for (const d of snap.docs) {
        const caught = d.get("caughtAt") as Timestamp | null | undefined;
        const created = d.get("createdAt", { serverTimestamps: "estimate" }) as Timestamp | null | undefined;
        const a = alertFrom(d.id, d.data(), caught?.toMillis?.() ?? null, created?.toMillis?.() ?? null);
        if (a) out.push(a);
      }
      cb(out, snap.metadata.fromCache);
    },
    onError,
  );
}

/** Guardian creates the family and its first join code in one batch (the code rule reads the family with getAfter). */
export async function createFamily(name: string): Promise<{ familyId: string; code: string; expiresAtMs: number }> {
  const uid = auth.currentUser?.uid;
  if (!uid || !isGoogleUser(auth.currentUser)) throw new Error("Sign in with Google first.");
  const famRef = doc(collection(db(), "families"));
  const family = newFamilyDoc(uid, name, fv);
  const code = generateJoinCode();
  const now = Date.now();
  const codeData = joinCodeDoc(famRef.id, family.name, uid, now, ts);
  const batch = writeBatch(db());
  batch.set(famRef, family);
  batch.set(doc(db(), "joinCodes", code), codeData);
  await batch.commit();
  const expiresAtMs = codeData.expiresAt.toMillis();
  writeLocalFamily({ familyId: famRef.id, role: "guardian", familyName: family.name, code, codeExpiresAt: expiresAtMs });
  return { familyId: famRef.id, code, expiresAtMs };
}

/** "Make a new code": deletes the previous code (if this browser knows it) and creates a fresh one. */
export async function makeNewCode(familyId: string, familyName: string, oldCode?: string): Promise<{ code: string; expiresAtMs: number }> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Not signed in.");
  const code = generateJoinCode();
  const codeData = joinCodeDoc(familyId, familyName, uid, Date.now(), ts);
  const batch = writeBatch(db());
  if (oldCode && normalizeJoinCode(oldCode)) batch.delete(doc(db(), "joinCodes", oldCode));
  batch.set(doc(db(), "joinCodes", code), codeData);
  await batch.commit();
  const expiresAtMs = codeData.expiresAt.toMillis();
  writeLocalFamily({ ...(readLocalFamily() ?? { role: "guardian" as const }), familyId, role: "guardian", familyName, code, codeExpiresAt: expiresAtMs });
  return { code, expiresAtMs };
}

/** Look a code up (get by id only; listing is denied by the rules). */
export async function lookupCode(input: string): Promise<{ ok: true; code: string; info: JoinCodeInfo } | { ok: false; error: JoinError }> {
  const code = normalizeJoinCode(input);
  if (!code) return { ok: false, error: "bad_code" };
  try {
    const snap = await getDoc(doc(db(), "joinCodes", code));
    if (!snap.exists()) return { ok: false, error: "bad_code" };
    const exp = snap.get("expiresAt") as Timestamp | undefined;
    const info = codeInfoFrom(snap.data(), exp?.toMillis?.() ?? null);
    const err = checkCode(info, Date.now());
    return err ? { ok: false, error: err } : { ok: true, code, info: info! };
  } catch (e) {
    return { ok: false, error: joinErrorFrom(e) };
  }
}

/** Protected laptop joins: one update (arrayUnion uid + labels.<uid> + lastJoinCode), as isSelfJoin requires. */
export async function joinFamily(code: string, info: JoinCodeInfo, label: string): Promise<{ ok: true } | { ok: false; error: JoinError }> {
  const uid = auth.currentUser?.uid;
  if (!uid) return { ok: false, error: "denied" };
  try {
    const update = joinUpdate(uid, label, code, fv);
    await updateDoc(doc(db(), "families", info.familyId), update);
    writeLocalFamily({ familyId: info.familyId, role: "device", familyName: info.familyName, deviceLabel: update[`labels.${uid}`] as string, alertsEnabled: true });
    return { ok: true };
  } catch (e) {
    console.warn("Family: join failed", (e as { code?: string }).code ?? e);
    return { ok: false, error: joinErrorFrom(e) };
  }
}

/** Owner removes a linked laptop. */
export async function removeLaptop(familyId: string, memberUid: string): Promise<void> {
  await updateDoc(doc(db(), "families", familyId), removeMemberUpdate(memberUid, fv));
}

/** This laptop leaves the family (not allowed for the owner). */
export async function leaveFamily(familyId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  await updateDoc(doc(db(), "families", familyId), removeMemberUpdate(uid, fv));
  writeLocalFamily(null);
}

export function setAlertsEnabled(enabled: boolean): void {
  const cur = readLocalFamily();
  if (cur?.role === "device") writeLocalFamily({ ...cur, alertsEnabled: enabled });
}

/** Deletes a join code this user created (best effort). */
export async function deleteCode(code: string): Promise<void> {
  if (!normalizeJoinCode(code)) return;
  await deleteDoc(doc(db(), "joinCodes", code)).catch(() => undefined);
}

/**
 * For /check (web): after a finished check, send a masked alert when this browser is a linked, unpaused laptop
 * and the verdict is "scam". No-op otherwise. Never throws (a failed alert must not break the check).
 *   void sendFamilyAlert(text, out, "web");
 */
export async function sendFamilyAlert(message: string, out: CheckOutput, site: AlertSite = "web"): Promise<"sent" | "skipped" | "failed"> {
  const local = readLocalFamily();
  if (!local || local.role !== "device" || local.alertsEnabled === false || !local.deviceLabel) return "skipped";
  const uid = auth.currentUser?.uid;
  if (!uid) return "skipped";
  try {
    const fields = buildFamilyAlert(message, out.result, out.names, { site, deviceLabel: local.deviceLabel });
    if (!fields) return "skipped";
    // caughtAt must be <= the server's request.time: back off 2 s for clock skew.
    await addDoc(collection(db(), "families", local.familyId, "alerts"), alertDoc(fields, uid, Date.now() - 2000, fv, ts));
    return "sent";
  } catch (e) {
    console.warn("Family: alert not sent", (e as { code?: string }).code ?? (e as Error).name);
    return "failed";
  }
}
