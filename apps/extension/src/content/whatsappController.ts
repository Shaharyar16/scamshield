// WhatsApp Web watcher: finds NEW incoming text messages, asks the service worker to check them (one at a time,
// newest first) and shows the warning card under scam / suspicious ones. Chrome APIs are injected (testable).

import type { CheckResult, UiLang } from "@scamshield/core";
import { t as tl } from "../i18n/strings.ts";
import { errorCode, type CheckLateResponse, type CheckResponse, type ExplainResponse, type FeedbackResponse } from "../lib/messages.ts";
import { WarningCard, type CardAction, type CardFocus, type CardView, type OpinionState } from "./card.ts";
import { isReportAction, runReportAction, type ReportDeps } from "./reportFlow.ts";
import { askFamilyText, copyText, type AskFamilyDeps } from "./askFamily.ts";
import { clearUnderline, underline } from "./highlights.ts";
import { disableLinks, restoreLinks, setDisabledLinkLang } from "./links.ts";
import { PendingLinkGuard, gateVerdict, quickScam } from "./quickLook.ts";
import { linksToDisable, withoutLowRiskLinkFlags, withQuickFlags } from "./verdictLinks.ts";
import { alignCardToBubble, classify, dataIdOf, pageIsRtl, findPanel, hasPrePlainText, initialPicks, linksIn, messageElements, messageId, messageText, textElement, type Classified } from "./whatsappSelectors.ts";

/** Structure-only health of the WhatsApp watcher, for the popup's diagnostic line. Counts and a time, never text. */
export interface WaDiag {
  /** An open chat panel was found. */
  chat: boolean;
  /** Distinct incoming text messages seen since the page loaded. */
  incoming: number;
  /** When the last check answered (ms epoch), or null. */
  lastCheck: number | null;
}

export interface ControllerDeps extends Partial<ReportDeps>, AskFamilyDeps {
  doc: Document;
  check(id: string, text: string): Promise<CheckResponse>;
  /** Waits for Gemini Nano's answer after a timeout (QA3-P0-01). */
  checkLate?(id: string): Promise<CheckLateResponse>;
  explain(id: string, userAsked: boolean): Promise<ExplainResponse>;
  feedback(id: string, notScam: boolean): Promise<FeedbackResponse>;
  askBeforeCloud(): boolean;
  /** Remote Config community_enabled (report buttons); default true. */
  reportable?(): boolean;
  /** Remote Config scam_keywords_extra, for the instant stage-0 look in the page. */
  extraKeywords?(): string[];
  /** Opens a link the user chose to open from the "still checking" confirm. */
  openUrl?(href: string): void;
  /** Show "checking" only if a check takes longer than this. */
  checkingDelayMs?: number;
  /** When a chat opens with an unread divider, check at most this many of the unread incoming messages. */
  initialLimit?: number;
  /** With no unread divider: check those of the last N incoming messages that are under 10 minutes old. */
  recentCount?: number;
  /** Clock (tests). */
  now?: () => number;
  /** A message got a scam / check-first verdict (once per message): the background-alert hook. Verdict only. */
  onAlert?(verdict: "scam" | "suspicious"): void;
  /** The structure-only diagnostics changed. */
  onDiag?(d: WaDiag): void;
  /** Max queued checks; the oldest are dropped. */
  queueCap?: number;
  debounceMs?: number;
}

interface Entry {
  id: string;
  /** Last known element; WhatsApp may replace it, so use current(e) before touching the DOM. */
  el: HTMLElement;
  /** Kept in memory only, to find the message again after a re-render. Never sent or stored. */
  dataId: string;
  text: string;
  result?: CheckResult;
  card?: WarningCard;
  view?: CardView;
  linksOff: boolean;
  lastAsked: boolean;
  /** Cloud help needs a tap for this message (from the check). */
  askFirst?: boolean;
  /** Exactly what that tap would send (masked). */
  cloudPreview?: string;
  /** Detected and not yet answered by the check (queued or running): links ask before opening. */
  pending: boolean;
  /** Stage 0 already said scam: shown at once while the check runs (QA2-P1-01). */
  quick?: CheckResult;
  /** Gemini Nano didn't answer in time; result is the rules result (QA2-P1-02). */
  timedOut?: boolean;
  /** Timed out, but Gemini Nano is still working on it: the card upgrades when it answers (QA3-P0-01). */
  late?: boolean;
  linkCount?: number;
  /** The background alert hook already fired for this message. */
  alerted?: boolean;
}

