// Every WhatsApp Web DOM assumption lives here. Ordered fallbacks; only ids, roles, aria-* and data-* attributes
// (plus WhatsApp's long-lived semantic `selectable-text` class as a last resort for text). Never obfuscated class names.
//
// Incoming vs outgoing (P0, 2026-11-29: WhatsApp dropped the "false_/true_" data-id prefix). In this order:
//   (a) legacy data-id "false_<chat>_<id>" = incoming, "true_…" = outgoing, when present;
//   (b) a [data-icon="tail-in"] inside the message = incoming, "tail-out" = outgoing (first bubble of a group);
//   (c) no tail (a follow-on bubble) = the side of the nearest PREVIOUS message in #main that has (a) or (b);
//   (d) geometry: the bubble's box left of #main's centre = incoming (mirrored when the page is dir="rtl").
// Only messages with a [data-pre-plain-text] text container are ever checked.
// NEEDS HUMAN: verify on a real logged-in WhatsApp Web session.

export const PANEL_SELECTORS = ["#main", '[data-testid="conversation-panel-wrapper"]', '[role="application"]'] as const;
/** Message containers carry data-id: legacy "<fromMe>_<chatId>_<msgId>", now often a bare message id. */
export const MESSAGE_SELECTOR = "[data-id]";
export const TEXT_CONTAINER_SELECTOR = "[data-pre-plain-text]";
export const QUOTED_SELECTOR = '[aria-label*="Quoted" i], [aria-label*="quoted" i]';
export const TEXT_FALLBACK_SELECTOR = ".selectable-text";
export const TAIL_IN_SELECTOR = '[data-icon="tail-in"], [data-icon^="tail-in-"]';
export const TAIL_OUT_SELECTOR = '[data-icon="tail-out"], [data-icon^="tail-out-"]';

export type Side = "in" | "out";
/** Which rule decided a message's side (for the structure-only diagnostics). */
export type SideRule = "legacy" | "tail" | "inherit" | "geometry";

const lastLogged = new Map<string, string>();
/** Dev builds: log which selector matched, once per change. */
function devLog(what: string, matched: string) {
  if (import.meta.env?.MODE !== "development" || lastLogged.get(what) === matched) return;
  lastLogged.set(what, matched);
  console.debug(`[ScamShield] ${what} matched ${matched}`);
}

/** The open conversation panel, or null when no chat is open. */
export function findPanel(root: ParentNode): HTMLElement | null {
  for (const sel of PANEL_SELECTORS) {
    const el = root.querySelector<HTMLElement>(sel);
    if (el) {
      devLog("panel", sel);
      return el;
    }
  }
  return null;
}

/** All message containers under `root` (including root itself). */
export function messageElements(root: ParentNode | Element): HTMLElement[] {
  const found = Array.from(root.querySelectorAll<HTMLElement>(MESSAGE_SELECTOR));
  if (root instanceof Element && root.matches(MESSAGE_SELECTOR)) found.unshift(root as HTMLElement);
  // Skip nested [data-id] elements (e.g. a quoted message inside a message): keep the outermost.
  return found.filter((el) => !el.parentElement?.closest(MESSAGE_SELECTOR));
}

export const dataIdOf = (msg: Element): string => msg.getAttribute("data-id") ?? "";

/** (a) The legacy "false_/true_" data-id prefix, or null for a bare message id. */
export function legacySide(msg: Element): Side | null {
  const d = dataIdOf(msg);
  if (d.startsWith("false_")) return "in";
  if (d.startsWith("true_")) return "out";
  return null;
}

/** (b) The bubble's own tail icon (not one inside a nested/quoted message), or null for a follow-on bubble. */
export function tailSide(msg: Element): Side | null {
  const own = (sel: string) => Array.from(msg.querySelectorAll(sel)).some((i) => i.parentElement?.closest(MESSAGE_SELECTOR) === msg);
  const tin = own(TAIL_IN_SELECTOR);
  const tout = own(TAIL_OUT_SELECTOR);
  if (tin === tout) return null; // none, or (oddly) both: let the next rule decide
  return tin ? "in" : "out";
}

/** True when WhatsApp's own UI runs right-to-left (Urdu / Arabic interface): incoming bubbles sit on the right. */
export function pageIsRtl(doc: Document): boolean {
  const dir = (el: Element | null | undefined) => (el?.getAttribute("dir") ?? "").toLowerCase();
  return dir(doc.documentElement) === "rtl" || dir(doc.body) === "rtl";
}

