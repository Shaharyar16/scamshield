/** Public source repository (Apache-2.0). */
export const REPO_URL = "https://github.com/Shaharyar16/scamshield";

/** Where "Install the extension" goes: the install section on the landing page. */
export const INSTALL_PATH = "/#install";

export interface NavItem {
  to: string;
  label: string;
  /** Match only the exact path (for "/"). */
  end?: boolean;
}

/** Main nav, as in docs/design/02-scan.html. */
export const MAIN_NAV: NavItem[] = [
  { to: "/check", label: "Check a message" },
  { to: "/history", label: "History" },
  { to: "/community", label: "Scams this week" },
  { to: "/privacy", label: "Privacy" },
];

/** Extra pages, listed in the footer and the mobile menu. */
export const MORE_NAV: NavItem[] = [
  { to: "/under-the-hood", label: "Under the hood" },
  { to: "/practice", label: "Spot the scam" },
  { to: "/family", label: "Family circle" },
];
