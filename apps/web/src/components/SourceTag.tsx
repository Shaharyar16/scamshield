import type { Source } from "@scamshield/core";
import { CloudIcon, LaptopIcon, QuickIcon } from "./Icons";
import { useI18n, type StringKey } from "../i18n";

/** Tag labels (keys in i18n/strings.ts). */
export const SOURCE_LABEL: Record<Source, StringKey> = {
  "on-device": "source.onDevice",
  cloud: "source.cloud",
  rules: "source.rules",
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
  const { t, L } = useI18n();
  const latency = latencyMs !== undefined ? L.formatLatency(latencyMs) : "";
  return (
    <span className={`tag ${SOURCE_CLASS[source]}${className ? ` ${className}` : ""}`}>
      <Icon />
      {label ?? t(SOURCE_LABEL[source])}
      {latency && <span className="tag-lat">&middot; {latency}</span>}
    </span>
  );
}
