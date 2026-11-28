import type { Source } from "@scamshield/core";
import { formatLatency } from "../lib/verdictLabels";
import { CloudIcon, LaptopIcon, QuickIcon } from "./Icons";

export const SOURCE_LABEL: Record<Source, string> = {
  "on-device": "Checked on this laptop",
  cloud: "Cloud, masked",
  rules: "Quick check, no AI",
};

const SOURCE_CLASS: Record<Source, string> = { "on-device": "local", cloud: "cloud", rules: "neutral" };
const SOURCE_ICON = { "on-device": LaptopIcon, cloud: CloudIcon, rules: QuickIcon } as const;

export interface SourceTagProps {
  source: Source;
  /** Adds " · 0.4 s". */
  latencyMs?: number;
  /** Override the label, e.g. "On this laptop" in the landing pipeline. */
  label?: string;
  className?: string;
}

/** Shows where a check ran. Every verdict carries one. */
export function SourceTag({ source, latencyMs, label, className }: SourceTagProps) {
  const Icon = SOURCE_ICON[source];
  const latency = latencyMs !== undefined ? formatLatency(latencyMs) : "";
  return (
    <span className={`tag ${SOURCE_CLASS[source]}${className ? ` ${className}` : ""}`}>
      <Icon />
      {label ?? SOURCE_LABEL[source]}
      {latency && <span className="tag-lat">&middot; {latency}</span>}
    </span>
  );
}