export class WhatsAppController {
  private entries = new Map<string, Entry>();
  private idOf = new WeakMap<Element, string>();
  private seenDataIds = new Set<string>();
  private panel: HTMLElement | null = null;
  private observer: MutationObserver | null = null;
  private queue: Entry[] = [];
  private busy = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private live: HTMLElement | null = null;
  private enabled = false;
  /** Resolves when the current flush and queue are idle (tests). */
  idle: Promise<void> = Promise.resolve();

  private large = false;
  private lang: UiLang = "en";
  /** Incoming text messages (classified, with data-pre-plain-text) as of the last flush. */
  private incomingNow = new Set<Element>();
  /** data-ids of incoming text messages seen this page load (memory only; for the popup count). */
  private seenIncoming = new Set<string>();
  private lastCheck: number | null = null;
  private lastDiag = "";
  private warnedUnclassified = false;

  private linkGuard: PendingLinkGuard;

  constructor(private deps: ControllerDeps) {
    this.linkGuard = new PendingLinkGuard(deps.doc, (a) => this.isPendingLink(a), deps.openUrl);
  }

  /** A link inside a message whose check hasn't answered yet. */
  private isPendingLink(a: HTMLAnchorElement): boolean {
    for (const e of this.entries.values()) if (e.pending && this.current(e).contains(a)) return true;
    return false;
  }

  start(): void {
    if (this.enabled) return;
    this.enabled = true;
    this.panel = null;
    const win = this.deps.doc.defaultView as (Window & typeof globalThis) | null;
    const MO = win?.MutationObserver ?? MutationObserver;
    this.observer = new MO(() => this.schedule());
    this.observer.observe(this.deps.doc.body, { childList: true, subtree: true });
    this.linkGuard.start();
    this.schedule(0);
  }

  stop(): void {
    this.enabled = false;
    this.observer?.disconnect();
    this.observer = null;
    for (const e of this.queue) this.settleUnchecked(e);
    this.queue = [];
    this.linkGuard.stop();
    if (this.timer) clearTimeout(this.timer);
  }

  /** A message that will not be checked after all (dropped from the queue, or the site was turned off). */
  private settleUnchecked(e: Entry) {
    e.pending = false;
    if (e.quick && e.view?.kind === "verdict") this.show(e, { ...e.view, pending: false });
  }

