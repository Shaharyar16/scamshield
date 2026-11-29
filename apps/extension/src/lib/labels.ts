// Shared copy for extension UI (same labels as docs/modules/design-system.md "Verdict language").

import { CORE_STRINGS, labelsFor, type ScamCategory, type UiLang } from "@scamshield/core";
import { t } from "../i18n/strings.ts";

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

/** Category name in the UI language: the extension's own English wording, or core's Urdu (labelsFor). */
export function categoryLabelFor(lang: UiLang, c: ScamCategory): string {
  return lang === "ur" ? labelsFor("ur").categoryLabel(c) : CATEGORY_LABEL[c];
}

/** verdictTitle in the UI language. */
export function verdictTitleFor(lang: UiLang, r: { verdict: string; category: ScamCategory }): string {
  if (lang !== "ur") return verdictTitle(r);
  const cat = r.category === "none" ? "other" : r.category;
  return r.verdict === "suspicious" && SUSPICIOUS_LABEL[cat] ? t("ur", "card.title.suspiciousLink") : categoryLabelFor("ur", cat);
}

/** English warning-sign label -> its id (core reconcileFlags puts the rule's English label on each red flag). */
const SIGNAL_ID = new Map(Object.entries(CORE_STRINGS.en.SIGNAL_LABEL).map(([id, text]) => [text, id]));
/** "Contains “{word}”, a word seen in recent scams." split around the slot. */
const [KW_PRE, KW_POST] = CORE_STRINGS.en.SIGNAL_TEMPLATE.keyword.split("{word}") as [string, string];
const keywordOf = (reason: string): string | null =>
  reason.length > KW_PRE.length + KW_POST.length && reason.startsWith(KW_PRE) && reason.endsWith(KW_POST)
    ? reason.slice(KW_PRE.length, reason.length - KW_POST.length)
    : null;

/**
 * A red flag's reason in the UI language. Rule labels (core signalLabel) are swapped for labelsFor(lang); a reason
 * in the model's own words is shown as returned.
 */
export function flagReasonFor(lang: UiLang, reason: string): string {
  if (lang === "en") return reason;
  const L = labelsFor(lang);
  const id = SIGNAL_ID.get(reason);
  if (id) return L.signalLabel(id);
  const kw = keywordOf(reason);
  if (kw !== null) return L.signalLabel(`keyword:${kw}`);
  if (reason === CORE_STRINGS.en.SIGNAL_TEMPLATE.fallback) return L.signalLabel("");
  return reason;
}

export const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);

/** 1204 -> "1,204". */
export const formatCount = (n: number): string => new Intl.NumberFormat("en-US").format(n);
