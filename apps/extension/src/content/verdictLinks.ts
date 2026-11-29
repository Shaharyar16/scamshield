// Shared by the WhatsApp and Gmail controllers when a full verdict replaces the quick (stage-0) one (QA3-P1-01).

import { analyzeLink, type CheckResult } from "@scamshield/core";

/** The link rules rate this link high risk (the same instant rules as the hover link check; nothing is fetched). */
export function isHighRiskLink(a: HTMLAnchorElement): boolean {
  const href = a.getAttribute("href") ?? a.getAttribute("data-scamshield-href") ?? "";
  if (!href) return false;
  const text = a.textContent?.trim();
  try {
    return analyzeLink(href, text && text !== href ? text : undefined).risk === "high";
  } catch {
    return false;
  }
}

export function highRiskLinks(links: HTMLAnchorElement[]): HTMLAnchorElement[] {
  return links.filter(isHighRiskLink);
}

function riskOf(href: string, text?: string): "low" | "check" | "high" | null {
  if (!href) return null;
  try {
    return analyzeLink(href, text && text !== href ? text : undefined).risk;
  } catch {
    return null;
  }
}

/** The link rules rate this link low risk (QA4-P1-03): it stays clickable and is never underlined. */
export function isLowRiskLink(a: HTMLAnchorElement): boolean {
  return riskOf(a.getAttribute("href") ?? a.getAttribute("data-scamshield-href") ?? "", a.textContent?.trim()) === "low";
}

/** Every link except the ones the link rules rate low risk. */
export function riskyLinks(links: HTMLAnchorElement[]): HTMLAnchorElement[] {
  return links.filter((a) => !isLowRiskLink(a));
}

/**
 * The links to keep off for a verdict (audit H1). A scam turns off EVERY link: the link rules only look at the host,
 * so a Google Form, a free site builder or an open redirect can be rated "low". Otherwise (a quick scam look
 * downgraded to "Check first" or safe) only links rated "low" come back on; "check" and "high" stay off (QA3-P1-01).
 */
export function linksToDisable(verdict: CheckResult["verdict"], links: HTMLAnchorElement[]): HTMLAnchorElement[] {
  return verdict === "scam" ? links : riskyLinks(links);
}

const LINKISH = /^(?:https?:\/\/)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:[/?#]\S*)?$/i;

/**
 * Drops red flags whose quote is just a web address the link rules rate low risk (no underline, no number). Only
 * for non-scam verdicts: on a scam every link is off and stays underlined (audit H1).
 */
export function withoutLowRiskLinkFlags(r: CheckResult): CheckResult {
  if (r.verdict === "scam") return r;
  const keep = r.redFlags.filter((f) => {
    const q = f.quote.trim().replace(/[.,;:!?)]+$/, "");
    if (!LINKISH.test(q)) return true;
    return riskOf(/^https?:/i.test(q) ? q : `http://${q}`) !== "low";
  });
  return keep.length === r.redFlags.length ? r : { ...r, redFlags: keep };
}

/**
 * When the final verdict is "suspicious" after a quick "scam" look, the stage-0 red flags stay underlined and
 * numbered (added after the model's own, skipping any that overlap them).
 */
export function withQuickFlags(final: CheckResult, quick: CheckResult | undefined): CheckResult {
  if (!quick || final.verdict !== "suspicious") return final;
  const lower = final.redFlags.map((f) => f.quote.toLowerCase());
  const extra = quick.redFlags.filter((f) => {
    const q = f.quote.toLowerCase();
    return q.length > 0 && !lower.some((g) => g.includes(q) || q.includes(g));
  });
  return extra.length ? { ...final, redFlags: [...final.redFlags, ...extra] } : final;
}
