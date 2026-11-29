// Every WhatsApp Web CHAT-LIST DOM assumption lives here (whatsapp-warning.md 2a). Built WITHOUT a probe of the
// real chat list, so every rule is an ordered fallback over ids, roles, aria-* and data-* attributes only. Never
// obfuscated class names. When nothing matches, the watcher does nothing and the popup says "not recognised".
// NEEDS HUMAN: verify on a real logged-in WhatsApp Web session (English and Urdu UI).
//
// What is read from a row, in memory only: the chat title (only to tell a raw phone number from a saved contact),
// the last-message preview text (checked on this laptop, never stored, never sent to the cloud), whether it has an
// unread badge, and whether the preview is my own message (ticks, "You:" prefix, draft).

/** The chat list container, in this order. */
export const LIST_ROOT_SELECTORS = ["#pane-side"] as const;
/** Inside the left side panel (#side), when #pane-side is missing. */
export const SIDE_PANEL_SELECTORS = ["#side"] as const;
export const SIDE_LIST_SELECTORS = ['[aria-label][role="grid"]', '[role="listbox"]', '[role="list"]'] as const;
/** Last resort, anywhere on the page. */
export const TESTID_LIST_SELECTORS = ['[data-testid="chat-list"]'] as const;
/** Chat rows inside the list, in this order (the first selector that matches anything wins; outermost only). */
export const ROW_SELECTORS = ['[role="row"]', '[role="listitem"]', '[role="option"]', '[data-testid="cell-frame-container"]'] as const;

/** Our own marker host (never read back as WhatsApp content). */
export const MARKER_TAG = "scamshield-row-marker";

/** "3 unread messages", Urdu "3 نہ پڑھے گئے پیغامات" / "ان پڑھ" / "بغیر پڑھے" / "غیر پڑھے", Arabic "غير مقروءة". */
export const UNREAD_LABEL = /unread|نہ\s*پڑھ|ان\s*پڑھ|بغیر\s*پڑھ|غیر\s*پڑھ|غير\s*مقروء/i;
/** My own last message: delivery ticks or the clock icon in the preview line. */
export const OUTGOING_ICON_SELECTOR = '[data-icon^="msg-dblcheck"], [data-icon^="msg-check"], [data-icon^="msg-time"], [data-icon^="status-"]';
/** "You: …", "آپ: …", or a draft I haven't sent. */
const OWN_PREFIX = /^\s*(?:you|draft|آپ|ڈرافٹ|مسودہ)\s*[:：]/i;
/** A sender title that is a raw phone number (not a saved contact). */
export const RAW_NUMBER = /^\+?[\d\s()-]{7,}$/;
/** Time / date / day words in the title line ("10:42", "29/11/2026", "Yesterday", "کل"). */
const TIME_LIKE = /^(?:\d{1,2}[:.]\d{2}(?:\s*[ap]\.?\s*m\.?)?|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|yesterday|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday|کل|آج|گزشتہ کل)$/i;

const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩";
const PERSIAN_URDU = "۰۱۲۳۴۵۶۷۸۹";
export const latinDigits = (s: string): string =>
  s.replace(/[٠-٩۰-۹]/g, (d) => {
    const i = ARABIC_INDIC.indexOf(d);
    return String(i >= 0 ? i : PERSIAN_URDU.indexOf(d));
  });

const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const inMarker = (el: Element) => !!el.closest(MARKER_TAG);

export interface FoundList {
  list: HTMLElement;
  /** Which rule matched (structure only; for dev logs and tests). */
  via: string;
  rows: HTMLElement[];
}

/** Rows inside `list`: the first ROW_SELECTOR with matches, outermost matches only. Never inside the open chat. */
export function chatRows(list: Element): HTMLElement[] {
  for (const sel of ROW_SELECTORS) {
    const all = Array.from(list.querySelectorAll<HTMLElement>(sel)).filter((r) => !r.closest("#main") && !inMarker(r));
    const outer = all.filter((r) => !all.some((o) => o !== r && o.contains(r)));
    if (outer.length) return outer;
  }
  return [];
}

/** The chat list and its rows, or null when nothing recognisable is on the page. A list with no rows doesn't count. */
export function findChatList(doc: Document): FoundList | null {
  const tryList = (list: HTMLElement | null, via: string): FoundList | null => {
    if (!list || list.closest("#main")) return null;
    const rows = chatRows(list);
    return rows.length ? { list, via, rows } : null;
  };
  for (const sel of LIST_ROOT_SELECTORS) {
    const hit = tryList(doc.querySelector<HTMLElement>(sel), sel);
    if (hit) return hit;
  }
  for (const side of SIDE_PANEL_SELECTORS) {
    const panel = doc.querySelector<HTMLElement>(side);
    if (!panel) continue;
    for (const sel of SIDE_LIST_SELECTORS) {
      for (const el of Array.from(panel.querySelectorAll<HTMLElement>(sel))) {
        const hit = tryList(el, `${side} ${sel}`);
        if (hit) return hit;
      }
    }
  }
  for (const sel of TESTID_LIST_SELECTORS) {
    const hit = tryList(doc.querySelector<HTMLElement>(sel), sel);
    if (hit) return hit;
  }
  return null;
}

/** Signs that WhatsApp Web has finished loading its main UI (so "no list" really means "not recognised"). */
export function whatsAppLoaded(doc: Document): boolean {
  return !!doc.querySelector('#side, #main, [data-testid="conversation-panel-wrapper"], [data-testid="chat-list"]');
}

