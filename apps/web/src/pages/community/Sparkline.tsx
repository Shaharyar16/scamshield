import { sparklinePoints, type CommunityRow } from "@scamshield/core";
import { useT } from "../../i18n";

/** 96×30 line of reports per day (oldest left, today right). Red for up/new, green for down, grey for same. */
/**
 * Visual QA (07-community): with only a few reports a day, raw counts zigzag between 0 and the max. A 3-day
 * moving average gives the design's calm trend line; the label still reads the real daily counts.
 */
export function smoothDaily(daily: readonly number[]): number[] {
  return daily.map((_, i) => {
    const win = daily.slice(Math.max(0, i - 1), i + 2);
    return win.reduce((a, b) => a + b, 0) / win.length;
  });
}

export function Sparkline({ daily, trend }: { daily: readonly number[]; trend: CommunityRow["trend"] }) {
  const t = useT();
  return (
    <svg className={`spark ${trend}`} viewBox="0 0 96 30" role="img" aria-label={t("cm.spark", { list: daily.join(", ") })}>
      <polyline fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" points={sparklinePoints(smoothDaily(daily))} />
    </svg>
  );
}