  /** Debounced: WhatsApp mutates the DOM in bursts. */
  private schedule(ms = this.deps.debounceMs ?? 120) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.idle = this.flush();
    }, ms);
  }

  private async idFor(el: HTMLElement, text: string): Promise<string> {
    const cached = this.idOf.get(el);
    if (cached) return cached;
    const id = await messageId(dataIdOf(el), text);
    this.idOf.set(el, id);
    return id;
  }

  async flush(): Promise<void> {
    if (!this.enabled) return;
    const panel = findPanel(this.deps.doc);
    if (!panel) {
      this.reportDiag(false);
      return;
    }
    const all = messageElements(panel);
    const sides = classify(all, panel, this.deps.doc);
    this.warnIfUnclassified(sides);
    this.incomingNow = new Set(sides.filter((c) => c.side === "in" && hasPrePlainText(c.el)).map((c) => c.el));
    const sideOf = new Map(sides.map((c) => [c.el, c.side]));
    const fresh: HTMLElement[] = [];

    if (panel !== this.panel) {
      // A chat was opened (or re-rendered). Its messages may render a moment after the panel: wait for them.
      if (all.length === 0) {
        this.reportDiag(true);
        return;
      }
      this.panel = panel;
      // Check only its unread incoming messages (after WhatsApp's divider), or the last few from the past 10 minutes.
      const incoming = all.filter((el) => this.incomingNow.has(el));
      const picks = new Set(initialPicks(incoming, panel, this.now(), { limit: this.deps.initialLimit ?? 10, recentCount: this.deps.recentCount ?? 3 }));
      for (const el of all) {
        if (picks.has(el) && !this.seenDataIds.has(dataIdOf(el))) fresh.push(el);
        this.seenDataIds.add(dataIdOf(el));
      }
    } else {
      // New messages arrive at the end; anything unseen before the last seen message is older history
      // loaded by scrolling up, which we don't check.
      let lastSeen = -1;
      all.forEach((el, i) => {
        if (this.seenDataIds.has(dataIdOf(el))) lastSeen = i;
      });
      all.forEach((el, i) => {
        const d = dataIdOf(el);
        if (this.seenDataIds.has(d)) return;
        if (i < lastSeen) {
          this.seenDataIds.add(d); // older history
          return;
        }
        // Not sorted onto a side yet, or its text hasn't rendered: look again on the next mutation.
        const side = sideOf.get(el);
        if (!side || (side === "in" && !this.incomingNow.has(el))) return;
        this.seenDataIds.add(d);
        if (side === "in") fresh.push(el);
      });
    }
    for (const el of this.incomingNow) this.seenIncoming.add(dataIdOf(el));
    this.reportDiag(true);

    for (const el of fresh) {
      const text = messageText(el);
      if (!text) continue; // media-only
      const id = await this.idFor(el, text);
      if (this.entries.has(id)) continue;
      const entry: Entry = { id, el, dataId: dataIdOf(el), text, linksOff: false, lastAsked: false, pending: true };
      this.entries.set(id, entry);
      this.quickLook(entry);
      this.enqueue(entry);
    }

    await this.reattach(all);
    await this.drain();
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  /** ONE console.warn per page load when the chat has messages but none could be put on a side. Counts only. */
  private warnIfUnclassified(sides: Classified[]) {
    if (this.warnedUnclassified || sides.length === 0 || sides.some((c) => c.side)) return;
    this.warnedUnclassified = true;
    const withText = sides.filter((c) => hasPrePlainText(c.el)).length;
    console.warn(`[ScamShield] WhatsApp: ${sides.length} messages in the open chat (${withText} with text), but none could be sorted into incoming or outgoing. The page layout may have changed.`);
  }

  private reportDiag(chat: boolean) {
    const d: WaDiag = { chat, incoming: this.seenIncoming.size, lastCheck: this.lastCheck };
    const key = JSON.stringify(d);
    if (key === this.lastDiag) return;
    this.lastDiag = key;
    try {
      this.deps.onDiag?.(d);
    } catch {
      /* diagnostics never break checking */
    }
  }

  /** For tests. */
  diag(): WaDiag {
    return { chat: !!this.panel, incoming: this.seenIncoming.size, lastCheck: this.lastCheck };
  }

  /** WhatsApp re-renders rows: point entries at the new elements and put cards back without a second check. */
  private async reattach(all: HTMLElement[]) {
    for (const el of all) {
      if (!this.incomingNow.has(el)) continue;
      const known = this.idOf.get(el);
      const text = known ? "" : messageText(el);
      if (!known && !text) continue;
      const entry = this.entries.get(known ?? (await this.idFor(el, text)));
      if (!entry) continue;
      entry.el = el;
      if (!entry.card || el.nextElementSibling === entry.card.host) continue;
      if (entry.view?.kind === "verdict") {
        if (entry.linksOff && entry.result) disableLinks(el, linksToDisable(entry.result.verdict, linksIn(el)));
        this.underline(entry);
      }
      el.after(entry.card.host);
      this.align(entry);
    }
  }

  /** Keep the card under its bubble, inside the chat panel (alignCardToBubble). Never throws. */
  private align(e: Entry) {
    const host = e.card?.host;
    if (!host) return;
    const run = () => {
      try {
        alignCardToBubble(host, this.current(e), this.panel, pageIsRtl(this.deps.doc));
      } catch {
        /* layout only */
      }
    };
    const win = this.deps.doc.defaultView;
    if (win?.requestAnimationFrame) win.requestAnimationFrame(run);
    else run();
  }

  /** The entry's message element as it is in the page now (after any re-render). */
  private current(e: Entry): HTMLElement {
    if (e.el.isConnected) return e.el;
    const sel = `[data-id="${e.dataId.replace(/["\\]/g, "\\$&")}"]`;
    const now = this.panel?.ownerDocument.querySelector<HTMLElement>(sel);
    if (now) e.el = now;
    return e.el;
  }

  /** Stage 0 in the page, the moment a message arrives: a clear scam loses its links before the model answers. */
  private quickLook(e: Entry) {
    const q = quickScam(e.text, this.deps.extraKeywords?.() ?? []);
    if (!q) return;
    e.quick = withoutLowRiskLinkFlags(q);
    e.result = e.quick;
    const el = this.current(e);
    const n = disableLinks(el, linksToDisable("scam", linksIn(el)));
    e.linksOff = n > 0;
    e.linkCount = n;
    this.underline(e);
    this.show(e, this.verdictView(e, { expanded: false, opinion: { status: "idle" } }));
    this.announce(tl(this.lang, "card.announce"));
  }

  private enqueue(e: Entry) {
    this.queue.unshift(e); // newest first
    const cap = this.deps.queueCap ?? 20;
    if (this.queue.length > cap) for (const dropped of this.queue.splice(cap)) this.settleUnchecked(dropped);
  }

  private async drain() {
    if (this.busy) return;
    this.busy = true;
    try {
      for (let e = this.queue.shift(); e && this.enabled; e = this.queue.shift()) await this.process(e);
    } finally {
      this.busy = false;
    }
  }

  private async process(e: Entry) {
    // A quick (stage-0) card is already showing: no "checking" line on top of it.
    const pending = e.quick ? undefined : setTimeout(() => this.show(e, { kind: "checking" }), this.deps.checkingDelayMs ?? 600);
    let res: CheckResponse;
    try {
      res = await this.deps.check(e.id, e.text);
    } catch (err) {
      res = { ok: false, error: String(err) };
    }
    clearTimeout(pending);
    if (res.ok) {
      this.lastCheck = this.now();
      this.reportDiag(!!this.panel);
    }
    const late = res.ok && !!res.late && !!this.deps.checkLate;
    this.apply(e, res, late);
    if (late) void this.awaitLate(e);
  }

  /** Gemini Nano answered after the timeout: upgrade the card instead of dropping the answer (QA3-P0-01). */
  private async awaitLate(e: Entry) {
    let res: CheckLateResponse;
    try {
      res = await (this.deps.checkLate as (id: string) => Promise<CheckLateResponse>)(e.id);
    } catch (err) {
      res = { ok: false, error: String(err) };
    }
    if (!e.late) return;
    e.late = false;
    if (!this.enabled || e.view?.kind === "not-scam") {
      e.pending = false; // the user already decided, or the site was turned off
      return;
    }
    if (!res.ok) {
      e.pending = false;
      // An early Gemini Nano verdict (Phase 8) stays the answer as it is; only a quick (rules) card says "busy".
      const earlyVerdict = !!e.result?.partial;
      e.timedOut = !earlyVerdict;
      if (e.view?.kind === "verdict") this.show(e, { ...e.view, pending: false, timedOut: !earlyVerdict });
      return;
    }
    const was = e.result?.verdict;
    this.apply(e, res, false);
    if (res.result.verdict === "scam" && was !== "scam") this.announce(tl(this.lang, "card.announce"));
  }

  private apply(e: Entry, res: CheckResponse | CheckLateResponse, late: boolean) {
    e.pending = late;
    e.late = late;
    const el = this.current(e);
    const prev = e.view?.kind === "verdict" ? e.view : null;
    if (!res.ok) {
      // Errors never block the page. A quick card stays as the answer; otherwise no card (the popup counts errors).
      if (e.quick && prev) {
        this.show(e, { ...prev, pending: false });
        this.alertOnce(e, "scam");
      } else this.removeCard(e);
      return;
    }
    const timedOut = "timedOut" in res && !!res.timedOut;
    // Never a card without a real risk signal (gateVerdict, quickLook.ts).
    res = { ...res, result: gateVerdict(res.result, e.text, this.deps.extraKeywords?.() ?? []) };
    if (res.result.verdict === "safe") {
      this.settleLinks(e, el, res.result);
      const t = textElement(el);
      if (t) clearUnderline(t);
      e.result = res.result;
      this.removeCard(e);
      return;
    }
    e.result = withoutLowRiskLinkFlags(withQuickFlags(res.result, e.quick));
    e.askFirst = res.askFirst;
    e.cloudPreview = res.cloudPreview;
    e.timedOut = timedOut && !late;
    this.settleLinks(e, el, res.result);
    const t = textElement(el);
    if (t) clearUnderline(t);
    this.underline(e);
    const keep = prev && !late ? { ...(prev.report ? { report: prev.report } : {}) } : {};
    this.show(e, { ...this.verdictView(e, { expanded: prev?.expanded ?? false, opinion: prev && prev.opinion.status !== "idle" ? prev.opinion : { status: "idle" } }), ...keep });
    if (res.result.verdict === "scam" && !e.quick && !prev) this.announce(tl(this.lang, "card.announce"));
    this.alertOnce(e, res.result.verdict);
  }

  /** Background alert (whatsapp-warning.md 2c): once per message, the verdict only. The service worker decides. */
  private alertOnce(e: Entry, verdict: "scam" | "suspicious") {
    if (e.alerted || !this.deps.onAlert) return;
    e.alerted = true;
    try {
      this.deps.onAlert(verdict);
    } catch {
      /* never break the card */
    }
  }

  /**
   * Links after a full verdict: a scam turns them all off; otherwise the quick look's are turned back on, except
   * the ones the link rules rate high risk, which stay off whatever the verdict (QA3-P1-01).
   */
  private settleLinks(e: Entry, el: HTMLElement, r: CheckResult) {
    if (r.verdict === "scam") {
      if (!e.linksOff) {
        const n = disableLinks(el, linksToDisable("scam", linksIn(el)));
        e.linksOff = n > 0;
        e.linkCount = n;
      }
      return;
    }
    if (!e.linksOff) return;
    restoreLinks(el);
    const n = disableLinks(el, linksToDisable(r.verdict, linksIn(el)));
    e.linksOff = n > 0;
    e.linkCount = n;
  }

  private removeCard(e: Entry) {
    e.card?.host.remove();
    e.card = undefined;
    e.view = undefined;
  }

  private underline(e: Entry) {
    const t = textElement(this.current(e));
    if (t && e.result) underline(t, e.result.redFlags.map((f) => f.quote));
  }

  private verdictView(e: Entry, v: { expanded: boolean; opinion: OpinionState }): CardView {
    return {
      kind: "verdict", result: e.result as CheckResult, linksOff: e.linksOff, linkCount: e.linkCount,
      askBeforeCloud: !!e.askFirst || this.deps.askBeforeCloud(), cloudPreview: e.cloudPreview, cloudEnabled: true,
      reportable: this.reportable(), pending: e.pending && (!!e.quick || !!e.late), timedOut: e.timedOut,
      askFamily: { copied: false }, ...v,
    };
  }

  private reportable(): boolean {
    return !!(this.deps.reportPreview && this.deps.reportSubmit && this.deps.reportHide) && (this.deps.reportable?.() ?? true);
  }

  private show(e: Entry, view: CardView, focus?: CardFocus) {
    const el = this.current(e);
    if (!e.card) {
      e.card = new WarningCard(this.deps.doc, e.id, (a, data) => void this.act(e, a, data));
      e.card.setLarge(this.large);
      e.card.setLang(this.lang);
    }
    if (el.nextElementSibling !== e.card.host) el.after(e.card.host);
    e.view = view;
    e.card.render(view, focus);
    this.align(e);
  }

  private async act(e: Entry, action: CardAction, data?: string) {
    const v = e.view;
    if (!v || !e.result) return;
    if (isReportAction(action)) {
      if (v.kind !== "verdict" || !this.reportable()) return;
      const deps = this.deps as ControllerDeps & ReportDeps;
      await runReportAction(action, data, { id: e.id, view: () => (e.view?.kind === "verdict" ? e.view : null), show: (view, f) => this.show(e, view, f) }, deps);
      return;
    }
    if (action === "not-scam") {
      const el = this.current(e);
      restoreLinks(el);
      const t = textElement(el);
      if (t) clearUnderline(t);
      this.show(e, { kind: "not-scam", linksRestored: e.linksOff, result: e.result }, "undo");
      await this.deps.feedback(e.id, true).catch(() => undefined);
      return;
    }
    if (action === "undo") {
      const el = this.current(e);
      if (e.linksOff && e.result) disableLinks(el, linksToDisable(e.result.verdict, linksIn(el)));
      this.underline(e);
      this.show(e, this.verdictView(e, { expanded: false, opinion: { status: "idle" } }), "explain");
      await this.deps.feedback(e.id, false).catch(() => undefined);
      return;
    }
    if (v.kind !== "verdict") return;
    if (action === "ask-family") {
      // ask-family.md: masked text only (built offscreen, or here as a fallback), copied from this click.
      if (v.pending) return;
      const text = await askFamilyText({ id: e.id, text: e.text, result: e.result, lang: this.lang }, this.deps);
      if (!text || !(await copyText(text, this.deps.doc))) return;
      const now = e.view;
      if (now?.kind === "verdict") this.show(e, { ...now, askFamily: { copied: true } }, "ask-family");
      return;
    }
    const reportOpen = !!v.report && v.report.status !== "closed";
    if (action === "less" || (action === "explain" && v.expanded && !reportOpen)) {
      this.show(e, { ...v, expanded: false }, "explain");
      return;
    }
    if (action === "explain") {
      // Keep keyboard focus in the card: move it to the new section's heading (QA2-P1-03).
      this.show(e, { ...v, expanded: true, report: { status: "closed" } }, "more");
      if (v.pending) return; // the full check hasn't answered yet: rules red flags only, no cloud
      if (v.opinion.status === "idle" && !v.askBeforeCloud) await this.fetchOpinion(e, false);
      return;
    }
    if (action === "ask") await this.fetchOpinion(e, true, "opinion");
    if (action === "retry") await this.fetchOpinion(e, e.lastAsked);
  }

  private async fetchOpinion(e: Entry, userAsked: boolean, focus?: CardFocus) {
    e.lastAsked = userAsked;
    const cur = () => (e.view?.kind === "verdict" ? e.view : null);
    const base = cur();
    if (!base) return;
    this.show(e, { ...base, expanded: true, opinion: { status: "loading" } }, focus);
    let res: ExplainResponse;
    try {
      res = await this.deps.explain(e.id, userAsked);
    } catch (err) {
      res = { ok: false, error: String(err) };
    }
    const now = cur();
    if (!now) return; // user marked it as not a scam meanwhile
    const opinion: OpinionState = res.ok ? { status: "ready", opinion: res.opinion } : { status: "error", code: errorCode(res.error) };
    this.show(e, { ...now, opinion });
  }

  private announce(text: string) {
    const doc = this.deps.doc;
    if (!this.live || !this.live.isConnected) {
      this.live = doc.createElement("div");
      this.live.id = "scamshield-live";
      this.live.setAttribute("aria-live", "polite");
      this.live.setAttribute("style", "position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap");
      doc.body.appendChild(this.live);
    }
    this.live.textContent = "";
    setTimeout(() => this.live && (this.live.textContent = text), 50);
  }

  /** UI language (Phase 9.1): switch every open card now (re-rendered in place), and new ones as they appear. */
  setLang(lang: UiLang): void {
    if (lang === this.lang) return;
    this.lang = lang;
    this.linkGuard.setLang(lang);
    setDisabledLinkLang(lang, this.deps.doc);
    for (const e of this.entries.values()) e.card?.setLang(lang);
  }

  /** Large-text mode: switch every live card now, and new ones as they appear. */
  setLarge(large: boolean): void {
    this.large = large;
    this.linkGuard.setLarge(large);
    for (const e of this.entries.values()) e.card?.setLarge(large);
  }

  /** For tests. */
  _entry(id: string) {
    return this.entries.get(id);
  }
}
