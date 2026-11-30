// Stage 0 inside the page (QA2-P1-01): pure rules from core, no model, nothing leaves the tab. Lets a scam
// message lose its links the moment it arrives, before Gemini Nano has answered, and guards links in messages
// that are still waiting for their check.

import { analyzeHeuristics, rulesOnlyVerdict, type CheckResult, type UiLang } from "@scamshield/core";
import { LinkGuard } from "./linkCard.ts";

/** The rules result when stage 0 alone already says "scam"; otherwise null (wait for the real check). */
/**
 * Belt and braces for the cards (real WhatsApp false alarm 2026-11-30, "Sir ka abhi reply aya come at 2"): a card is
 * shown only when the message has a real risk signal (core RISK_SIGNALS: a money / code / CNIC ask, a prize claim, a
 * blocking threat, a scam-looking link...). Weak signs alone (urgency, bank words) never get a card, whatever the
 * model said. Core already calibrates such verdicts to safe; this keeps the page safe if that ever regresses.
 */
export function hasRealRisk(text: string, extraKeywords: string[] = []): boolean {
  return analyzeHeuristics(text, extraKeywords).risk;
}

/** A verdict the card may show, or a safe one when the message has no real risk signal. */
export function gateVerdict(r: CheckResult, text: string, extraKeywords: string[] = []): CheckResult {
  if (r.verdict === "safe" || hasRealRisk(text, extraKeywords)) return r;
  return { ...r, verdict: "safe", category: "none", redFlags: [], advice: "Looks like a normal message." };
}

export function quickScam(text: string, extraKeywords: string[] = []): CheckResult | null {
  const h = analyzeHeuristics(text, extraKeywords);
  if (!h.needsModel) return null;
  const r = rulesOnlyVerdict(h, 0);
  return r.verdict === "scam" ? r : null;
}

const hostOf = (href: string): string => {
  try {
    return new URL(href).hostname;
  } catch {
    return "";
  }
};

/**
 * Clicks on links inside a message that is still being checked open a small confirm first
 * ("ScamShield is still checking this message"; default = don't open). Links we already turned off are
 * handled by links.ts. Registered before the link watcher so only one dialog shows.
 */
export class PendingLinkGuard {
  private guard: LinkGuard;
  private on = false;
  private readonly onClick = (e: Event) => {
    const me = e as MouseEvent;
    if (me.type === "auxclick" && me.button !== 1) return;
    const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]");
    if (!a || a.hasAttribute("data-ss-disabled") || !this.isPending(a)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const href = a.href;
    void this.guard.askPending(hostOf(href)).then((open) => {
      if (open) this.openUrl(href);
    });
  };

  constructor(
    private doc: Document,
    private isPending: (a: HTMLAnchorElement) => boolean,
    private openUrl: (href: string) => void = (href) => void doc.defaultView?.open(href, "_blank", "noopener"),
  ) {
    this.guard = new LinkGuard(doc);
  }

  setLarge(large: boolean) {
    this.guard.setLarge(large);
  }

  setLang(lang: UiLang) {
    this.guard.setLang(lang);
  }

  start(): void {
    if (this.on) return;
    this.on = true;
    this.doc.addEventListener("click", this.onClick, true);
    this.doc.addEventListener("auxclick", this.onClick, true);
  }

  stop(): void {
    this.on = false;
    this.doc.removeEventListener("click", this.onClick, true);
    this.doc.removeEventListener("auxclick", this.onClick, true);
  }
}