/**
 * Line the card up with the bubble (real WhatsApp, 2026-11-30: the card's left edge was cut off in a group chat).
 * Measures, so it doesn't depend on WhatsApp's layout classes: the card's start edge goes to the bubble's start edge
 * (the text container minus the bubble's padding), never outside the chat panel, and its width never past the panel.
 * No layout (hidden tab, jsdom): does nothing.
 */
export function alignCardToBubble(host: HTMLElement, msg: Element, panel: Element | null, rtl: boolean): void {
  const text = msg.querySelector(TEXT_CONTAINER_SELECTOR) ?? msg;
  const box = text.getBoundingClientRect();
  const pane = (panel ?? msg.ownerDocument.body).getBoundingClientRect();
  if (box.width <= 0 || pane.width <= 0) return;
  host.style.marginLeft = "";
  host.style.marginRight = "";
  host.style.maxWidth = "";
  const own = host.getBoundingClientRect();
  if (own.width <= 0) return;
  const PAD = 8;
  if (!rtl) {
    const target = Math.max(pane.left + PAD, box.left - PAD);
    const shift = Math.round(target - own.left);
    if (shift !== 0) host.style.marginLeft = `${shift}px`;
    host.style.maxWidth = `${Math.max(240, Math.round(pane.right - PAD - target))}px`;
  } else {
    const target = Math.min(pane.right - PAD, box.right + PAD);
    const shift = Math.round(own.right - target);
    if (shift !== 0) host.style.marginRight = `${shift}px`;
    host.style.maxWidth = `${Math.max(240, Math.round(target - pane.left - PAD))}px`;
  }
}

/** (d) Geometry: the bubble's box vs the panel's centre. null when there is no layout (hidden tab, jsdom). */
export function geometrySide(msg: Element, panel: Element, rtl: boolean): Side | null {
  const box = (msg.querySelector(TEXT_CONTAINER_SELECTOR) ?? msg).getBoundingClientRect();
  const p = panel.getBoundingClientRect();
  if (box.width <= 0 || p.width <= 0) return null;
  const left = box.left - p.left;
  const right = p.right - box.right;
  if (Math.abs(left - right) < 2) return null; // centred: can't tell
  const onLeft = left < right;
  return onLeft !== rtl ? "in" : "out";
}

export interface Classified {
  el: HTMLElement;
  side: Side | null;
  rule: SideRule | null;
}

/** Sides of `all` (message elements in DOM order) using rules (a)–(d). */
export function classify(all: HTMLElement[], panel: Element | null, doc: Document = (panel ?? all[0])?.ownerDocument ?? document): Classified[] {
  const rtl = pageIsRtl(doc);
  let last: Side | null = null;
  return all.map((el): Classified => {
    const legacy = legacySide(el);
    if (legacy) return { el, side: (last = legacy), rule: "legacy" };
    const tail = tailSide(el);
    if (tail) return { el, side: (last = tail), rule: "tail" };
    if (last) return { el, side: last, rule: "inherit" };
    const geo = panel ? geometrySide(el, panel, rtl) : null;
    return { el, side: geo, rule: geo ? "geometry" : null };
  });
}

/** Incoming per rules (a)–(d), judged against the whole open chat (follow-on bubbles need their neighbours). */
export function isIncoming(msg: HTMLElement, panel: Element | null = msg.closest(PANEL_SELECTORS.join(","))): boolean {
  const all = panel ? messageElements(panel) : [msg];
  return classify(all, panel).find((c) => c.el === msg)?.side === "in";
}

const inQuote = (el: Element, stop: Element) => {
  const q = el.closest(QUOTED_SELECTOR);
  return !!q && stop.contains(q);
};

/** The message has WhatsApp's [data-pre-plain-text] text container (outside a quoted reply). */
export function hasPrePlainText(msg: Element): boolean {
  return Array.from(msg.querySelectorAll(TEXT_CONTAINER_SELECTOR)).some((c) => !inQuote(c, msg));
}

/**
 * The element holding the message's own text: the outermost `[dir]` inside the `[data-pre-plain-text]`
 * container, outside any quoted-reply block. Fallback `.selectable-text`. Never the data-pre-plain-text value
 * itself (it holds the sender's number and the time).
 */
