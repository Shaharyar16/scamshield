// WhatsApp Web watcher: finds NEW incoming text messages, asks the service worker to check them (one at a time,
// newest first) and shows the warning card under scam / suspicious ones. Chrome APIs are injected (testable).

import type { CheckResult } from "@scamshield/core";
import { errorCode, type CheckResponse, type ExplainResponse, type FeedbackResponse } from "../lib/messages.ts";
import { WarningCard, type CardAction, type CardFocus, type CardView, type OpinionState } from "./card.ts";
import { isReportAction, runReportAction, type ReportDeps } from "./reportFlow.ts";
import { clearUnderline, underline } from "./highlights.ts";
import { disableLinks, restoreLinks } from "./links.ts";
import { dataIdOf, findPanel, isIncoming, linksIn, messageElements, messageId, messageText, textElement } from "./whatsappSelectors.ts";

export interface ControllerDeps extends Partial<ReportDeps> {
  doc: Document;
  check(id: string, text: string): Promise<CheckResponse>;
  explain(id: string, userAsked: boolean): Promise<ExplainResponse>;
  feedback(id: string, notScam: boolean): Promise<FeedbackResponse>;
  askBeforeCloud(): boolean;
  /** Remote Config community_enabled (report buttons); default true. */
  reportable?(): boolean;
  /** Show "checking" only if a check takes longer than this. */
  checkingDelayMs?: number;
  /** When a chat opens, check only this many of its latest incoming messages. */
  initialLimit?: number;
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

  constructor(private deps: ControllerDeps) {}

  start(): void {
    if (this.enabled) return;
    this.enabled = true;
    this.panel = null;
    const win = this.deps.doc.defaultView as (Window & typeof globalThis) | null;
    const MO = win?.MutationObserver ?? MutationObserver;
    this.observer = new MO(() => this.schedule());
    this.observer.observe(this.deps.doc.body, { childList: true, subtree: true });
    this.schedule(0);
  }

  stop(): void {
    this.enabled = false;
    this.observer?.disconnect();
    this.observer = null;
    this.queue = [];
    if (this.timer) clearTimeout(this.timer);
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
    if (!panel) return;
    const all = messageElements(panel);
    const fresh: HTMLElement[] = [];

    if (panel !== this.panel) {
      // A chat was opened (or re-rendered): look at only its latest incoming messages.
      this.panel = panel;
      const incoming = all.filter(isIncoming);
      const recent = new Set(incoming.slice(-(this.deps.initialLimit ?? 10)));
      for (const el of all) {
        if (recent.has(el) && !this.seenDataIds.has(dataIdOf(el))) fresh.push(el);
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
        this.seenDataIds.add(d);
        if (i > lastSeen && isIncoming(el)) fresh.push(el);
      });
    }

    for (const el of fresh) {
      const text = messageText(el);
      if (!text) continue; // media-only
      const id = await this.idFor(el, text);
      if (this.entries.has(id)) continue;
      const entry: Entry = { id, el, dataId: dataIdOf(el), text, linksOff: false, lastAsked: false };
      this.entries.set(id, entry);
      this.enqueue(entry);
    }

