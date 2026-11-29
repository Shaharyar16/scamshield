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