export function textElement(msg: Element): HTMLElement | null {
  const containers = msg.querySelectorAll<HTMLElement>(TEXT_CONTAINER_SELECTOR);
  for (const c of Array.from(containers)) {
    if (inQuote(c, msg)) continue;
    const dirs = Array.from(c.querySelectorAll<HTMLElement>("[dir]")).filter((d) => !inQuote(d, msg));
    const outer = dirs.find((d) => !dirs.some((o) => o !== d && o.contains(d)));
    if (outer) {
      devLog("text", `${TEXT_CONTAINER_SELECTOR} [dir]`);
      return outer;
    }
  }
  // Next: the [data-pre-plain-text] container itself (attribute-based, no class names), outside quotes.
  const own = Array.from(containers).find((c) => !inQuote(c, msg) && (c.textContent ?? "").trim());
  if (own) {
    devLog("text", TEXT_CONTAINER_SELECTOR);
    return own;
  }
  // Last resort only: WhatsApp's long-lived `selectable-text` class (QA1-P2-26). Warn once so a layout change shows up.
  const fb = Array.from(msg.querySelectorAll<HTMLElement>(TEXT_FALLBACK_SELECTOR)).find((d) => !inQuote(d, msg));
  if (fb) {
    devLog("text", TEXT_FALLBACK_SELECTOR);
    if (!warnedFallback) {
      warnedFallback = true;
      console.warn("[ScamShield] WhatsApp text found only through the .selectable-text fallback; the page layout may have changed.");
    }
  }
  return fb ?? null;
}
let warnedFallback = false;

/** The message's own text (trimmed), or "" for media-only messages. */
export function messageText(msg: Element): string {
  return (textElement(msg)?.textContent ?? "").replace(/\s+/g, " ").trim();
}

export function linksIn(msg: Element): HTMLAnchorElement[] {
  const t = textElement(msg);
  return t ? Array.from(t.querySelectorAll<HTMLAnchorElement>("a[href]")) : [];
}

export interface IncomingMessage {
  el: HTMLElement;
  dataId: string;
  text: string;
}

/** Incoming text messages under `root`, in document order. Outgoing, unclassifiable and media-only messages are skipped. */
export function extractIncoming(root: ParentNode | Element): IncomingMessage[] {
  const doc = root instanceof Document ? root : ((root as Node).ownerDocument ?? document);
  const panel = root instanceof Element && root.matches(PANEL_SELECTORS.join(",")) ? root : findPanel(doc);
  return classify(messageElements(root), panel, doc)
    .filter((c) => c.side === "in" && hasPrePlainText(c.el))
    .map(({ el }) => ({ el, dataId: dataIdOf(el), text: messageText(el) }))
    .filter((m) => m.text.length > 0);
}

// ---------- when a chat opens: unread divider, or "the last few minutes" ----------

const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩";
const PERSIAN_URDU = "۰۱۲۳۴۵۶۷۸۹";
/** Urdu / Arabic digits to 0-9. */
const latinDigits = (s: string) =>
  s.replace(/[٠-٩۰-۹]/g, (d) => {
    const i = ARABIC_INDIC.indexOf(d);
    return String(i >= 0 ? i : PERSIAN_URDU.indexOf(d));
  });

/** "3 unread messages" (en), Urdu "3 بغیر پڑھے پیغامات" / "غیر پڑھے" / "غیر مقروء", Arabic "غير مقروءة". */
export function isUnreadDividerText(raw: string): boolean {
  const s = latinDigits(raw).replace(/\s+/g, " ").trim();
  if (!s || s.length > 60 || !/\d/.test(s)) return false;
  if (/\bunread\b/i.test(s)) return true;
  return /پیغام|پيغام|رسائل|رسالة/.test(s) && /پڑھ|مقروء/.test(s);
}

/**
 * WhatsApp's "N unread messages" divider in the open chat (structure-agnostic: by its text or aria-label, never
 * inside a message's own text). The deepest, last match wins.
 */
