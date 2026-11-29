// Gmail watcher (gmail.md): checks each OPENED email once (by data-message-id), shows the email card above the
// body for scam / suspicious results, and disables links in scams. Chrome APIs are injected (testable).

import type { CheckResult } from "@scamshield/core";
import { errorCode, type CheckResponse, type ExplainResponse, type FeedbackResponse } from "../lib/messages.ts";
import { WarningCard, type CardAction, type CardView, type OpinionState } from "./card.ts";
import { accountEmail, findBody, linksInBody, openedEmails, SEL } from "./gmailSelectors.ts";
import { clearUnderline, underline } from "./highlights.ts";
import { disableLinks, restoreLinks } from "./links.ts";

export interface GmailDeps {
  doc: Document;
  check(id: string, text: string): Promise<CheckResponse>;
  explain(id: string, userAsked: boolean): Promise<ExplainResponse>;
  feedback(id: string, notScam: boolean): Promise<FeedbackResponse>;
  askBeforeCloud(): boolean;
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
    const body = this.body(e);
    e.linksOff = !!body && res.result.verdict === "scam" && disableLinks(body, linksInBody(body), { moveHref: true }) > 0;
    if (body) this.underline(e, body);
    this.show(e, this.verdictView(e, { expanded: false, opinion: { status: "idle" } }));
  }

  private underline(e: Entry, body: HTMLElement) {
    if (e.result) underline(body, e.result.redFlags.map((f) => f.quote));
  }

  private verdictView(e: Entry, v: { expanded: boolean; opinion: OpinionState }): CardView {
    return { kind: "verdict", variant: "email", result: e.result as CheckResult, linksOff: e.linksOff, askBeforeCloud: this.deps.askBeforeCloud(), cloudEnabled: true, ...v };
  }

  private show(e: Entry, view: CardView, focus?: CardAction | "report-section") {
    const body = this.body(e);
    if (!body) return;
    if (!e.card) {
      e.card = new WarningCard(this.deps.doc, `gmail:${e.messageId}`, (a) => void this.act(e, a), "email");
      e.card.setLarge(this.large);
    }
    if (body.previousElementSibling !== e.card.host) body.before(e.card.host);
    e.view = { ...view, variant: "email" };
    e.card.render(e.view, focus);
  }

  private async act(e: Entry, action: CardAction) {
    const v = e.view;
    const body = this.body(e);
    if (!v || !e.result || !body) return;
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
    if (action === "less" || (action === "explain" && v.expanded)) {
      this.show(e, { ...v, expanded: false }, "explain");
      return;
    }
    if (action === "explain" || action === "report") {
      this.show(e, { ...v, expanded: true }, action === "report" ? "report-section" : undefined);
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
