import { useMemo } from "react";
import { useConfig } from "../lib/config";
import { LANDING_NAV, MAIN_NAV, MORE_NAV, type NavItem } from "../lib/links";

/** Nav lists with Remote Config applied: `community_enabled = false` removes "Scams this week". */
export function useNav(): { main: NavItem[]; landing: NavItem[]; more: NavItem[] } {
  const { communityEnabled } = useConfig();
  return useMemo(() => {
    const keep = (n: NavItem) => communityEnabled || n.to !== "/community";
    return { main: MAIN_NAV.filter(keep), landing: LANDING_NAV.filter(keep), more: MORE_NAV.filter(keep) };
  }, [communityEnabled]);
}
