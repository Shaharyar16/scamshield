// Shared copy for extension UI (same labels as docs/modules/design-system.md "Verdict language").

import type { ScamCategory } from "@scamshield/core";

export const CATEGORY_LABEL: Record<ScamCategory, string> = {
  fake_prize: "Fake prize message",
  account_blocked: "Fake “account blocked” message",
  family_emergency: "Family emergency scam",
  courier_fee: "Fake courier fee",
  fake_job: "Fake job offer",
  fake_payment: "Fake payment proof",
  investment: "Fake investment",
  phishing_link: "Dangerous link",
  other: "Some warning signs",
  none: "No warning signs",
};

export const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);

/** 1204 -> "1,204". */
export const formatCount = (n: number): string => new Intl.NumberFormat("en-US").format(n);
