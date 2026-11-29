import { Fragment, useMemo } from "react";
import { useI18n } from "../i18n";

/**
 * Masked text exactly as it was (or would be) sent, with placeholders as readable chips:
 * "[PERSON_1]" -> chip "Person 1", "[link: x.top/…]" -> chip "Link: x.top" (labels from core splitMasked).
 * Screen readers hear the chip plus what it hides ("Person 1, hidden name"). Text nodes only; nothing is
 * interpreted as HTML.
 */
export function MaskedText({ text }: { text: string }) {
  const { L } = useI18n();
  const parts = useMemo(() => L.splitMasked(text), [text, L]);
  return (
    // The masked copy is the text exactly as sent (usually English or Roman Urdu): keep its own direction.
    <span className="masked-text" dir="auto">
      {parts.map((p, i) =>
        p.placeholder ? (
          <span key={i} className="mask" data-kind={p.placeholder.kind.toLowerCase()}>
            {p.placeholder.label}
            <span className="vh">, {p.placeholder.aria}</span>
          </span>
        ) : (
          <Fragment key={i}>{p.text}</Fragment>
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
