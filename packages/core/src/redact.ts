// Masking of personal data before anything can reach the cloud, and unmasking on the client.
// Placeholders are human-readable so the cloud model can still reason about the message:
//   [PERSON_1], [PHONE_1], [CNIC_1], [ACCOUNT_1], [CARD_1], [EMAIL_1], [IBAN_1]
// Links are NOT fully masked: the domain is evidence. Paths and query strings are dropped.

export type PiiKind = "PERSON" | "PHONE" | "CNIC" | "ACCOUNT" | "CARD" | "EMAIL" | "IBAN";

export interface Redaction {
  masked: string;
  /** placeholder -> original */
  map: Record<string, string>;
  counts: Partial<Record<PiiKind, number>>;
}

interface Pattern { kind: PiiKind; re: RegExp; check?: (s: string) => boolean }

function luhn(num: string): boolean {
  const d = num.replace(/\D/g, "");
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

// Order matters: most specific first.
const PATTERNS: Pattern[] = [
  { kind: "EMAIL", re: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi },
  { kind: "IBAN", re: /\bPK\d{2}\s?[A-Z]{4}(?:\s?\d){16}\b/gi },
  { kind: "CNIC", re: /\b\d{5}-\d{7}-\d\b|\b\d{13}\b/g },
  { kind: "CARD", re: /\b(?:\d[ -]?){13,19}\b/g, check: luhn },
  // Pakistani mobiles: +92 3xx xxxxxxx, 0092..., 03xx-xxxxxxx, with optional spaces/dashes
  { kind: "PHONE", re: /(?:\+92|0092|\b0)[\s-]?3\d{2}[\s-]?\d{3}[\s-]?\d{4}\b/g },
  // Generic international phone
  { kind: "PHONE", re: /\+\d{1,3}[\s-]?\d{2,4}[\s-]?\d{3,4}[\s-]?\d{3,4}\b/g },
  // Account numbers: grouped digits (0110 2233 4455) or long digit runs
  { kind: "ACCOUNT", re: /\b\d{4}[\s-]\d{4}[\s-]\d{4}(?:[\s-]\d{1,4})?\b|\b\d{10,20}\b/g },
];

const LINK_RE = /\b((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,})(\/[^\s]*)?/gi;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Mask personal data.
 * @param names person names found on-device by Gemini Nano (stage 1 returns them), plus any the user typed.
 */
export function redact(text: string, names: string[] = []): Redaction {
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

  // Protect links first so digits inside domains aren't treated as numbers; keep only the domain.
  const links: string[] = [];
  let out = text.replace(LINK_RE, (m, host: string, path?: string) => {
    if (/^\d+(\.\d+)*$/.test(host) || /^rs\.?$/i.test(host)) return m;
    const shown = path ? `${host.replace(/^https?:\/\//i, "")}/…` : host.replace(/^https?:\/\//i, "");
    links.push(shown);
    return `\u0000LINK${links.length - 1}\u0000`;
  });

  for (const p of PATTERNS) {
    out = out.replace(p.re, (m) => {
      if (p.check && !p.check(m)) return m;
      return place(p.kind, m.trim());
    });
  }

  const cleanNames = [...new Set(names.map((n) => n.trim()).filter((n) => n.length >= 2))]
    .sort((a, b) => b.length - a.length);
  for (const n of cleanNames) {
    const re = new RegExp(`(?<![\\p{L}\\[])${escapeRe(n)}(?![\\p{L}\\]])`, "giu");
    out = out.replace(re, (m) => place("PERSON", m));
  }

  out = out.replace(/\u0000LINK(\d+)\u0000/g, (_m, i: string) => `[link: ${links[Number(i)]}]`);
  return { masked: out, map, counts };
}

/** Swap placeholders back to the real values. Runs on the client only. */
export function unmask(text: string, map: Record<string, string>): string {
  return text.replace(/\[(PERSON|PHONE|CNIC|ACCOUNT|CARD|EMAIL|IBAN)_\d+\]/g, (ph) => map[ph] ?? ph);
}

/** True if any original PII value still appears in the text. Used by tests and a runtime guard. */
export function containsPii(text: string, map: Record<string, string>): boolean {
  const norm = (s: string) => s.replace(/[\s-]/g, "").toLowerCase();
  const t = norm(text);
  return Object.values(map).some((v) => norm(v).length >= 4 && t.includes(norm(v)));
}
