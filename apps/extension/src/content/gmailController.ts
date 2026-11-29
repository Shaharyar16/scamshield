// Gmail watcher (gmail.md): checks each OPENED email once (by data-message-id), shows the email card above the
// body for scam / suspicious results, and disables links in scams. Chrome APIs are injected (testable).

import type { CheckResult } from "@scamshield/core";
import { errorCode, type CheckResponse, type ExplainResponse, type FeedbackResponse } from "../lib/messages.ts";
import { WarningCard, type CardAction, type CardFocus, type CardView, type OpinionState } from "./card.ts";
import { isReportAction, runReportAction, type ReportDeps } from "./reportFlow.ts";
import { accountEmail, findBody, linksInBody, openedEmails, SEL } from "./gmailSelectors.ts";
import { clearUnderline, underline } from "./highlights.ts";
import { disableLinks, restoreLinks } from "./links.ts";

export interface GmailDeps extends Partial<ReportDeps> {
  doc: Document;
  check(id: string, text: string): Promise<CheckResponse>;
  explain(id: string, userAsked: boolean): Promise<ExplainResponse>;
  feedback(id: string, notScam: boolean): Promise<FeedbackResponse>;
  askBeforeCloud(): boolean;
  /** Remote Config community_enabled (report buttons); default true. */
  reportable?(): boolean;
  checkingDelayMs?: number;
  debounceMs?: number;
}

interface Entry {
  messageId: string;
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

export class GmailController {
  private entries = new Map<string, Entry>();
  private observer: MutationObserver | null = null;
  private queue: Entry[] = [];
  private busy = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private enabled = false;

  private large = false;

  constructor(private deps: GmailDeps) {}

  start(): void {
    if (this.enabled) return;
    this.enabled = true;
    const win = this.deps.doc.defaultView as (Window & typeof globalThis) | null;
    const MO = win?.MutationObserver ?? MutationObserver;
    this.observer = new MO(() => this.schedule());
    this.observer.observe(this.deps.doc.body, { childList: true, subtree: true });
    this.schedule(0);
  }

  /** Site turned off: stop reading and remove every card and link change we made. */
  stop(): void {
    this.enabled = false;
    this.observer?.disconnect();
    this.observer = null;
    this.queue = [];
    if (this.timer) clearTimeout(this.timer);
    for (const e of this.entries.values()) {
      e.card?.host.remove();
      const body = this.body(e);
      if (body) {
        restoreLinks(body);
        clearUnderline(body);
      }
    }
  }

