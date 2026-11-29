// Family circle (docs/features/family-circle.md): pure document builders and view logic.
// Every builder mirrors a transition the DEPLOYED firestore.rules allow (see comments), so the Firestore layer
// (lib/family.ts) stays a thin wrapper. No Firebase imports here: field values (arrayUnion, serverTimestamp...)
// are injected, which keeps this file testable in Node.
import {
  ALERT_SNIPPET_MAX,
  JOIN_CODE_ALPHABET,
  isValidDeviceLabel,
  looksMaskedForUpload,
  normalizeJoinCode,
  type AlertAction,
  type AlertCategory,
  type AlertSite,
  type FamilyAlertFields,
  type Source,
} from "@scamshield/core";

export const FAMILY_KEY = "scamshield.family.v1";
export const FAMILY_NAME_MAX = 40;
export const MAX_MEMBERS = 10;
/** The rules allow expiresAt <= request.time + 24h. Stay 10 minutes under so a fast client clock isn't refused. */
export const CODE_TTL_MS = 24 * 3_600_000 - 10 * 60_000;

export interface FamilyDoc {
  name: string;
  ownerUid: string;
  members: string[];
  labels: Record<string, string>;
  createdAtMs: number;
  lastJoinCode?: string;
}

export interface FamilyAlert extends FamilyAlertFields {
  id: string;
  uid: string;
  caughtAtMs: number;
  createdAtMs: number;
}

export interface JoinCodeInfo {
  familyId: string;
  familyName: string;
  createdBy: string;
  expiresAtMs: number;
}

export interface LocalFamilyState {
  familyId: string;
  role: "guardian" | "device";
  familyName?: string;
  deviceLabel?: string;
  /** Device: false = paused (nothing is sent, nothing is queued). */
  alertsEnabled?: boolean;
  /** Guardian: the current join code, so "Make a new code" can delete it. */
  code?: string;
  codeExpiresAt?: number;
}

export interface FieldValues<FV> {
  arrayUnion: (...v: unknown[]) => FV;
  arrayRemove: (...v: unknown[]) => FV;
  deleteField: () => FV;
  serverTimestamp: () => FV;
}

// ---------------------------------------------------------------------------------------------
// Validation helpers

export function cleanFamilyName(name: string): string | null {
  const n = name.replace(/\s+/g, " ").trim();
  return n.length >= 1 && n.length <= FAMILY_NAME_MAX ? n : null;
}

export function cleanDeviceLabel(label: string): string | null {
  const l = label.replace(/\s+/g, " ").trim();
  return isValidDeviceLabel(l) ? l : null;
}

// ---------------------------------------------------------------------------------------------
// Builders (one per rules transition)

/**
 * families/{id} create. Rules: Google user, ownerUid == uid, members == [uid], createdAt == request.time,
 * no lastJoinCode, labels empty (or only the owner's valid label).
 */
export function newFamilyDoc<FV>(uid: string, name: string, fv: Pick<FieldValues<FV>, "serverTimestamp">) {
  const clean = cleanFamilyName(name);
  if (!clean) throw new TypeError("Family name must be 1 to 40 characters.");
  return { name: clean, ownerUid: uid, members: [uid], labels: {}, createdAt: fv.serverTimestamp() };
}

/**
 * joinCodes/{code} create. Rules: exactly familyId, familyName (== family.name), createdBy (== uid, a member),
 * expiresAt (request.time < expiresAt <= request.time + 24h).
 */
export function joinCodeDoc<TS>(familyId: string, familyName: string, uid: string, nowMs: number, ts: (ms: number) => TS) {
  return { familyId, familyName, createdBy: uid, expiresAt: ts(nowMs + CODE_TTL_MS) };
}

/**
 * families/{id} self-join update. Rules (isSelfJoin): only members, labels.<uid>, lastJoinCode change;
 * members == before.concat([uid]) (arrayUnion appends); label valid; code valid, unexpired, for this family.
 */
export function joinUpdate<FV>(uid: string, label: string, code: string, fv: Pick<FieldValues<FV>, "arrayUnion">) {
  const l = cleanDeviceLabel(label);
  const c = normalizeJoinCode(code);
  if (!l) throw new TypeError("Laptop name must be 1 to 30 characters, with no long numbers or email.");
  if (!c) throw new TypeError("Invalid join code.");
  if (!/^[A-Za-z0-9_-]+$/.test(uid)) throw new TypeError("Unexpected uid format.");
  return { members: fv.arrayUnion(uid), [`labels.${uid}`]: l, lastJoinCode: c };
}

/** Owner removes a member (isOwnerEdit) or a member leaves (isSelfLeave): drop the uid and its label only. */
export function removeMemberUpdate<FV>(uid: string, fv: Pick<FieldValues<FV>, "arrayRemove" | "deleteField">) {
  if (!/^[A-Za-z0-9_-]+$/.test(uid)) throw new TypeError("Unexpected uid format.");
  return { members: fv.arrayRemove(uid), [`labels.${uid}`]: fv.deleteField() };
}

/** families/{id}/alerts create: exactly the 9 keys the rules accept. */
export function alertDoc<FV, TS>(fields: FamilyAlertFields, uid: string, caughtAtMs: number, fv: Pick<FieldValues<FV>, "serverTimestamp">, ts: (ms: number) => TS) {
  if (!looksMaskedForUpload(fields.maskedSnippet, ALERT_SNIPPET_MAX)) throw new TypeError("Snippet is not masked.");
  return {
    category: fields.category,
    maskedSnippet: fields.maskedSnippet,
    deviceLabel: fields.deviceLabel,
    site: fields.site,
    action: fields.action,
    source: fields.source,
    uid,
    caughtAt: ts(caughtAtMs),
    createdAt: fv.serverTimestamp(),
  };
}

