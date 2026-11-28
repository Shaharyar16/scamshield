// /community: "Scams going around this week" (docs/features/community-board.md, design 07-community.html).
import { useState } from "react";
import { useSearchParams } from "react-router";
import { getConfig } from "../lib/config";
import type { CommunityFilter } from "../lib/community";
import { CommunityBoard, type CommunityBoardProps } from "./community/CommunityBoard";
import { useCommunityReports } from "./community/useCommunityReports";

/** Remote Config `community_enabled` (not in AppConfig yet; read defensively so the gate works once it's added). */
function communityEnabled(): boolean {
  return (getConfig() as { communityEnabled?: boolean }).communityEnabled !== false;
}

/** Dev only: `?preview=loading|error|offline|empty|off` forces a state for screenshots and QA. */
function devPreview(params: URLSearchParams): CommunityBoardProps["status"] | "empty" | null {
  if (!import.meta.env.DEV) return null;
  const p = params.get("preview");
  if (p === "loading" || p === "error" || p === "off" || p === "empty") return p;
  if (p === "offline") return "offline-empty";
  return null;
}

export default function CommunityPage() {
  const [params] = useSearchParams();
  const feed = useCommunityReports();
  const [filter, setFilter] = useState<CommunityFilter>("all");
  const preview = devPreview(params);

  const status: CommunityBoardProps["status"] = !communityEnabled()
    ? "off"
    : preview === "empty"
      ? "ready"
      : (preview ?? feed.status);

  return (
    <CommunityBoard
      status={status}
      mode={feed.mode}
      reports={preview === "empty" ? [] : feed.reports}
      offline={params.get("preview") === "offline-banner" && import.meta.env.DEV ? true : feed.offline}
      now={feed.now}
      filter={filter}
      onFilter={setFilter}
      onRetry={feed.retry}
    />
  );
}
