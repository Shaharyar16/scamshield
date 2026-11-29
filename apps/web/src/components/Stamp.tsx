import type { CSSProperties } from "react";
import type { Verdict } from "@scamshield/core";
import { VERDICT_TONE } from "../lib/verdictLabels";
import { useI18n } from "../i18n";

export type StampVariant = "scam" | "check" | "safe";
export type StampSize = "sm" | "md" | "lg";

const VARIANT_VERDICT: Record<StampVariant, Verdict> = { scam: "scam", check: "suspicious", safe: "safe" };
const TONE_CLASS = { red: "", amber: "amber", green: "green" } as const;

export function variantFor(verdict: Verdict): StampVariant {
  return verdict === "scam" ? "scam" : verdict === "suspicious" ? "check" : "safe";
}

export interface StampProps {
  variant: StampVariant;
  /** sm = the design's `.stamp.mini` (no sub-label), md = default, lg = hero size. */
  size?: StampSize;
  /** Small line under the big word, e.g. "Very likely". Not shown at size sm. */
  label?: string;
  /** Plays one "lands" thump on mount. Ignored under prefers-reduced-motion. */
  animate?: boolean;
  /** Override the -7deg rotation, e.g. -9 for the landing hero. */
  rotate?: number;
  className?: string;
}

/** The verdict stamp: rotated, double border, ink-grain mask. The one loud element on any screen. */
export function Stamp({ variant, size = "md", label, animate = false, rotate, className }: StampProps) {
  const verdict = VARIANT_VERDICT[variant];
  const { t, L } = useI18n();
  const word = L.verdictStamp(verdict);
  const tone = TONE_CLASS[VERDICT_TONE[verdict]];
  const showLabel = !!label && size !== "sm";
  const cls = ["stamp", tone, size === "sm" ? "mini" : size === "lg" ? "lg" : "", animate ? "lands" : "", className ?? ""]
    .filter(Boolean)
    .join(" ");
  const style = rotate !== undefined ? ({ "--stamp-rot": `${rotate}deg` } as CSSProperties) : undefined;
  return (
    <span className={cls} style={style} role="img" aria-label={label ? t("stamp.ariaWithLabel", { word, label }) : t("stamp.aria", { word })}>
      <span className="big" aria-hidden="true">
        {word}
      </span>
      {showLabel && (
        <span className="small" aria-hidden="true">
          {label}
        </span>
      )}
    </span>
  );
}