// ---------------------------------------------------------------------------------------------
// Reading docs (tolerant: one malformed doc must not break the dashboard)

const CATS = ["fake_prize", "account_blocked", "family_emergency", "courier_fee", "fake_job", "fake_payment", "investment", "phishing_link", "other"];

export function familyFrom(data: Record<string, unknown> | undefined, createdAtMs: number | null): FamilyDoc | null {
  if (!data || typeof data.name !== "string" || typeof data.ownerUid !== "string" || !Array.isArray(data.members)) return null;
  const labels: Record<string, string> = {};
  if (data.labels && typeof data.labels === "object")
    for (const [k, v] of Object.entries(data.labels as Record<string, unknown>)) if (typeof v === "string") labels[k] = v;
  return {
    name: data.name,
    ownerUid: data.ownerUid,
    members: data.members.filter((m): m is string => typeof m === "string"),
    labels,
    createdAtMs: createdAtMs ?? 0,
    ...(typeof data.lastJoinCode === "string" ? { lastJoinCode: data.lastJoinCode } : {}),
  };
}

export function alertFrom(id: string, data: Record<string, unknown>, caughtAtMs: number | null, createdAtMs: number | null): FamilyAlert | null {
  if (typeof data.category !== "string" || !CATS.includes(data.category)) return null;
  if (typeof data.maskedSnippet !== "string" || typeof data.deviceLabel !== "string") return null;
  const site = (["whatsapp", "gmail", "web"].includes(data.site as string) ? data.site : "web") as AlertSite;
  const action = (data.action === "flagged" ? "flagged" : "blocked") as AlertAction;
  const source = (["rules", "on-device", "cloud"].includes(data.source as string) ? data.source : "rules") as Source;
  const caught = caughtAtMs ?? createdAtMs ?? 0;
  return {
    id,
    category: data.category as AlertCategory,
    maskedSnippet: data.maskedSnippet,
    deviceLabel: data.deviceLabel,
    site,
    action,
    source,
    uid: typeof data.uid === "string" ? data.uid : "",
    caughtAtMs: caught,
    createdAtMs: createdAtMs ?? caught,
  };
}

export function codeInfoFrom(data: Record<string, unknown> | undefined, expiresAtMs: number | null): JoinCodeInfo | null {
  if (!data || typeof data.familyId !== "string" || typeof data.familyName !== "string" || typeof data.createdBy !== "string") return null;
  if (typeof expiresAtMs !== "number") return null;
  return { familyId: data.familyId, familyName: data.familyName, createdBy: data.createdBy, expiresAtMs };
}

export type JoinError = "bad_code" | "expired" | "denied" | "offline" | "full";

/** Check a looked-up code before showing the consent screen. */
export function checkCode(info: JoinCodeInfo | null, nowMs: number): JoinError | null {
  if (!info) return "bad_code";
  if (info.expiresAtMs <= nowMs) return "expired";
  return null;
}

export const JOIN_ERROR_COPY: Record<JoinError, string> = {
  bad_code: "That code didn’t work. Check it with your family member, or ask them for a new one.",
  expired: "That code didn’t work. Check it with your family member, or ask them for a new one.",
  denied: "That code didn’t work. Check it with your family member, or ask them for a new one.",
  full: "This family circle already has 10 laptops. Ask your family member to remove one first.",
  offline: "You’re offline. Joining a family circle needs the internet.",
};

/** Firestore / network error → join error. */
export function joinErrorFrom(e: unknown): JoinError {
  const code = (e as { code?: string })?.code ?? "";
  if (code === "unavailable" || (typeof navigator !== "undefined" && navigator.onLine === false)) return "offline";
  if (code === "permission-denied") return "denied";
  return "bad_code";
}

// ---------------------------------------------------------------------------------------------
// Local state (localStorage, guarded)

export function readLocalFamily(): LocalFamilyState | null {
  try {
    const raw = globalThis.localStorage?.getItem(FAMILY_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<LocalFamilyState>;
    if (typeof p.familyId !== "string" || (p.role !== "guardian" && p.role !== "device")) return null;
    return p as LocalFamilyState;
  } catch {
    return null;
  }
}

export function writeLocalFamily(next: LocalFamilyState | null): void {
  try {
    if (next) globalThis.localStorage?.setItem(FAMILY_KEY, JSON.stringify(next));
    else globalThis.localStorage?.removeItem(FAMILY_KEY);
  } catch {
    /* storage blocked */
  }
}

// ---------------------------------------------------------------------------------------------
// Which screen to show

export type FamilyView =
  | "loading"
  | "signed-out" // anonymous, not in a family
  | "create" // Google, no family
  | "guardian" // Google, owner of a family
  | "device" // in a family as a protected laptop
  | "error";

export function familyView(a: { authReady: boolean; isGoogle: boolean; uid: string | null; family: FamilyDoc | null; familyLoaded: boolean; error: boolean }): FamilyView {
  if (a.error) return "error";
  if (!a.authReady || !a.uid || !a.familyLoaded) return "loading";
  if (a.family) return a.family.ownerUid === a.uid ? "guardian" : "device";
  return a.isGoogle ? "create" : "signed-out";
}

/** Linked laptops = members other than the owner, with their labels. */
export function linkedLaptops(f: FamilyDoc): { uid: string; label: string }[] {
  return f.members.filter((m) => m !== f.ownerUid).map((uid) => ({ uid, label: f.labels[uid] ?? "A linked laptop" }));
}

export const SITE_NAME: Record<AlertSite, string> = { whatsapp: "WhatsApp Web", gmail: "Gmail", web: "ScamShield website or app" };

export { JOIN_CODE_ALPHABET };
