// Pure helpers behind <MessageWithFlags> and the numbered list in <VerdictSlip>.
// Both use the same numbering, so the superscript in the text always matches the list.
import type { RedFlag } from "@scamshield/core";

export interface NumberedFlag {
  flag: RedFlag;
  /** 1-based number shown in the text and the list. */
  n: number;
  /** Where the underline starts in the message, or -1 if the quote is not in the text. */
  start: number;
  end: number;
}

export type Segment = { kind: "text"; text: string } | { kind: "flag"; text: string; n: number };

/** Case-insensitive search that keeps original indices (toLowerCase can change string length for some scripts). */
function findFrom(hay: string, needle: string, from: number): number {
  const lowerHay = hay.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  if (lowerHay.length === hay.length && lowerNeedle.length === needle.length) return lowerHay.indexOf(lowerNeedle, from);
  // Fallback for strings whose lowercase form has a different length: compare window by window.
  for (let i = from; i + needle.length <= hay.length; i++) {
    if (hay.slice(i, i + needle.length).toLowerCase() === lowerNeedle) return i;
  }
  return -1;
}

/**
 * Finds where each red flag appears and numbers them in order of appearance.
 * - Matching is case-insensitive; surrounding whitespace in a quote is ignored.
 * - Each flag claims its first occurrence that does not overlap a range already claimed
 *   (so repeated or overlapping quotes never produce nested marks).
 * - Flags whose quote is not in the text (or only overlaps others) get numbers after the found ones,
 *   keeping their original order; they appear in the list but are not underlined.
 */
export function numberFlags(message: string, flags: readonly RedFlag[]): NumberedFlag[] {
  const claimed: Array<[number, number]> = [];
  const overlaps = (s: number, e: number) => claimed.some(([cs, ce]) => s < ce && cs < e);

  const located = flags.map((flag, order) => {
    const quote = flag.quote.trim();
    if (!quote) return { flag, order, start: -1, end: -1 };
    let from = 0;
    while (from <= message.length) {
      const at = findFrom(message, quote, from);
      if (at < 0) break;
      const end = at + quote.length;
      if (!overlaps(at, end)) {
        claimed.push([at, end]);
        return { flag, order, start: at, end };
      }
      from = at + 1;
    }
    return { flag, order, start: -1, end: -1 };
  });

  const found = located.filter((l) => l.start >= 0).sort((a, b) => a.start - b.start || a.order - b.order);
  const missing = located.filter((l) => l.start < 0);
  return [...found, ...missing].map((l, i) => ({ flag: l.flag, n: i + 1, start: l.start, end: l.end }));
}

/** Splits the message into plain and flagged runs, in order. Never produces overlapping runs. */
export function segmentMessage(message: string, numbered: readonly NumberedFlag[]): Segment[] {
  const marks = numbered.filter((f) => f.start >= 0).sort((a, b) => a.start - b.start);
  const out: Segment[] = [];
  let pos = 0;
  for (const m of marks) {
    if (m.start < pos) continue; // defensive: numberFlags never overlaps
    if (m.start > pos) out.push({ kind: "text", text: message.slice(pos, m.start) });
    out.push({ kind: "flag", text: message.slice(m.start, m.end), n: m.n });
    pos = m.end;
  }
  if (pos < message.length) out.push({ kind: "text", text: message.slice(pos) });
  return out;
}
