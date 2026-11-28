import { sparklinePoints, type CommunityRow } from "@scamshield/core";
import { sparkLabel } from "../../lib/community";

/** 96×30 line of reports per day (oldest left, today right). Red for up/new, green for down, grey for same. */
export function Sparkline({ daily, trend }: { daily: readonly number[]; trend: CommunityRow["trend"] }) {
  return (
    <svg className={`spark ${trend}`} viewBox="0 0 96 30" role="img" aria-label={sparkLabel(daily)}>
      <polyline fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" points={sparklinePoints(daily)} />
    </svg>
  );
}
