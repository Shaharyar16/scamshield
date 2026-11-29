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

/**
 * Titles for a "Check first" (suspicious) verdict where the scam title would overstate it (QA4-P1-03): a link we
 * are not sure about is not a "Dangerous link".
 */
export const SUSPICIOUS_LABEL: Partial<Record<ScamCategory, string>> = {
  phishing_link: "Check this link first",
};

/** Card title for a verdict: the category label, softened for "Check first" where needed. */
export function verdictTitle(r: { verdict: string; category: ScamCategory }): string {
  const cat = r.category === "none" ? "other" : r.category;
  return (r.verdict === "suspicious" ? SUSPICIOUS_LABEL[cat] : undefined) ?? CATEGORY_LABEL[cat];
}

export const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);

/** 1204 -> "1,204". */
export const formatCount = (n: number): string => new Intl.NumberFormat("en-US").format(n);
