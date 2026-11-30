// Family circle (docs/features/family-circle.md): masked scam alerts and join codes. Pure.
// Built where the raw text already is (offscreen document / web page); only the masked alert leaves.

import type { CheckResult, ScamCategory, Source } from "./types.ts";
import { maskText, containsPii, looksMaskedForUpload, truncateMasked } from "./redact.ts";
import { PrivacyViolation } from "./errors.ts";

export type AlertSite = "whatsapp" | "gmail" | "web";
export type AlertAction = "blocked" | "flagged";
export type AlertCategory = Exclude<ScamCategory, "none">;

/** The alert fields core builds. The app adds `uid`, `caughtAt` (Timestamp) and `createdAt` (serverTimestamp()). */
export interface FamilyAlertFields {
  category: AlertCategory;
  maskedSnippet: string;
  deviceLabel: string;
  site: AlertSite;
  action: AlertAction;
  source: Source;
}

/** Exactly the keys firestore.rules accepts on families/{id}/alerts (hasOnly). */
export const ALERT_DOC_KEYS = ["category", "maskedSnippet", "deviceLabel", "site", "action", "source", "uid", "caughtAt", "createdAt"] as const;
export const ALERT_SNIPPET_MAX = 120;
export const DEVICE_LABEL_MAX = 30;

export const CATEGORY_PHRASE: Record<ScamCategory, string> = {
  fake_prize: "a fake prize message",
  account_blocked: "a fake “account blocked” message",
  family_emergency: "a fake family emergency message",
  courier_fee: "a fake courier fee message",
  fake_job: "a fake job offer",
  fake_payment: "a fake payment screenshot",
  investment: "a fake investment offer",
  phishing_link: "a dangerous link",
  other: "a scam message",
  none: "a scam message",
};

/** Device labels must pass the same "looks masked" rule (1..30 chars, no long numbers, no email). */
export function isValidDeviceLabel(label: string): boolean {
  const t = typeof label === "string" ? label.trim() : "";
  return t.length >= 1 && t.length <= DEVICE_LABEL_MAX && looksMaskedForUpload(t, DEVICE_LABEL_MAX);
}

/**
 * Masked alert for a scam caught on this device. Returns null unless the verdict is "scam".
 * The snippet is maskText(message, names), cut to <= 120 chars on a word boundary.
 * Throws PrivacyViolation if the snippet still holds PII or would fail the Firestore rule,
 * and TypeError for an invalid device label or site.
 */
export function buildFamilyAlert(
  message: string,
  result: Pick<CheckResult, "verdict" | "category" | "source">,
  names: readonly string[],
  ctx: { site: AlertSite; deviceLabel: string; action?: AlertAction },
): FamilyAlertFields | null {
  if (result.verdict !== "scam") return null;
  if (ctx.site !== "whatsapp" && ctx.site !== "gmail" && ctx.site !== "web") throw new TypeError(`Invalid alert site: ${String(ctx.site)}`);
  const deviceLabel = typeof ctx.deviceLabel === "string" ? ctx.deviceLabel.trim() : "";
  if (!isValidDeviceLabel(deviceLabel)) throw new TypeError("Device label must be 1 to 30 characters with no long numbers or email.");
  const r = maskText(message, names);
  const maskedSnippet = truncateMasked(r.masked, ALERT_SNIPPET_MAX).text;
  if (containsPii(maskedSnippet, r.map) || !looksMaskedForUpload(maskedSnippet, ALERT_SNIPPET_MAX)) {
    throw new PrivacyViolation("Alert snippet still contains private details; refusing to send.");
  }
  return {
    category: result.category === "none" ? "other" : result.category,
    maskedSnippet,
    deviceLabel,
    site: ctx.site,
    action: ctx.action ?? (ctx.site === "web" ? "flagged" : "blocked"),
    source: result.source,
  };
}

/** "Ammi's laptop blocked a fake prize message at 10:42" (`time` already includes "at …"). */
export function alertHeadline(label: string, category: ScamCategory, action: AlertAction, time: string): string {
  return `${label} ${action} ${CATEGORY_PHRASE[category]} ${time}`.replace(/\s+/g, " ").trim();
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * "at 10:42" today, "yesterday at 10:42", otherwise "on 27 Nov at 10:42". 24-hour clock.
 * tzOffsetMinutes = minutes AHEAD of UTC (Pakistan: 300), i.e. -new Date().getTimezoneOffset().
 */
export function alertTimePhrase(caughtAtMs: number, nowMs: number, tzOffsetMinutes = 0): string {
  const shift = tzOffsetMinutes * 60_000;
  const local = new Date(caughtAtMs + shift);
  const day = (ms: number) => Math.floor((ms + shift) / 86_400_000);
  const hhmm = `${String(local.getUTCHours()).padStart(2, "0")}:${String(local.getUTCMinutes()).padStart(2, "0")}`;
  const diff = day(nowMs) - day(caughtAtMs);
  if (diff === 0) return `at ${hhmm}`;
  if (diff === 1) return `yesterday at ${hhmm}`;
  return `on ${local.getUTCDate()} ${MONTHS[local.getUTCMonth()]} at ${hhmm}`;
}

// ---------------------------------------------------------------------------------------------
// Join codes: 6 chars from the rules' alphabet (no I, L, O, 0, 1), stored without the dash.

export const JOIN_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const JOIN_CODE_LENGTH = 6;

/** Random join code. `randomBytes` defaults to crypto.getRandomValues; rejection sampling keeps it uniform. */
export function generateJoinCode(randomBytes?: (n: number) => Uint8Array): string {
  const bytes = randomBytes ?? ((n: number) => {
    const c = (globalThis as { crypto?: { getRandomValues(a: Uint8Array): Uint8Array } }).crypto;
    if (!c) throw new Error("No secure random source available.");
    return c.getRandomValues(new Uint8Array(n));
  });
  const n = JOIN_CODE_ALPHABET.length; // 31
  const limit = 256 - (256 % n); // 248: bytes >= this would bias the result
  let out = "";
  while (out.length < JOIN_CODE_LENGTH) {
    for (const b of bytes(16)) {
      if (b < limit) out += JOIN_CODE_ALPHABET[b % n];
      if (out.length === JOIN_CODE_LENGTH) break;
    }
  }
  return out;
}

/** "k7q-4mp " → "K7Q4MP" (case, spaces and dashes ignored); null when it can't be a valid code. */
export function normalizeJoinCode(input: string): string | null {
  const c = String(input ?? "").toUpperCase().replace(/[\s-]/g, "");
  return c.length === JOIN_CODE_LENGTH && [...c].every((ch) => JOIN_CODE_ALPHABET.includes(ch)) ? c : null;
}

/** "K7Q4MP" → "K7Q-4MP" for display. */
export function formatJoinCode(code: string): string {
  return code.length === JOIN_CODE_LENGTH ? `${code.slice(0, 3)}-${code.slice(3)}` : code;
}