  private schedule(ms = this.deps.debounceMs ?? 300) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, ms);
  }

  /** The message's current body element (Gmail replaces nodes when threads re-render). */
  private body(e: Entry): HTMLElement | null {
    const id = e.messageId.replace(/["\\]/g, "\\$&");
    const el = this.deps.doc.querySelector(`${SEL.main} [data-message-id="${id}"]`);
    return el ? findBody(el) : null;
  }

  async flush(): Promise<void> {
    if (!this.enabled) return;
    const me = accountEmail(this.deps.doc);
    for (const m of openedEmails(this.deps.doc)) {
      if (me && m.senderEmail === me) continue; // the user's own messages are never checked
      let e = this.entries.get(m.messageId);
      if (!e) {
        e = { messageId: m.messageId, text: m.text, linksOff: false, lastAsked: false };
        this.entries.set(m.messageId, e);
        this.queue.push(e);
        continue;
      }
      // Re-attach after Gmail re-rendered the message (no second check).
      if (e.card && m.body.previousElementSibling !== e.card.host) {
        if (e.view?.kind === "verdict") {
          if (e.linksOff) disableLinks(m.body, linksInBody(m.body), { moveHref: true });
          this.underline(e, m.body);
        }
        m.body.before(e.card.host);
      }
    }
    await this.drain();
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
    const pending = setTimeout(() => this.show(e, { kind: "checking" }), this.deps.checkingDelayMs ?? 800);
    let res: CheckResponse;
    try {
      res = await this.deps.check(`gmail:${e.messageId}`, e.text);
    } catch (err) {
      res = { ok: false, error: String(err) };
    }
    clearTimeout(pending);
    if (!res.ok || res.result.verdict === "safe") {
      e.card?.host.remove();
      e.card = undefined;
      e.view = undefined;
      if (res.ok) e.result = res.result;
      return;
    }
    e.result = res.result;
    e.askFirst = res.askFirst;
    e.cloudPreview = res.cloudPreview;
    const body = this.body(e);
    e.linksOff = !!body && res.result.verdict === "scam" && disableLinks(body, linksInBody(body), { moveHref: true }) > 0;
    if (body) this.underline(e, body);
    this.show(e, this.verdictView(e, { expanded: false, opinion: { status: "idle" } }));
  }

  private underline(e: Entry, body: HTMLElement) {
    if (e.result) underline(body, e.result.redFlags.map((f) => f.quote));
  }

  private verdictView(e: Entry, v: { expanded: boolean; opinion: OpinionState }): CardView {
    return { kind: "verdict", variant: "email", result: e.result as CheckResult, linksOff: e.linksOff, askBeforeCloud: !!e.askFirst || this.deps.askBeforeCloud(), cloudPreview: e.cloudPreview, cloudEnabled: true, reportable: this.reportable(), ...v };
  }

  private reportable(): boolean {
    return !!(this.deps.reportPreview && this.deps.reportSubmit && this.deps.reportHide) && (this.deps.reportable?.() ?? true);
  }

  private show(e: Entry, view: CardView, focus?: CardFocus) {
    const body = this.body(e);
    if (!body) return;
    if (!e.card) {
      e.card = new WarningCard(this.deps.doc, `gmail:${e.messageId}`, (a, data) => void this.act(e, a, data), "email");
      e.card.setLarge(this.large);
    }
    if (body.previousElementSibling !== e.card.host) body.before(e.card.host);
    e.view = { ...view, variant: "email" };
    e.card.render(e.view, focus);
  }

  private async act(e: Entry, action: CardAction, data?: string) {
    const v = e.view;
    const body = this.body(e);
    if (!v || !e.result || !body) return;
    if (isReportAction(action)) {
      if (v.kind !== "verdict" || !this.reportable()) return;
      const deps = this.deps as GmailDeps & ReportDeps;
      await runReportAction(action, data, { id: `gmail:${e.messageId}`, view: () => (e.view?.kind === "verdict" ? e.view : null), show: (view, f) => this.show(e, view, f) }, deps);
      return;
    }
    if (action === "not-scam") {
      restoreLinks(body);
      clearUnderline(body);
      this.show(e, { kind: "not-scam", linksRestored: e.linksOff, result: e.result }, "undo");
      await this.deps.feedback(`gmail:${e.messageId}`, true).catch(() => undefined);
      return;
    }
    if (action === "undo") {
      if (e.linksOff) disableLinks(body, linksInBody(body), { moveHref: true });
      this.underline(e, body);
      this.show(e, this.verdictView(e, { expanded: false, opinion: { status: "idle" } }), "explain");
      await this.deps.feedback(`gmail:${e.messageId}`, false).catch(() => undefined);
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
      res = await this.deps.explain(`gmail:${e.messageId}`, userAsked);
    } catch (err) {
      res = { ok: false, error: String(err) };
    }
    const now = cur();
    if (!now) return;
    this.show(e, { ...now, opinion: res.ok ? { status: "ready", opinion: res.opinion } : { status: "error", code: errorCode(res.error) } });
  }

  /** Large-text mode: switch every live card now, and new ones as they appear. */
  setLarge(large: boolean): void {
    this.large = large;
    for (const e of this.entries.values()) e.card?.setLarge(large);
  }

  /** For tests. */
  _entry(messageId: string) {
    return this.entries.get(messageId);
  }
}
