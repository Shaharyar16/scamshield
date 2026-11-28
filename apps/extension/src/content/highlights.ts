// Red-flag underlines inside the message text via the CSS Custom Highlight API: no changes to WhatsApp's DOM.
// One shared "ss-flag" highlight holds the ranges of every flagged message on the page.

const byMessage = new Map<Element, Range[]>();

/** Ranges for each quote (case-insensitive, first occurrence) inside `el`'s text. */
export function quoteRanges(el: Element, quotes: string[]): Range[] {
  const doc = el.ownerDocument;
  const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
  const full = nodes.map((n) => n.data).join("");
  const lower = full.toLowerCase();
  const at = (offset: number): [Text, number] | null => {
    let pos = 0;
    for (const n of nodes) {
      if (offset <= pos + n.data.length) return [n, offset - pos];
      pos += n.data.length;
    }
    return null;
  };
  const ranges: Range[] = [];
  for (const q of quotes) {
    const i = lower.indexOf(q.toLowerCase());
    if (i < 0 || !q) continue;
    const s = at(i);
    const e = at(i + q.length);
    if (!s || !e) continue;
    const r = doc.createRange();
    r.setStart(s[0], s[1]);
    r.setEnd(e[0], e[1]);
    ranges.push(r);
  }
  return ranges;
}

type HighlightCtor = new (...ranges: Range[]) => unknown;
function apply() {
  const css = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS;
  const Ctor = (globalThis as { Highlight?: HighlightCtor }).Highlight;
  if (!css?.highlights || !Ctor) return; // unsupported: the card's numbered list still carries the flags
  const all = [...byMessage.entries()].filter(([el]) => el.isConnected).flatMap(([, r]) => r);
  if (all.length) css.highlights.set("ss-flag", new Ctor(...all));
  else css.highlights.delete("ss-flag");
}

export function underline(textEl: Element, quotes: string[]): void {
  byMessage.set(textEl, quoteRanges(textEl, quotes));
  for (const el of byMessage.keys()) if (!el.isConnected) byMessage.delete(el);
  apply();
}

export function clearUnderline(textEl: Element): void {
  byMessage.delete(textEl);
  apply();
}
