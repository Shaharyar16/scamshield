// Gmail watcher (gmail.md): checks each OPENED email once (by data-message-id), shows the email card above the
// body for scam / suspicious results, and disables links in scams. Chrome APIs are injected (testable).

import type { CheckResult, UiLang } from "@scamshield/core";
import { errorCode, type CheckLateResponse, type CheckResponse, type ExplainResponse, type FeedbackResponse } from "../lib/messages.ts";
import { WarningCard, type CardAction, type CardFocus, type CardView, type OpinionState } from "./card.ts";
import { isReportAction, runReportAction, type ReportDeps } from "./reportFlow.ts";
import { askFamilyText, copyText, type AskFamilyDeps } from "./askFamily.ts";
import { accountEmail, findBody, linksInBody, openedEmails, SEL } from "./gmailSelectors.ts";
import { clearUnderline, underline } from "./highlights.ts";
import { disableLinks, restoreLinks, setDisabledLinkLang } from "./links.ts";
import { linksToDisable, withoutLowRiskLinkFlags, withQuickFlags } from "./verdictLinks.ts";
import { PendingLinkGuard, gateVerdict, quickScam } from "./quickLook.ts";

export interface GmailDeps extends Partial<ReportDeps>, AskFamilyDeps {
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
  /** Opened and not yet answered by the check: links ask before opening (QA2-P1-01). */
  pending: boolean;
  /** Stage 0 already said scam: shown at once while the check runs. */
  quick?: CheckResult;
  /** Gemini Nano didn't answer in time (QA2-P1-02). */
  timedOut?: boolean;
  /** Timed out, but Gemini Nano is still working on it: the card upgrades when it answers (QA3-P0-01). */
  late?: boolean;
}

export class GmailController {
  private entries = new Map<string, Entry>();
  private observer: MutationObserver | null = null;
  private queue: Entry[] = [];
  private busy = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private enabled = false;

  private large = false;
  private lang: UiLang = "en";

  private linkGuard: PendingLinkGuard;

  constructor(private deps: GmailDeps) {
    this.linkGuard = new PendingLinkGuard(deps.doc, (a) => this.isPendingLink(a), deps.openUrl);
  }

  private isPendingLink(a: HTMLAnchorElement): boolean {
    for (const e of this.entries.values()) if (e.pending && this.body(e)?.contains(a)) return true;
    return false;
  }

  start(): void {
    if (this.enabled) return;
    this.enabled = true;
    const win = this.deps.doc.defaultView as (Window & typeof globalThis) | null;
    const MO = win?.MutationObserver ?? MutationObserver;
    this.observer = new MO(() => this.schedule());
    this.observer.observe(this.deps.doc.body, { childList: true, subtree: true });
    this.linkGuard.start();
    this.schedule(0);
  }

