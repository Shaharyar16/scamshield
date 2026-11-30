// Chat-list row markers (whatsapp-warning.md 2a): catch a scam before the chat is opened. Watches WhatsApp Web's
// chat list; when an UNREAD row's last-message preview changes, checks that one line on this laptop (rules, plus
// Gemini Nano in the offscreen document when it is free; never the cloud) and, on "Check first" or "Scam", puts a
// small calm marker inside the row. Opening the chat runs the full open-chat check (whatsappController.ts).
//
// Defensive by design: built without a probe of the real chat-list DOM. If nothing matches, it does nothing to the
// page, warns once in the console and tells the popup "chat list not recognised". Every entry point is wrapped so
// a failure here can never affect the open-chat checks.
//
// Privacy: preview text and the sender title live in memory only. Only a one-way hash marks a preview as "seen".
// The preview goes content script -> service worker -> offscreen document (all on this laptop). The sender title is
// only tested for "is it a raw phone number" here and never leaves the page.

import { analyzeHeuristics, labelsFor, rulesOnlyVerdict, type UiLang, type Verdict } from "@scamshield/core";
import { t } from "../i18n/strings.ts";
import type { PreviewCheckResponse } from "../lib/messages.ts";
import { findChatList, MARKER_TAG, rowInfo, whatsAppLoaded, type RowInfo } from "./chatListSelectors.ts";
import { messageId } from "./whatsappSelectors.ts";

/** Structure-only chat-list health for the popup. Counts only. */
export interface ListDiag {
  found: boolean;
  rows: number;
  marked: number;
}

export interface ChatListDeps {
  doc: Document;
  /** Rules + on-device check of one preview line (the service worker's "preview-check"). */
  check(text: string): Promise<PreviewCheckResponse>;
  /** A row got a Check first / Scam marker (once per preview): the existing background-alert hook. Verdict only. */
  onAlert?(verdict: "scam" | "suspicious"): void;
  onDiag?(d: ListDiag): void;
  /** Remote Config scam_keywords_extra, for the in-page rules fallback. */
  extraKeywords?(): string[];
  debounceMs?: number;
  /** With no recognisable list AND no sign of WhatsApp's own UI, report "not recognised" after this long anyway. */
  graceMs?: number;
  now?: () => number;
  /** Max previews waiting for a check; the oldest are dropped (and checked again on a later change). */
  queueCap?: number;
}

/**
 * The "unknown_sender" signal (a raw phone number, not a saved contact). Never enough on its own: a safe preview
 * stays safe. It lifts an already-suspicious preview one notch, to scam, and nothing further.
 */
export function withSenderSignal(v: Verdict, unknownSender: boolean): Verdict {
  return unknownSender && v === "suspicious" ? "scam" : v;
}

/** In-page rules only (no model), for when the service worker can't answer. */
export function rulesVerdict(text: string, extra: string[] = []): Verdict {
  const h = analyzeHeuristics(text, extra);
  return h.needsModel ? rulesOnlyVerdict(h, 0).verdict : "safe";
}

const MARKER_CSS = `
:host{all:initial;display:inline-flex;vertical-align:middle;max-width:100%;min-width:0;flex:0 0 auto;pointer-events:none;
  margin-inline-end:6px;color-scheme:light;user-select:none}
*{box-sizing:border-box;margin:0;padding:0}
.m{display:inline-flex;align-items:center;gap:6px;max-width:100%;min-width:0;padding:1px 8px 1px 5px;
  background:#FBEAEC;border:1px solid #F0C3C9;border-radius:4px 10px 10px 10px;
  font-family:'ScamShield Fira Sans','Fira Sans',system-ui,sans-serif;font-size:12px;font-weight:500;line-height:1.35;color:#1B2A35;white-space:nowrap}
.m.amber{background:#FDF3DC;border-color:#F1DDA8}
.stamp{flex:none;font-family:'ScamShield Bitter','Bitter',Georgia,serif;font-weight:900;font-size:10.5px;line-height:1.2;letter-spacing:.06em;
  text-transform:uppercase;color:#C4162A;border:1.5px solid currentColor;outline:1px solid currentColor;outline-offset:1.5px;border-radius:4px;
  padding:0 4px;transform:rotate(-4deg);mix-blend-mode:multiply}
.amber .stamp{color:#A86F00}
.txt{min-width:0;overflow:hidden;text-overflow:ellipsis}
:host([lang="ur"]) .m{font-family:'ScamShield Nastaliq','ScamShield Fira Sans','Fira Sans',system-ui,sans-serif;line-height:1.7}
:host([lang="ur"]) .stamp{font-family:'ScamShield Nastaliq','ScamShield Bitter','Bitter',Georgia,serif;letter-spacing:0;text-transform:none;font-weight:700;line-height:1.5}
:host([lang="ur"]) .m{border-radius:10px 4px 10px 10px;padding-top:3px}
/* 9.1c: Nastaliq ascenders (the stroke of گ / ک) rise ~6px above the line box and were cut by .txt's overflow:hidden.
   Padding grows the clip box; the equal negative margin keeps the layout (and the ellipsis) exactly where it was. */
:host([lang="ur"]) .txt{padding-block:7px 3px;margin-block:-7px -3px}
@media (forced-colors:active){.stamp{mix-blend-mode:normal;forced-color-adjust:none;color:CanvasText;background:Canvas}.m{border-color:CanvasText}}
`;

