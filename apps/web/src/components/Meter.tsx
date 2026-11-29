import type { Tone } from "../lib/verdictLabels";
import { useI18n } from "../i18n";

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
export function Meter({ value, tone = "red", caption: captionProp, valueLabel }: MeterProps) {
  const { t, L } = useI18n();
  const caption = captionProp ?? t("meter.caption");
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const pct = Math.round(v * 100);
  const text = valueLabel ?? L.confidenceLabel(v);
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
        aria-valuetext={t("meter.valueText", { text, pct })}
      >
        <i style={{ width: `${pct}%` }} />
      </span>
      <span>{text}</span>
    </div>
  );
}