export function findUnreadDivider(panel: Element): Element | null {
  let found: Element | null = null;
  const walker = panel.ownerDocument.createTreeWalker(panel, 1 /* NodeFilter.SHOW_ELEMENT */);
  for (let n = walker.nextNode() as Element | null; n; n = walker.nextNode() as Element | null) {
    if (n.closest(TEXT_CONTAINER_SELECTOR) || n.tagName.toLowerCase() === "scamshield-card") continue;
    const label = n.getAttribute("aria-label") ?? "";
    const text = n.textContent ?? "";
    if ((label && isUnreadDividerText(label)) || (text.length <= 60 && isUnreadDividerText(text))) found = n;
  }
  return found;
}

/** `el` comes after `divider` in document order (and isn't inside it). */
export const isAfter = (divider: Node, el: Node): boolean => !!(divider.compareDocumentPosition(el) & 4) && !divider.contains(el);

/** The raw data-pre-plain-text value ("[10:41, 29/11/2026] Sender: "). Read only for its time; never stored or sent. */
const preText = (msg: Element): string => {
  const c = Array.from(msg.querySelectorAll(TEXT_CONTAINER_SELECTOR)).find((x) => !inQuote(x, msg));
  return c?.getAttribute("data-pre-plain-text") ?? "";
};

/**
 * When the message was sent, from the "[time, date]" part of data-pre-plain-text: the candidate closest to `now`
 * (12/24-hour, d/m or m/d dates all tried; no date = today or yesterday), or null when there is no readable time.
 */
export function sentAt(pre: string, now: number): number | null {
  const head = /^\s*\[([^\]]+)\]/.exec(latinDigits(pre))?.[1];
  if (!head) return null;
  const tm = /(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?\s*(?:([ap])\.?\s*m\.?)?/i.exec(head);
  if (!tm) return null;
  const h = Number(tm[1]);
  const min = Number(tm[2]);
  if (h > 23 || min > 59) return null;
  const ampm = tm[3]?.toLowerCase();
  const hours = ampm === "p" ? [(h % 12) + 12] : ampm === "a" ? [h % 12] : h <= 12 ? [h, (h + 12) % 24] : [h];
  const rest = `${head.slice(0, tm.index)} ${head.slice(tm.index + tm[0].length)}`;
  const nums = (rest.match(/\d+/g) ?? []).map(Number);
  const today = new Date(now);
  const days: { y: number; m: number; d: number }[] = [];
  if (nums.length >= 3) {
    const yi = nums.findIndex((n) => n >= 1000);
    const yIdx = yi >= 0 ? yi : 2;
    const y = nums[yIdx] < 100 ? 2000 + nums[yIdx] : nums[yIdx];
    const [a, b] = nums.filter((_, i) => i !== yIdx);
    for (const [d, m] of [[a, b], [b, a]]) if (m >= 1 && m <= 12 && d >= 1 && d <= 31) days.push({ y, m: m - 1, d });
  }
  if (!days.length) {
    for (const back of [0, 1]) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - back);
      days.push({ y: d.getFullYear(), m: d.getMonth(), d: d.getDate() });
    }
  }
  let best: number | null = null;
  for (const day of days) {
    for (const hh of hours) {
      const t = new Date(day.y, day.m, day.d, hh, min).getTime();
      if (best === null || Math.abs(now - t) < Math.abs(now - best)) best = t;
    }
  }
  return best;
}

export const RECENT_MS = 10 * 60_000;
/** Sent less than 10 minutes ago (a little clock skew into the future is allowed). */
export function isRecent(msg: Element, now: number, maxAgeMs = RECENT_MS): boolean {
  const t = sentAt(preText(msg), now);
  if (t === null) return false;
  const age = now - t;
  return age >= -2 * 60_000 && age <= maxAgeMs;
}

/**
 * Which incoming messages to check when a chat opens: the ones after WhatsApp's unread divider (at most `limit`),
 * or, with no divider, those of the last `recentCount` incoming messages that are under 10 minutes old.
 */
export function initialPicks(incoming: HTMLElement[], panel: Element, now: number, opts: { limit?: number; recentCount?: number } = {}): HTMLElement[] {
  const divider = findUnreadDivider(panel);
  if (divider) return incoming.filter((el) => isAfter(divider, el)).slice(-(opts.limit ?? 10));
  return incoming.slice(-(opts.recentCount ?? 3)).filter((el) => isRecent(el, now));
}

/** One-way id for a message: sha256(dataId + NUL + text), first 16 hex chars. The data-id itself is never stored. */
export async function messageId(dataId: string, text: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${dataId}\u0000${text}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest).slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
}