/** Narrower than this, a preview reads as a stray clipped glyph: the marker covers its room instead. */
export const MIN_PREVIEW_PX = 56;

/** One row's marker: its own element with a closed shadow root. Never takes clicks (pointer-events:none). */
export class RowMarker {
  readonly host: HTMLElement;
  private root: ShadowRoot;
  key = "";
  private shown = "";

  constructor(doc: Document) {
    this.host = doc.createElement(MARKER_TAG);
    this.host.setAttribute("data-ss-marker", "");
    this.host.setAttribute("role", "img");
    this.root = this.host.attachShadow({ mode: "closed" });
  }

  render(verdict: "scam" | "suspicious", lang: UiLang) {
    const sig = `${verdict}|${lang}`;
    if (sig === this.shown) return;
    this.shown = sig;
    const L = labelsFor(lang);
    // Visible: the stamp and a SHORT label (QA9 P1-4). The full sentence is for screen readers.
    const short = t(lang, verdict === "scam" ? "row.scam.short" : "row.check.short");
    const text = t(lang, verdict === "scam" ? "row.scam" : "row.check");
    const from = t(lang, "row.preview");
    this.host.setAttribute("lang", lang);
    this.host.setAttribute("dir", L.dir);
    this.host.setAttribute("data-verdict", verdict);
    this.host.setAttribute("aria-label", t(lang, "row.aria", { text, from }));
    this.host.setAttribute("title", t(lang, "row.aria", { text, from }));
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
    this.root.innerHTML = `<style>${MARKER_CSS}</style><span class="m${verdict === "suspicious" ? " amber" : ""}" aria-hidden="true">`
      + `<span class="stamp">${esc(L.verdictStamp(verdict))}</span><span class="txt">${esc(short)}</span></span>`;
  }

  /**
   * In a flex line (the usual case), lay the line out as ONE clean line (QA9 P1-4): the marker keeps its whole short
   * label, and the preview gets the rest. When the rest would be too narrow to read (a stray clipped glyph), the
   * marker takes the preview's whole room instead, so the preview is hidden behind it rather than cut to one letter.
   * It never takes room from the unread badge, time, icons or menu (they are measured and left alone), and only
   * our own host is styled: WhatsApp's nodes are never touched. No layout (hidden tab, tests): CSS max-width:100%.
   */
  fit(anchor: Element | null): void {
    const parent = this.host.parentElement;
    const win = parent?.ownerDocument.defaultView;
    const st = this.host.style;
    if (!parent || !win) return;
    const cs = win.getComputedStyle(parent);
    if (!/flex/.test(cs.display) || /column/.test(cs.flexDirection)) {
      st.removeProperty("max-width");
      st.removeProperty("min-width");
      return;
    }
    const px = (v: string) => Number.parseFloat(v) || 0;
    const width = parent.getBoundingClientRect().width - px(cs.paddingLeft) - px(cs.paddingRight) - px(cs.borderLeftWidth) - px(cs.borderRightWidth);
    if (width <= 0) return;
    let used = 0;
    let items = 0;
    for (const c of Array.from(parent.children)) {
      if (c === this.host) continue;
      const ccs = win.getComputedStyle(c);
      if (ccs.display === "none" || ccs.position === "absolute" || ccs.position === "fixed") continue;
      items++;
      if (c === anchor) continue; // the preview gives up its room
      // Sibling margins are left out on purpose (an auto margin would feed back); SLACK covers ordinary ones.
      used += c.getBoundingClientRect().width;
    }
    const SLACK = 6;
    // Room for marker + preview together.
    const room = Math.max(0, Math.floor(width - used - px(cs.columnGap) * items - px(win.getComputedStyle(this.host).marginInlineEnd) - SLACK));
    // The marker's natural width (stamp + short label), measured uncapped.
    st.removeProperty("min-width");
    st.maxWidth = "none";
    const natural = Math.ceil(this.host.getBoundingClientRect().width);
    if (natural <= 0) {
      st.maxWidth = `${room}px`;
      return;
    }
    if (room - natural < MIN_PREVIEW_PX) {
      // Too little left for the preview to read: the marker fills the line and the preview gets nothing.
      st.minWidth = `${room}px`;
      st.maxWidth = `${room}px`;
      // Whatever the line still hands the preview (the slack kept for margins) also goes to the marker, so not one
      // glyph is left. Same total width, so nothing else in the line moves.
      const left = anchor ? Math.floor(anchor.getBoundingClientRect().width) : 0;
      if (left > 0) st.minWidth = st.maxWidth = `${room + left}px`;
    } else st.maxWidth = `${room}px`;
  }

