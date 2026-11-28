import type { Tone } from "../lib/verdictLabels";
import { confidenceLabel } from "../lib/verdictLabels";

export interface MeterProps {
  /** 0..1 */
  value: number;
  tone?: Tone | "ink";
  /** Text before the bar. */
  caption?: string;
  /** Text after the bar; defaults to the confidence label ("Very sure"). Colour is never the only signal. */
  valueLabel?: string;
}

/** Confidence bar from 02-scan.html (`.sure` + `.meter`). */
export function Meter({ value, tone = "red", caption = "How sure we are", valueLabel }: MeterProps) {
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const pct = Math.round(v * 100);
  const text = valueLabel ?? confidenceLabel(v);
  return (
    <div className="sure">
      <span>{caption}</span>
      <span
        className={`meter ${tone}`}
        role="meter"
        aria-label={caption}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-valuetext={`${text}, ${pct} percent`}
      >
        <i style={{ width: `${pct}%` }} />
      </span>
      <span>{text}</span>
    </div>
  );
}
