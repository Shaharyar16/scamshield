import { Fragment, useMemo } from "react";
import { placeholderLabel } from "../lib/verdictLabels";

const TOKEN = /\[([A-Z]+_\d+)\]|\[link: ([^\]]+)\]/g;

/**
 * Masked text exactly as it was (or would be) sent, with placeholders as readable chips:
 * "[PERSON_1]" -> chip "Person 1". Redacted links "[link: domain/…]" show as plain "domain/…".
 * Text nodes only; nothing is interpreted as HTML.
 */
export function MaskedText({ text }: { text: string }) {
  const parts = useMemo(() => {
    const out: Array<{ t: "text" | "chip"; v: string }> = [];
    let last = 0;
    for (const m of text.matchAll(TOKEN)) {
      if (m.index > last) out.push({ t: "text", v: text.slice(last, m.index) });
      if (m[1]) out.push({ t: "chip", v: placeholderLabel(`[${m[1]}]`) });
      else out.push({ t: "text", v: m[2] });
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push({ t: "text", v: text.slice(last) });
    return out;
  }, [text]);
  return (
    <span className="masked-text">
      {parts.map((p, i) =>
        p.t === "chip" ? (
          <span key={i} className="mask" aria-label={`placeholder ${p.v}`}>
            {p.v}
          </span>
        ) : (
          <Fragment key={i}>{p.v}</Fragment>
        ),
      )}
    </span>
  );
}

/** The original message with every value that gets masked highlighted (`.pii`). Values come from the redaction map. */
export function PiiText({ text, values }: { text: string; values: readonly string[] }) {
  const parts = useMemo(() => {
    const ranges: Array<[number, number]> = [];
    const lower = text.toLowerCase();
    // Longest first, so "0321 0000917" wins over a shorter overlapping value.
    for (const v of [...new Set(values)].filter(Boolean).sort((a, b) => b.length - a.length)) {
      const lv = v.toLowerCase();
      let from = 0;
      for (;;) {
        const at = lower.indexOf(lv, from);
        if (at < 0) break;
        const end = at + v.length;
        if (!ranges.some(([s, e]) => at < e && s < end)) ranges.push([at, end]);
        from = at + 1;
      }
    }
    ranges.sort((a, b) => a[0] - b[0]);
    const out: Array<{ pii: boolean; v: string }> = [];
    let pos = 0;
    for (const [s, e] of ranges) {
      if (s > pos) out.push({ pii: false, v: text.slice(pos, s) });
      out.push({ pii: true, v: text.slice(s, e) });
      pos = e;
    }
    if (pos < text.length) out.push({ pii: false, v: text.slice(pos) });
    return out;
  }, [text, values]);
  return (
    <span className="pii-text">
      {parts.map((p, i) =>
        p.pii ? (
          <span key={i} className="pii">
            {p.v}
          </span>
        ) : (
          <Fragment key={i}>{p.v}</Fragment>
        ),
      )}
    </span>
  );
}