  /** For tests (the shadow root is closed). */
  _text(): string {
    return this.root.textContent ?? "";
  }
}

interface Pending {
  key: string;
  text: string;
  unknownSender: boolean;
}

export class ChatListWatcher {
  private enabled = false;
  private observer: MutationObserver | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private graceTimer: ReturnType<typeof setTimeout> | null = null;
  private startedAt = 0;
  /** Preview hash -> final verdict (after the sender signal). Memory only. */
  private results = new Map<string, Verdict>();
  private inFlight = new Set<string>();
  private queue: Pending[] = [];
  private busy = false;
  private markers = new Map<HTMLElement, RowMarker>();
  private rowKey = new WeakMap<HTMLElement, { sig: string; key: string }>();
  private alerted = new Set<string>();
  private lang: UiLang = "en";
  private lastDiag = "";
  private warnedMissing = false;
  private warnedError = false;
  /** Resolves when the current flush chain is idle (tests). */
  idle: Promise<void> = Promise.resolve();

  constructor(private deps: ChatListDeps) {}

  start(): void {
    if (this.enabled) return;
    try {
      this.enabled = true;
      this.startedAt = this.now();
      const win = this.deps.doc.defaultView as (Window & typeof globalThis) | null;
      const MO = win?.MutationObserver ?? MutationObserver;
      this.observer = new MO((records) => {
        // Changes inside the open chat or inside our own markers never matter here.
        if (records.every((r) => this.ignorable(r.target))) return;
        this.schedule();
      });
      this.observer.observe(this.deps.doc.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["aria-label", "title", "aria-selected", "data-icon"] });
      this.deps.doc.defaultView?.addEventListener("resize", this.onResize);
      this.schedule(0);
      // A page that never shows a list still gets its "not recognised" line.
      this.graceTimer = setTimeout(() => this.schedule(0), (this.deps.graceMs ?? 20_000) + 50);
    } catch (e) {
      this.fail(e);
    }
  }

  private readonly onResize = () => this.schedule();

  stop(): void {
    this.enabled = false;
    this.deps.doc.defaultView?.removeEventListener("resize", this.onResize);
    this.observer?.disconnect();
    this.observer = null;
    if (this.timer) clearTimeout(this.timer);
    if (this.graceTimer) clearTimeout(this.graceTimer);
    this.timer = this.graceTimer = null;
    this.queue = [];
    for (const row of [...this.markers.keys()]) this.unmark(row);
  }

  setLang(lang: UiLang): void {
    if (lang === this.lang) return;
    this.lang = lang;
    for (const m of this.markers.values()) {
      const v = m.host.getAttribute("data-verdict");
      if (v === "scam" || v === "suspicious") m.render(v, lang);
    }
  }

  /** For tests and the popup line. */
  diag(): ListDiag {
    const found = findChatList(this.deps.doc);
    return { found: !!found, rows: found?.rows.length ?? 0, marked: this.markers.size };
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  private ignorable(n: Node): boolean {
    const el = n.nodeType === 1 ? (n as Element) : n.parentElement;
    return !!el && (!!el.closest("#main") || !!el.closest(MARKER_TAG));
  }

  private schedule(ms = this.deps.debounceMs ?? 300) {
    if (!this.enabled) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.idle = this.idle.then(() => this.flush());
    }, ms);
  }

  /** Never throws: any failure leaves the page (and the open-chat checks) as they were. */
  async flush(): Promise<void> {
    if (!this.enabled) return;
    try {
      await this.scan();
    } catch (e) {
      this.fail(e);
    }
  }

  private fail(e: unknown) {
    if (this.warnedError) return;
    this.warnedError = true;
    console.warn("[ScamShield] Chat-list markers stopped after an error; checks in the open chat are not affected.", e instanceof Error ? e.message : String(e));
  }

  private async scan() {
    const doc = this.deps.doc;
    const found = findChatList(doc);
    if (!found) {
      for (const row of [...this.markers.keys()]) this.unmark(row);
      const loaded = whatsAppLoaded(doc) || this.now() - this.startedAt >= (this.deps.graceMs ?? 20_000);
      if (!loaded) return;
      if (!this.warnedMissing) {
        this.warnedMissing = true;
        console.warn("[ScamShield] WhatsApp chat list not recognised: no chat-list rows found. Row markers are off; checks in the open chat still run.");
      }
      this.reportDiag({ found: false, rows: 0, marked: 0 });
      return;
    }
    const rows = new Set(found.rows);
    for (const row of found.rows) {
      const info = rowInfo(row);
      if (!info.checkable) {
        // Read, open, or my own last message: no marker (the open chat's full check takes over).
        this.unmark(row);
        continue;
      }
      const key = await this.keyFor(row, info);
      if (!this.enabled) return;
      const v = this.results.get(key);
      if (v === undefined) {
        const m = this.markers.get(row);
        if (m && m.key !== key) this.unmark(row); // the preview changed: the old marker no longer applies
        this.enqueue({ key, text: info.preview, unknownSender: info.senderIsNumber });
        continue;
      }
      if (v === "safe") this.unmark(row);
      else this.mark(row, info, key, v);
    }
    // Rows that left the list (virtualised away, chat deleted).
    for (const row of [...this.markers.keys()]) if (!rows.has(row) || !row.isConnected) this.unmark(row);
    this.reportDiag({ found: true, rows: found.rows.length, marked: this.markers.size });
    void this.drain();
  }

  /** One-way id for a preview: sha256(sender + NUL + preview), first 16 hex. Neither is stored. */
  private async keyFor(row: HTMLElement, info: RowInfo): Promise<string> {
    const sig = `${info.sender}\u0000${info.preview}`;
    const cached = this.rowKey.get(row);
    if (cached?.sig === sig) return cached.key;
    const key = await messageId(info.sender, info.preview);
    this.rowKey.set(row, { sig, key });
    return key;
  }

  private mark(row: HTMLElement, info: RowInfo, key: string, v: "scam" | "suspicious") {
    const anchor = info.previewEl;
    if (!anchor?.parentElement) return;
    let m = this.markers.get(row);
    if (!m) {
      m = new RowMarker(this.deps.doc);
      this.markers.set(row, m);
    }
    m.key = key;
    m.render(v, this.lang);
    // Inline, just before the preview text, inside the preview's own line: it never overlaps WhatsApp's controls,
    // and the (ellipsised) preview simply gets less room.
    if (m.host.nextSibling !== anchor) anchor.parentElement.insertBefore(m.host, anchor);
    m.fit(anchor);
  }

  private unmark(row: HTMLElement) {
    const m = this.markers.get(row);
    if (!m) return;
    m.host.remove();
    this.markers.delete(row);
  }

  private enqueue(p: Pending) {
    if (this.inFlight.has(p.key) || this.queue.some((q) => q.key === p.key)) return;
    this.queue.unshift(p); // newest first
    const cap = this.deps.queueCap ?? 10;
    if (this.queue.length > cap) this.queue.splice(cap);
  }

  private async drain() {
    if (this.busy) return;
    this.busy = true;
    try {
      for (let p = this.queue.shift(); p && this.enabled; p = this.queue.shift()) await this.process(p);
    } finally {
      this.busy = false;
    }
  }

  private async process(p: Pending) {
    this.inFlight.add(p.key);
    let verdict: Verdict | null;
    try {
      const res = await this.deps.check(p.text);
      verdict = res.ok ? res.verdict : res.error === "site_disabled" ? null : rulesVerdict(p.text, this.deps.extraKeywords?.() ?? []);
    } catch {
      // The service worker is gone (extension reloaded): the page's own rules still work.
      verdict = rulesVerdict(p.text, this.deps.extraKeywords?.() ?? []);
    } finally {
      this.inFlight.delete(p.key);
    }
    if (!this.enabled || verdict === null) return;
    const final = withSenderSignal(verdict, p.unknownSender);
    this.results.set(p.key, final);
    while (this.results.size > 500) this.results.delete(this.results.keys().next().value as string);
    if (final !== "safe" && !this.alerted.has(p.key)) {
      this.alerted.add(p.key);
      try {
        this.deps.onAlert?.(final);
      } catch {
        /* never break the list */
      }
    }
    this.schedule(0);
  }

  private reportDiag(d: ListDiag) {
    const key = JSON.stringify(d);
    if (key === this.lastDiag) return;
    this.lastDiag = key;
    try {
      this.deps.onDiag?.(d);
    } catch {
      /* diagnostics never break anything */
    }
  }
}