  /** Site turned off: stop reading and remove every card and link change we made. */
  stop(): void {
    this.enabled = false;
    this.observer?.disconnect();
    this.observer = null;
    this.queue = [];
    this.linkGuard.stop();
    if (this.timer) clearTimeout(this.timer);
    for (const e of this.entries.values()) {
      e.pending = false;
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
        e = { messageId: m.messageId, text: m.text, linksOff: false, lastAsked: false, pending: true };
        this.entries.set(m.messageId, e);
        this.quickLook(e);
        this.queue.push(e);
        continue;
      }
      // Re-attach after Gmail re-rendered the message (no second check).
      if (e.card && m.body.previousElementSibling !== e.card.host) {
        if (e.view?.kind === "verdict") {
          if (e.linksOff && e.result) disableLinks(m.body, linksToDisable(e.result.verdict, linksInBody(m.body)), { moveHref: true });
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

  /** Stage 0 in the page, as soon as the email is opened: a clear scam loses its links before the model answers. */
  private quickLook(e: Entry) {
    const q = quickScam(e.text, this.deps.extraKeywords?.() ?? []);
    const body = this.body(e);
    if (!q || !body) return;
    e.quick = withoutLowRiskLinkFlags(q);
    e.result = e.quick;
    e.linksOff = disableLinks(body, linksToDisable("scam", linksInBody(body)), { moveHref: true }) > 0;
    this.underline(e, body);
    this.show(e, this.verdictView(e, { expanded: false, opinion: { status: "idle" } }));
  }

  private async process(e: Entry) {
    const pending = e.quick ? undefined : setTimeout(() => this.show(e, { kind: "checking" }), this.deps.checkingDelayMs ?? 800);
    let res: CheckResponse;
    try {
      res = await this.deps.check(`gmail:${e.messageId}`, e.text);
    } catch (err) {
      res = { ok: false, error: String(err) };
    }
    clearTimeout(pending);
    const late = res.ok && !!res.late && !!this.deps.checkLate;
    this.apply(e, res, late);
    if (late) void this.awaitLate(e);
  }

  /** Gemini Nano answered after the timeout: upgrade the card instead of dropping the answer (QA3-P0-01). */
  private async awaitLate(e: Entry) {
    let res: CheckLateResponse;
    try {
      res = await (this.deps.checkLate as (id: string) => Promise<CheckLateResponse>)(`gmail:${e.messageId}`);
    } catch (err) {
      res = { ok: false, error: String(err) };
    }
    if (!e.late) return;
    e.late = false;
    if (e.view?.kind === "not-scam") {
      e.pending = false;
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
    this.apply(e, res, false);
  }

  private apply(e: Entry, res: CheckResponse | CheckLateResponse, late: boolean) {
    e.pending = late;
    e.late = late;
    const body = this.body(e);
    const prev = e.view?.kind === "verdict" ? e.view : null;
    if (!res.ok) {
      if (e.quick && prev) this.show(e, { ...prev, pending: false });
      else this.removeCard(e);
      return;
    }
    const timedOut = "timedOut" in res && !!res.timedOut;
    // Never a card without a real risk signal (gateVerdict, quickLook.ts).
    res = { ...res, result: gateVerdict(res.result, e.text, this.deps.extraKeywords?.() ?? []) };
    if (res.result.verdict === "safe") {
      if (body) {
        this.settleLinks(e, body, res.result);
        clearUnderline(body);
      }
      e.result = res.result;
      this.removeCard(e);
      return;
    }
    e.result = withoutLowRiskLinkFlags(withQuickFlags(res.result, e.quick));
    e.askFirst = res.askFirst;
    e.cloudPreview = res.cloudPreview;
    e.timedOut = timedOut && !late;
    if (body) {
      this.settleLinks(e, body, res.result);
      clearUnderline(body);
      this.underline(e, body);
    }
    const keep = prev && !late ? { ...(prev.report ? { report: prev.report } : {}) } : {};
    this.show(e, { ...this.verdictView(e, { expanded: prev?.expanded ?? false, opinion: prev && prev.opinion.status !== "idle" ? prev.opinion : { status: "idle" } }), ...keep });
  }

  /** As in WhatsApp: high-risk links stay off whatever the verdict (QA3-P1-01). */
  private settleLinks(e: Entry, body: HTMLElement, r: CheckResult) {
    if (r.verdict === "scam") {
      if (!e.linksOff) e.linksOff = disableLinks(body, linksToDisable("scam", linksInBody(body)), { moveHref: true }) > 0;
      return;
    }
    if (!e.linksOff) return;
    restoreLinks(body);
    e.linksOff = disableLinks(body, linksToDisable(r.verdict, linksInBody(body)), { moveHref: true }) > 0;
  }

  private removeCard(e: Entry) {
    e.card?.host.remove();
    e.card = undefined;
    e.view = undefined;
  }

  private underline(e: Entry, body: HTMLElement) {
    if (e.result) underline(body, e.result.redFlags.map((f) => f.quote));
  }

  private verdictView(e: Entry, v: { expanded: boolean; opinion: OpinionState }): CardView {
    return {
      kind: "verdict", variant: "email", result: e.result as CheckResult, linksOff: e.linksOff,
      askBeforeCloud: !!e.askFirst || this.deps.askBeforeCloud(), cloudPreview: e.cloudPreview, cloudEnabled: true,
      reportable: this.reportable(), pending: e.pending && (!!e.quick || !!e.late), timedOut: e.timedOut,
      askFamily: { copied: false }, ...v,
    };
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
      e.card.setLang(this.lang);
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
      if (e.linksOff && e.result) disableLinks(body, linksToDisable(e.result.verdict, linksInBody(body)), { moveHref: true });
      this.underline(e, body);
      this.show(e, this.verdictView(e, { expanded: false, opinion: { status: "idle" } }), "explain");
      await this.deps.feedback(`gmail:${e.messageId}`, false).catch(() => undefined);
      return;
    }
    if (v.kind !== "verdict") return;
    if (action === "ask-family") {
      // ask-family.md: masked text only (built offscreen, or here as a fallback), copied from this click.
      if (v.pending) return;
      const text = await askFamilyText({ id: `gmail:${e.messageId}`, text: e.text, result: e.result, lang: this.lang }, this.deps);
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
      if (v.pending) return;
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
      res = await this.deps.explain(`gmail:${e.messageId}`, userAsked);
    } catch (err) {
      res = { ok: false, error: String(err) };
    }
    const now = cur();
    if (!now) return;
    this.show(e, { ...now, opinion: res.ok ? { status: "ready", opinion: res.opinion } : { status: "error", code: errorCode(res.error) } });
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
  _entry(messageId: string) {
    return this.entries.get(messageId);
  }
}