    await this.reattach(all);
    await this.drain();
  }

  /** WhatsApp re-renders rows: point entries at the new elements and put cards back without a second check. */
  private async reattach(all: HTMLElement[]) {
    for (const el of all) {
      if (!isIncoming(el)) continue;
      const known = this.idOf.get(el);
      const text = known ? "" : messageText(el);
      if (!known && !text) continue;
      const entry = this.entries.get(known ?? (await this.idFor(el, text)));
      if (!entry) continue;
      entry.el = el;
      if (!entry.card || el.nextElementSibling === entry.card.host) continue;
      if (entry.view?.kind === "verdict") {
        if (entry.linksOff) disableLinks(el, linksIn(el));
        this.underline(entry);
      }
      el.after(entry.card.host);
    }
  }

  /** The entry's message element as it is in the page now (after any re-render). */
  private current(e: Entry): HTMLElement {
    if (e.el.isConnected) return e.el;
    const sel = `[data-id="${e.dataId.replace(/["\\]/g, "\\$&")}"]`;
    const now = this.panel?.ownerDocument.querySelector<HTMLElement>(sel);
    if (now) e.el = now;
    return e.el;
  }

  private enqueue(e: Entry) {
    this.queue.unshift(e); // newest first
    const cap = this.deps.queueCap ?? 20;
    if (this.queue.length > cap) this.queue.length = cap;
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
    const pending = setTimeout(() => this.show(e, { kind: "checking" }), this.deps.checkingDelayMs ?? 600);
    let res: CheckResponse;
    try {
      res = await this.deps.check(e.id, e.text);
    } catch (err) {
      res = { ok: false, error: String(err) };
    }
    clearTimeout(pending);
    const el = this.current(e);
    if (!res.ok || res.result.verdict === "safe") {
      // Errors never block the page: no card (the popup shows the error count).
      e.card?.host.remove();
      e.card = undefined;
      e.view = undefined;
      if (res.ok) e.result = res.result;
      return;
    }
    e.result = res.result;
    e.askFirst = res.askFirst;
    e.cloudPreview = res.cloudPreview;
    e.linksOff = res.result.verdict === "scam" && disableLinks(el, linksIn(el)) > 0;
    this.underline(e);
    this.show(e, this.verdictView(e, { expanded: false, opinion: { status: "idle" } }));
    if (res.result.verdict === "scam") this.announce("ScamShield: this message looks like a scam.");
  }

  private underline(e: Entry) {
    const t = textElement(this.current(e));
    if (t && e.result) underline(t, e.result.redFlags.map((f) => f.quote));
  }

  private verdictView(e: Entry, v: { expanded: boolean; opinion: OpinionState }): CardView {
    return { kind: "verdict", result: e.result as CheckResult, linksOff: e.linksOff, askBeforeCloud: !!e.askFirst || this.deps.askBeforeCloud(), cloudPreview: e.cloudPreview, cloudEnabled: true, reportable: this.reportable(), ...v };
  }

  private reportable(): boolean {
    return !!(this.deps.reportPreview && this.deps.reportSubmit && this.deps.reportHide) && (this.deps.reportable?.() ?? true);
  }

  private show(e: Entry, view: CardView, focus?: CardFocus) {
    const el = this.current(e);
    if (!e.card) {
      e.card = new WarningCard(this.deps.doc, e.id, (a, data) => void this.act(e, a, data));
      e.card.setLarge(this.large);
    }
    if (el.nextElementSibling !== e.card.host) el.after(e.card.host);
    e.view = view;
    e.card.render(view, focus);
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
      if (e.linksOff) disableLinks(el, linksIn(el));
      this.underline(e);
      this.show(e, this.verdictView(e, { expanded: false, opinion: { status: "idle" } }), "explain");
      await this.deps.feedback(e.id, false).catch(() => undefined);
      return;
    }
    if (v.kind !== "verdict") return;
    const reportOpen = !!v.report && v.report.status !== "closed";
    if (action === "less" || (action === "explain" && v.expanded && !reportOpen)) {
      this.show(e, { ...v, expanded: false }, "explain");
      return;
    }
    if (action === "explain") {
      this.show(e, { ...v, expanded: true, report: { status: "closed" } });
      if (v.opinion.status === "idle" && !v.askBeforeCloud) await this.fetchOpinion(e, false);
      return;
    }
    if (action === "ask") await this.fetchOpinion(e, true);
    if (action === "retry") await this.fetchOpinion(e, e.lastAsked);
  }

  private async fetchOpinion(e: Entry, userAsked: boolean) {
    e.lastAsked = userAsked;
    const cur = () => (e.view?.kind === "verdict" ? e.view : null);
    const base = cur();
    if (!base) return;
    this.show(e, { ...base, expanded: true, opinion: { status: "loading" } });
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

  /** Large-text mode: switch every live card now, and new ones as they appear. */
  setLarge(large: boolean): void {
    this.large = large;
    for (const e of this.entries.values()) e.card?.setLarge(large);
  }

  /** For tests. */
  _entry(id: string) {
    return this.entries.get(id);
  }
}
