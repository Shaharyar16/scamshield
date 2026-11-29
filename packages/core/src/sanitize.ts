// Remove contact details a model made up. We can't verify helplines, short codes, websites or emails,
// so model text may only contain ones that were already in the user's own message (e.g. "don't call
// 0321 0000917 back"). Money amounts ("Rs 500", "Rs 25,000"), percentages and years stay.

import { asciiDigits } from "./redact.ts";

const URL_RE = /\b(?:https?:\/\/|www\.)[^\s)>\]]+|\b(?:[a-z0-9-]+\.)+(?:com|pk|org|net|gov|info|io|co|top|xyz|site|click|online|live|shop)(?:\/[^\s)>\]]*)?\b/gi;
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
/** Digit runs (spaces/dashes inside) of 4+ digits, USSD codes like *786#, and "+92…" numbers. */
const NUMBER_RE = /(?:\*\d[\d*]*#?)|\+?\d(?:[\s-]?\d){3,}/g;
/** Words that only introduce a contact detail; removed together with it ("by dialing 8866"). */
const LEAD_IN = /(?:\s*\b(?:by\s+)?(?:dialing|dial|calling|call|phoning|texting|text|sms|messaging|emailing|email|visiting|visit|going\s+to|at|on|via|to|the|their|its|official|number|helpline|hotline|website|site|link)\b)+\s*$/i;

const norm = (s: string) => asciiDigits(s).replace(/[\s-]/g, "").toLowerCase();

function isMoneyOrYear(text: string, start: number, match: string): boolean {
  const before = text.slice(Math.max(0, start - 8), start);
  const after = text.slice(start + match.length, start + match.length + 2);
  if (/(?:rs\.?|pkr|\$|usd|rupees?)\s*$/i.test(before)) return true;
  if (/^\s?(?:%|rupees?|pkr)/i.test(after)) return true;
  if (/^(?:19|20)\d{2}$/.test(match)) return true; // a year
  return false;
}

/**
 * Strip phone numbers, short codes, URLs and emails that are NOT in the original message.
 * Returns the cleaned text (may be "" if nothing useful is left).
 */
export function stripUnverifiedContacts(text: string, originalMessage: string): string {
  const orig = norm(originalMessage);
  const inOriginal = (m: string) => norm(m).length > 0 && orig.includes(norm(m));
  // Numbers must match a WHOLE number from the message: a short code like "0009" must not survive just because
  // the message contains "0321 0000917".
  const origNumbers = new Set([...asciiDigits(originalMessage).matchAll(NUMBER_RE)].map((m) => norm(m[0])));
  const numberInOriginal = (m: string) => origNumbers.has(norm(m));
  let out = text;
  const cut = (re: RegExp, keep: (m: string, i: number, s: string) => boolean) => {
    let result = "";
    let last = 0;
    for (const m of out.matchAll(re)) {
      const i = m.index ?? 0;
      if (keep(m[0], i, out)) continue;
      result += out.slice(last, i).replace(LEAD_IN, "");
      last = i + m[0].length;
    }
    out = result + out.slice(last);
  };
  cut(EMAIL_RE, (m) => inOriginal(m));
  cut(URL_RE, (m) => inOriginal(m));
  cut(NUMBER_RE, (m, i, s) => numberInOriginal(m) || isMoneyOrYear(s, i, m.trim()));
  return out
    .replace(/\(\s*\)/g, "")
    .replace(/\s+([.,;:!?])/g, "$1")
    .replace(/([,;:])\s*([.!?])/g, "$2")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s,;:.-]+/, "")
    .trim();
}

/** Clean a list (steps, reportTo): sanitize each item and drop ones left too short to mean anything. */
export function stripUnverifiedList(items: readonly string[], originalMessage: string): string[] {
  return items.map((s) => stripUnverifiedContacts(s, originalMessage)).filter((s) => s.replace(/[^\p{L}]/gu, "").length >= 8);
}

/** Generic places to report, used when every model suggestion had to be removed. */
export const GENERIC_REPORT_TO: readonly string[] = [
  "Report the number to PTA",
  "Tell your bank or wallet using the number on your card",
];
