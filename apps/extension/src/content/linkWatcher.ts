// Link check on hover / focus (link-check.md). Rules run here instantly (analyzeLink never fetches or resolves
// anything); only the host and rule ids may go to the offscreen document. Chrome APIs are injected.

import { analyzeLink, canAskCloudAboutDomain, mergeModelRisk, type LinkCheck, type LinkReason, type UiLang } from "@scamshield/core";
import type { LinkCloudResponse, LinkModelResponse } from "../lib/messages.ts";
import { LinkCardHost, LinkGuard, type CloudState, type LinkView } from "./linkCard.ts";

export interface LinkWatcherDeps {
  doc: Document;
  /** Is this link inside the area we watch (conversation panel / opened email)? */
  inScope(a: HTMLAnchorElement): boolean;
  modelCheck(domain: string, reasons: LinkReason[]): Promise<LinkModelResponse>;
  cloudCheck(domain: string, reasons: LinkReason[]): Promise<LinkCloudResponse>;
  /** Ask-before-cloud off, Remote Config cloud on, online. */
  cloudAllowed(): boolean;
  openUrl(href: string): void;
  hoverDelayMs?: number;
  modelTimeoutMs?: number;
}

const DISABLED_ATTR = "data-ss-disabled";

export class LinkWatcher {
  private card: LinkCardHost;
  private guard: LinkGuard;
  private on = false;
  private current: { a: HTMLAnchorElement; view: LinkView } | null = null;
  private showTimer: ReturnType<typeof setTimeout> | null = null;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  /** Model / cloud results per domain (rules are cheap and recomputed per link). */
  private cache = new Map<string, { risk: LinkCheck["risk"]; reason: string; source: "on-device" | "cloud" }>();
  private suppressed = new Set<string>();
  private large = false;

  constructor(private deps: LinkWatcherDeps) {
    this.card = new LinkCardHost(deps.doc, (act) => void this.onCardAction(act));
    this.guard = new LinkGuard(deps.doc);
  }

  start() {
    if (this.on) return;
    this.on = true;
    const d = this.deps.doc;
    d.addEventListener("pointerover", this.onOver, true);
    d.addEventListener("pointerout", this.onOut, true);
    d.addEventListener("focusin", this.onFocus, true);
    d.addEventListener("focusout", this.onOut, true);
    d.addEventListener("keydown", this.onKey, true);
    d.addEventListener("click", this.onClick, true);
    d.addEventListener("auxclick", this.onClick, true);
    d.defaultView?.addEventListener("scroll", this.onScroll, true);
  }

  /** "Check links when I point at them" off: every listener goes, without a reload. */
  stop() {
    this.on = false;
    const d = this.deps.doc;
    d.removeEventListener("pointerover", this.onOver, true);
    d.removeEventListener("pointerout", this.onOut, true);
    d.removeEventListener("focusin", this.onFocus, true);
    d.removeEventListener("focusout", this.onOut, true);
    d.removeEventListener("keydown", this.onKey, true);
    d.removeEventListener("click", this.onClick, true);
    d.removeEventListener("auxclick", this.onClick, true);
    d.defaultView?.removeEventListener("scroll", this.onScroll, true);
    this.close();
    this.card.host.remove();
  }

  setLarge(large: boolean) {
    this.large = large;
    this.card.setLarge(large);
    this.guard.setLarge(large);
  }

  /** UI language (Phase 9.1): an open hover card re-renders at once. */
  setLang(lang: UiLang) {
    this.card.setLang(lang);
    this.guard.setLang(lang);
    if (this.current && this.card.open) this.card.show(this.current.view, this.current.a);
  }

  /** The rules read, upgraded with any cached model/cloud answer for this domain. */
  analyze(a: HTMLAnchorElement): LinkView {
    const href = a.getAttribute("href") ?? "";
    const text = (a.textContent ?? "").trim();
    let check = analyzeLink(href, text && text !== href ? text : undefined);
    const cached = check.domain ? this.cache.get(check.domain) : undefined;
    if (cached) check = mergeModelRisk(check, cached, cached.source);
    const inScam = a.hasAttribute(DISABLED_ATTR);
    const cloud: CloudState = !inScam && check.source !== "cloud" && check.domain && canAskCloudAboutDomain(check.domain) && this.deps.cloudAllowed() ? { status: "idle" } : { status: "hidden" };
    return { check, inScam, modelPending: false, cloud };
  }

