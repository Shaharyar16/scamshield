/** Public source repository (Apache-2.0). */
export const REPO_URL = (import.meta.env.VITE_REPO_URL as string | undefined) || "https://github.com/Shaharyar16/scamshield";

/** Where "Install the extension" goes: the install section on the landing page. */
export const INSTALL_PATH = "/#install";

import type { StringKey } from "../i18n/strings";

export interface NavItem {
  to: string;
  /** Label key in src/i18n/strings.ts. */
  label: StringKey;
  /** Match only the exact path (for "/"). */
  end?: boolean;
}

/** Main nav, as in docs/design/02-scan.html. A 5th item doesn't fit next to the model chip at 1280px, so
 * "Spot the scam" lives in MORE_NAV (footer + mobile menu). */
export const MAIN_NAV: NavItem[] = [
  { to: "/check", label: "nav.check" },
  { to: "/history", label: "nav.history" },
  { to: "/community", label: "nav.community" },
  { to: "/privacy", label: "nav.privacy" },
];

/** Landing nav, as in docs/design/01-landing.html. "How it works" is an anchor on the landing page. */
export const LANDING_NAV: NavItem[] = [
  { to: "/#how", label: "nav.how", end: true },
  { to: "/community", label: "nav.community" },
  { to: "/privacy", label: "nav.privacy" },
];

/** Optional download link for the packed extension (a GitHub release asset). */
export const EXTENSION_ZIP_URL = (import.meta.env.VITE_EXTENSION_ZIP_URL as string | undefined) || undefined;

/** Stable download link for the Android app (APK asset of the latest GitHub release). */
export const ANDROID_APK_URL =
  (import.meta.env.VITE_ANDROID_APK_URL as string | undefined) ||
  "https://github.com/Shaharyar16/scamshield/releases/latest/download/scamshield-android.apk";

/** The light Android build (no SMS / notification access), which installs straight from a phone browser. */
export const ANDROID_LITE_APK_URL =
  (import.meta.env.VITE_ANDROID_LITE_APK_URL as string | undefined) ||
  "https://github.com/Shaharyar16/scamshield/releases/latest/download/scamshield-android-lite.apk";

/** Extra pages, listed in the footer and the mobile menu. */
export const MORE_NAV: NavItem[] = [
  { to: "/under-the-hood", label: "nav.uth" },
  { to: "/practice", label: "nav.practice" },
  { to: "/family", label: "nav.family" },
  { to: "/judges", label: "nav.judges" },
];
