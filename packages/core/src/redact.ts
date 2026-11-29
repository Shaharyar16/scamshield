// Masking of personal data before anything can reach the cloud, and unmasking on the client.
// Placeholders are human-readable so the cloud model can still reason about the message:
//   [PERSON_1], [PHONE_1], [CNIC_1], [ACCOUNT_1], [CARD_1], [EMAIL_1], [IBAN_1]
// Links are NOT fully masked: the domain is evidence. Paths and query strings are dropped.

import { detectNames, mergeNames } from "./names.ts";

/** HIDDEN = a word the user chose to hide ("Anything else to hide?"); neutral, not claimed to be a name. */
export type PiiKind = "PERSON" | "PHONE" | "CNIC" | "ACCOUNT" | "CARD" | "EMAIL" | "IBAN" | "HIDDEN";

export interface Redaction {
  masked: string;
  /** placeholder -> original */
  map: Record<string, string>;
  counts: Partial<Record<PiiKind, number>>;
}

interface Pattern { kind: PiiKind; re: RegExp; check?: (s: string) => boolean }

// Digits: ASCII plus Urdu/Persian (۰-۹) and Arabic-Indic (٠-٩), which Urdu messages sometimes use.
const D = "[0-9\u06F0-\u06F9\u0660-\u0669]";
/** Not preceded / followed by a digit or a Latin word character (a \b that understands Urdu digits). */
const NB = "(?<![0-9\u06F0-\u06F9\u0660-\u0669A-Za-z_])";
const NA = "(?![0-9\u06F0-\u06F9\u0660-\u0669A-Za-z_])";
const SEP = "[\\s-]";

/** Convert Urdu / Arabic-Indic digits to ASCII (same length). */
export function asciiDigits(s: string): string {
  return s.replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660));
}