  private linkFrom(t: EventTarget | null): HTMLAnchorElement | null {
    const a = (t as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    return a && this.deps.inScope(a) ? a : null;
  }

  private onOver = (e: Event) => {
    if (this.card.contains(e.target as Node)) return this.cancelHide();
    const a = this.linkFrom(e.target);
    if (!a) return;
    this.cancelHide();
    if (this.current?.a === a && this.card.open) return;
    if (this.showTimer) clearTimeout(this.showTimer);
    this.showTimer = setTimeout(() => this.open(a), this.deps.hoverDelayMs ?? 300);
  };

  private onFocus = (e: Event) => {
    const a = this.linkFrom(e.target);
    if (a) this.open(a);
  };

  private onOut = (e: Event) => {
    const to = (e as PointerEvent | FocusEvent).relatedTarget as Node | null;
    const fromLink = this.linkFrom(e.target);
    const fromCard = this.card.contains(e.target as Node);
    if (!fromLink && !fromCard) return;
    if (fromLink && this.showTimer) clearTimeout(this.showTimer);
    if (to && (this.card.contains(to) || (this.current && this.current.a.contains(to)))) return;
    // Keyboard: focus moved on to something else, so close now instead of covering it (QA2-P2-05).
    // The short delay is only for the pointer, so it can travel from the link onto the card.
    if (e.type === "focusout") this.close();
    else this.scheduleHide();
  };

  private onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && this.card.open) this.close();
  };

  private onScroll = () => {
    if (this.card.open) this.close();
  };

  private onClick = (e: Event) => {
    const a = this.linkFrom(e.target);
    if (!a || a.hasAttribute(DISABLED_ATTR)) return; // scam-message links are already blocked by the card
    const v = this.analyze(a);
    if (v.check.risk !== "high" || this.suppressed.has(v.check.domain)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    this.close();
    void this.guard.ask({ ...v, cloud: { status: "hidden" } }).then((open) => {
      if (!open) {
        a.focus?.();
        return;
      }
      if (v.check.domain) this.suppressed.add(v.check.domain);
      this.deps.openUrl(a.href);
    });
  };

  private cancelHide() {
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.hideTimer = null;
  }

  private scheduleHide() {
    this.cancelHide();
    this.hideTimer = setTimeout(() => this.close(), 300);
  }

  close() {
    this.cancelHide();
    if (this.showTimer) clearTimeout(this.showTimer);
    this.card.hide();
    this.current = null;
  }

  open(a: HTMLAnchorElement) {
    if (!this.on) return;
    const view = this.analyze(a);
    const needsModel = view.check.risk === "check" && !!view.check.domain && view.check.source === "rules" && !view.inScam;
    this.current = { a, view: { ...view, modelPending: needsModel } };
    this.render();
    if (needsModel) void this.model(a, view.check);
  }

  private render() {
    if (!this.current) return;
    this.card.setLarge(this.large);
    this.card.show(this.current.view, this.current.a);
  }

  private async model(a: HTMLAnchorElement, rules: LinkCheck) {
    const timeout = new Promise<LinkModelResponse>((r) => setTimeout(() => r({ ok: false, error: "timeout" }), this.deps.modelTimeoutMs ?? 3500));
    const res = await Promise.race([this.deps.modelCheck(rules.domain, rules.reasons.map((r) => r.id)), timeout]).catch((): LinkModelResponse => ({ ok: false, error: "failed" }));
    if (res.ok) this.cache.set(rules.domain, { risk: res.risk, reason: res.reason, source: "on-device" });
    if (this.current?.a !== a) return;
    const check = res.ok ? mergeModelRisk(rules, res, "on-device") : rules;
    this.current = { a, view: { ...this.current.view, check, modelPending: false } };
    this.render();
  }

  private async onCardAction(act: string) {
    if (act !== "ask-cloud" || !this.current) return;
    const { a, view } = this.current;
    this.current = { a, view: { ...view, cloud: { status: "loading" } } };
    this.render();
    const res = await this.deps.cloudCheck(view.check.domain, view.check.reasons.map((r) => r.id)).catch((): LinkCloudResponse => ({ ok: false, error: "failed" }));
    if (this.current?.a !== a) return;
    if (!res.ok) {
      this.current = { a, view: { ...this.current.view, cloud: { status: "error", busy: res.error === "busy" } } };
    } else {
      this.cache.set(view.check.domain, { risk: res.risk, reason: res.reason, source: "cloud" });
      this.current = { a, view: { ...this.current.view, check: mergeModelRisk(view.check, res, "cloud"), cloud: { status: "done", sent: res.sent } } };
    }
    this.render();
  }

  /** For tests. */
  get _card() {
    return this.card;
  }
  get _guard() {
    return this.guard;
  }
}