/** The chat title: the first span[title] in the row (its title attribute, else its text). */
export function titleElement(row: Element): HTMLElement | null {
  return Array.from(row.querySelectorAll<HTMLElement>("span[title]")).find((s) => !inMarker(s)) ?? null;
}
export function senderOf(row: Element): string {
  const t = titleElement(row);
  return t ? norm(t.getAttribute("title") || t.textContent) : "";
}
export const isRawNumber = (sender: string): boolean => RAW_NUMBER.test(latinDigits(sender).trim());

/** `el` or an ancestor up to (not including) `row` matches `sel`. */
function withinRow(el: Element, row: Element, sel: string): boolean {
  for (let n: Element | null = el; n && n !== row; n = n.parentElement) if (n.matches(sel)) return true;
  return false;
}

const isBadgeText =(s: string) => /^\d{1,3}\+?$/.test(latinDigits(norm(s)));

/** Unread state: an aria-label like "3 unread messages" (en / ur), else a numeric badge next to an icon. */
export function unreadOf(row: Element): { unread: boolean; count: number | null } {
  const title = titleElement(row);
  for (const el of Array.from(row.querySelectorAll<HTMLElement>("[aria-label]"))) {
    if (inMarker(el) || (title && (el.contains(title) || title.contains(el)))) continue;
    const label = el.getAttribute("aria-label") ?? "";
    // A badge is small: its own text is a count or nothing (a dot). Longer text is content, not a badge.
    if (!UNREAD_LABEL.test(label) || norm(el.textContent).length > 6) continue;
    const n = /\d+/.exec(latinDigits(label))?.[0] ?? (isBadgeText(el.textContent ?? "") ? latinDigits(norm(el.textContent)) : undefined);
    return { unread: true, count: n !== undefined ? Number.parseInt(n, 10) : null };
  }
  // Fallback: a bare numeric span (no title / dir, so not a name or the preview) in the same block as a [data-icon].
  for (const span of Array.from(row.querySelectorAll<HTMLElement>("span"))) {
    if (inMarker(span) || withinRow(span, row, "[title], [dir]")) continue;
    if (span.children.length > 0 || !isBadgeText(span.textContent ?? "")) continue;
    let up: Element | null = span.parentElement;
    for (let i = 0; i < 3 && up && up !== row; i++, up = up.parentElement) {
      if (up.querySelector("[data-icon]")) return { unread: true, count: Number.parseInt(latinDigits(norm(span.textContent)), 10) };
    }
  }
  return { unread: false, count: null };
}

/**
 * The last-message preview: the LAST span[title] or span[dir="auto"|"ltr"] in the row that is not the title (or
 * inside / around it), not the time, not a badge, and not ours.
 */
export function previewElement(row: Element): HTMLElement | null {
  const title = titleElement(row);
  const cands = Array.from(row.querySelectorAll<HTMLElement>('span[title], span[dir="auto"], span[dir="ltr"]')).filter((s) => {
    if (inMarker(s)) return false;
    if (title && (s === title || s.contains(title) || title.contains(s))) return false;
    const text = norm(s.getAttribute("title") || s.textContent);
    if (!text || TIME_LIKE.test(latinDigits(text)) || isBadgeText(text)) return false;
    return !UNREAD_LABEL.test(s.getAttribute("aria-label") ?? "");
  });
  // Keep the outermost of nested candidates (span[dir] inside span[title]) so the whole text is read.
  const outer = cands.filter((c) => !cands.some((o) => o !== c && o.contains(c)));
  return outer[outer.length - 1] ?? null;
}

/** The block holding the preview line: the highest ancestor of the preview under the row that doesn't hold the title. */
export function previewLine(row: Element, preview: Element): Element {
  const title = titleElement(row);
  let line: Element = preview;
  while (line.parentElement && line.parentElement !== row && !(title && line.parentElement.contains(title))) line = line.parentElement;
  return line;
}

export function previewText(preview: Element): string {
  const t = norm(preview.getAttribute("title"));
  const c = norm(preview.textContent);
  return t.length >= c.length ? t : c;
}

/** My own message is the last one: delivery ticks / clock in the preview line, or a "You:" / draft prefix. */
export function isOwnLastMessage(row: Element, preview: Element): boolean {
  const line = previewLine(row, preview);
  if (Array.from(line.querySelectorAll(OUTGOING_ICON_SELECTOR)).some((i) => !inMarker(i))) return true;
  return OWN_PREFIX.test(previewText(preview)) || OWN_PREFIX.test(norm(line.textContent));
}

export const isSelected = (row: Element): boolean =>
  row.getAttribute("aria-selected") === "true" || !!row.querySelector('[aria-selected="true"]');

export interface RowInfo {
  row: HTMLElement;
  /** Only when unread and not my own last message; otherwise "". */
  preview: string;
  previewEl: HTMLElement | null;
  sender: string;
  senderIsNumber: boolean;
  unread: boolean;
  unreadCount: number | null;
  outgoing: boolean;
  /** The open chat (the full open-chat check handles it). */
  selected: boolean;
  /** Worth a preview check: unread, not the open chat, not my own last message, has preview text. */
  checkable: boolean;
}

export function rowInfo(row: HTMLElement): RowInfo {
  const { unread, count } = unreadOf(row);
  const selected = isSelected(row);
  const previewEl = previewElement(row);
  const outgoing = !!previewEl && isOwnLastMessage(row, previewEl);
  const sender = senderOf(row);
  const checkable = unread && !selected && !outgoing && !!previewEl;
  return {
    row, previewEl, sender, senderIsNumber: isRawNumber(sender), unread, unreadCount: count, outgoing, selected,
    preview: checkable && previewEl ? previewText(previewEl) : "", checkable: checkable && !!previewEl && previewText(previewEl).length > 0,
  };
}