function luhn(num: string): boolean {
  const d = asciiDigits(num).replace(/\D/g, "");
  if (d.length < 13 || d.length > 19) return false;
  let sum = 0;
  let alt = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let n = d.charCodeAt(i) - 48;
    if (alt) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

const re = (src: string, flags = "g") => new RegExp(src, flags);

// Order matters: most specific first.
const PATTERNS: Pattern[] = [
  { kind: "IBAN", re: re(`\\bPK${D}{2}\\s?[A-Z]{4}(?:\\s?${D}){16}${NA}`, "gi") },
  // CNIC: 00000-0000000-0 (dashes or spaces) or 13 digits in a row
  { kind: "CNIC", re: re(`${NB}${D}{5}${SEP}?${D}{7}${SEP}?${D}${NA}`) },
  { kind: "CARD", re: re(`${NB}(?:${D}[ -]?){12,18}${D}${NA}`), check: luhn },
  // Pakistani mobiles: +92 3xx xxxxxxx, 0092..., 03xx-xxxxxxx, with optional spaces/dashes
  { kind: "PHONE", re: re(`(?:\\+92|0092|${NB}[0\u06F0\u0660])${SEP}?[3\u06F3\u0663]${D}{2}${SEP}?${D}{3}${SEP}?${D}{4}${NA}`) },
  // Generic international phone
  { kind: "PHONE", re: re(`\\+${D}{1,3}${SEP}?${D}{2,4}${SEP}?${D}{3,4}${SEP}?${D}{3,4}${NA}`) },
  // Account numbers: grouped digits (0110 2233 4455, 0000 1234 5678 9012) or long digit runs.
  // Before landlines, so a 4-4-4-4 account isn't half-eaten as a phone.
  { kind: "ACCOUNT", re: re(`${NB}${D}{4}${SEP}${D}{4}${SEP}${D}{4}(?:${SEP}${D}{1,4})?${NA}|${NB}${D}{10,20}${NA}`) },
  // Landlines with area code (0 then 2-9): 042 3500 0012, 021-30000123. Not followed by another digit group.
  { kind: "PHONE", re: re(`${NB}[0\u06F0\u0660][2-9\u06F2-\u06F9\u0662-\u0669]${D}{1,2}${SEP}?${D}{3,4}${SEP}?${D}{4}${NA}(?!${SEP}${D})`) },
  // Catch-all, mirrors the Firestore "looks masked" rule: any remaining run of 7+ digits in any script,
  // with spaces, dots or dashes between them ("29-11-2026", "770.0012.3", "ID0000123"), is masked.
  // When in doubt we mask: a false positive costs a placeholder, a miss leaks a number.
  // Commas and slashes break runs, so "Rs 25,000" and "29/11/2026" stay.
  { kind: "ACCOUNT", re: /(?<!\p{Nd})\p{Nd}(?:[\s.\-]*\p{Nd}){6,}(?!\p{Nd})/gu },
];

/** A link domain carrying 7+ digits (ignoring . and -) would fail the upload rule: hide its digits. */
function safeDomain(host: string): string {
  return /\p{Nd}{7,}/u.test(host.replace(/[.\-]/g, "")) ? host.replace(/\p{Nd}/gu, "x") : host;
}

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const LINK_RE =/\b((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,})(\/[^\s]*)?/gi;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Mask personal data.
 * @param names person names found on-device by Gemini Nano (stage 1 returns them), plus any the user typed.
 */
export function redact(text: string, names: string[] = [], hidden: readonly string[] = []): Redaction {
  const map: Record<string, string> = {};
  const reverse = new Map<string, string>();
  const counts: Partial<Record<PiiKind, number>> = {};

  const place = (kind: PiiKind, original: string): string => {
    const key = `${kind}:${original.replace(/[\s-]/g, "").toLowerCase()}`;
    const existing = reverse.get(key);
    if (existing) return existing;
    counts[kind] = (counts[kind] ?? 0) + 1;
    const ph = `[${kind}_${counts[kind]}]`;
    map[ph] = original;
    reverse.set(key, ph);
    return ph;
  };

  // Emails first (the link pattern would otherwise swallow "name.surname" of "name.surname@example.com").
  let out = text.replace(EMAIL_RE, (m) => place("EMAIL", m.trim()));

  // Protect links so digits inside domains aren't treated as numbers; keep only the domain.
  const links: string[] = [];
  out = out.replace(LINK_RE, (m, host: string, path?: string) => {
    if (/^\d+(\.\d+)*$/.test(host) || /^rs\.?$/i.test(host)) return m;
    const domain = safeDomain(host.replace(/^https?:\/\//i, ""));
    const shown = path ? `${domain}/…` : domain;
    links.push(shown);
    return `\u0000LINK${links.length - 1}\u0000`;
  });

  for (const p of PATTERNS) {
    out = out.replace(p.re, (m) => {
      if (p.check && !p.check(m)) return m;
      return place(p.kind, m.trim());
    });
  }

  // Words the user chose to hide become [HIDDEN_n] (before names, so a hidden word that is also a name stays hidden).
  const cleanHidden = [...new Set(hidden.filter((h): h is string => typeof h === "string").map((h) => h.trim()).filter((h) => h.length >= 2))]
    .sort((a, b) => b.length - a.length);
  for (const h of cleanHidden) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}\\[])${escapeRe(h)}(?![\\p{L}\\p{N}\\]])`, "giu");
    out = out.replace(re, (m) => place("HIDDEN", m));
  }

  const cleanNames = [...new Set(names.map((n) => n.trim()).filter((n) => n.length >= 2))]
    .sort((a, b) => b.length - a.length);
  for (const n of cleanNames) {
    const re = new RegExp(`(?<![\\p{L}\\[])${escapeRe(n)}(?![\\p{L}\\]])`, "giu");
    out = out.replace(re, (m) => place("PERSON", m));
  }

  // A hidden word or name inside a link's domain ("leopards-pk.live") is masked there too, so the masked copy never
  // shows it (otherwise the containsPii guard would refuse the whole cloud check).
  for (let i = 0; i < links.length; i++) {
    let l = links[i]!;
    for (const h of cleanHidden) l = l.replace(new RegExp(`(?<![\\p{L}\\p{N}\\[])${escapeRe(h)}(?![\\p{L}\\p{N}\\]])`, "giu"), (m) => place("HIDDEN", m));
    for (const n of cleanNames) l = l.replace(new RegExp(`(?<![\\p{L}\\[])${escapeRe(n)}(?![\\p{L}\\]])`, "giu"), (m) => place("PERSON", m));
    links[i] = l;
  }

  out = out.replace(/\u0000LINK(\d+)\u0000/g, (_m, i: string) => `[link: ${links[Number(i)]}]`);
  return { masked: out, map, counts };
}

/** Swap placeholders back to the real values. Runs on the client only. */
export function unmask(text: string, map: Record<string, string>): string {
  return text.replace(/\[(PERSON|PHONE|CNIC|ACCOUNT|CARD|EMAIL|IBAN|HIDDEN)_\d+\]/g, (ph) => map[ph] ?? ph);
}

/**
 * Mask personal data, adding names found by the on-device-free detector to any names the caller knows.
 * Use this for anything that may leave the device (hybrid/cloud prompts, shared reports).
 */
export function maskText(text: string, knownNames: readonly string[] = [], hiddenWords: readonly string[] = []): Redaction {
  // Caller names (model names, words the user chose to hide) are always masked, even common words like "YES";
  // only the detector's own guesses go through the stopword filter.
  const known = knownNames.filter((n): n is string => typeof n === "string").map((n) => n.trim()).filter((n) => n.length >= 2 && !/^\[[A-Z]+_\d+\]$/.test(n));
  return redact(text, [...new Set([...known, ...mergeNames(detectNames(text))])], hiddenWords);
}

/**
 * Cut masked text to at most `max` characters (including the trailing "…"), at a word boundary and never
 * inside a placeholder like "[PHONE_1]" or "[link: x.top/…]". Used for reports (500), alert snippets (120),
 * history previews (200) and the hood (80).
 */
export function truncateMasked(text: string, max: number): { text: string; truncated: boolean } {
  const t = text.trim();
  if (t.length <= max) return { text: t, truncated: false };
  const limit = Math.max(1, max - 1);
  let cut = limit;
  // Don't end inside [...]: move back to before the last unclosed "[".
  const open = t.lastIndexOf("[", cut);
  if (open >= 0 && t.indexOf("]", open) >= cut) cut = open;
  // Prefer a word boundary.
  const space = t.lastIndexOf(" ", cut);
  if (space > limit * 0.5) cut = space;
  return { text: `${t.slice(0, cut).trimEnd().replace(/[,;:]$/, "")}…`, truncated: true };
}

/**
 * Mirrors the deployed Firestore rule `looksMasked(t, maxLen)` exactly (firestore.rules):
 * 1..maxLen characters; after stripping whitespace/dots/dashes no run of 7+ digits (any script);
 * nothing email-shaped. Call it before writing a report (maxLen 500) or a family alert snippet (120).
 * If this returns false, Firestore will reject the write: don't send it.
 */
export function looksMaskedForUpload(text: string, maxLen = 500): boolean {
  if (typeof text !== "string") return false;
  // UTF-16 length >= the rule's character count, so this is never looser than the rule.
  const size = text.length;
  if (size < 1 || size > maxLen) return false;
  // RE2's \s is [\t\n\f\r ]; strip that set (plus . and -) like the rule, then look for 7+ digits.
  if (/\p{Nd}{7,}/u.test(text.replace(/[\t\n\f\r .\-]/g, ""))) return false;
  if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/.test(text.replace(/[\r\n]/g, " "))) return false;
  return true;
}

/** True if any original PII value still appears in the text. Used by tests and a runtime guard. */
export function containsPii(text: string, map: Record<string, string>): boolean {
  const norm = (s: string) => asciiDigits(s).replace(/[\s-]/g, "").toLowerCase();
  const t = norm(text);
  return Object.entries(map).some(([ph, v]) => {
    // Names can be short ("Ali"): check them as whole words instead of by length.
    if (ph.startsWith("[PERSON_") || ph.startsWith("[HIDDEN_")) return new RegExp(`(?<![\\p{L}\\[])${escapeRe(v)}(?![\\p{L}\\]])`, "iu").test(text);
    return norm(v).length >= 4 && t.includes(norm(v));
  });
}
