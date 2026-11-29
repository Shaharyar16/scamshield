// Every WhatsApp Web DOM assumption lives here. Ordered fallbacks; only ids, roles, aria-* and data-* attributes
// (plus WhatsApp's long-lived semantic `selectable-text` class as a last resort). Never obfuscated class names.
// NEEDS HUMAN: verify each selector on a real logged-in WhatsApp Web session.

export const PANEL_SELECTORS = ["#main", '[data-testid="conversation-panel-wrapper"]', '[role="application"]'] as const;
/** Message containers carry data-id "<fromMe>_<chatId>_<msgId>"; incoming = "false_", outgoing = "true_". */
export const MESSAGE_SELECTOR = "[data-id]";
export const TEXT_CONTAINER_SELECTOR = "[data-pre-plain-text]";
export const QUOTED_SELECTOR = '[aria-label*="Quoted" i], [aria-label*="quoted" i]';
export const TEXT_FALLBACK_SELECTOR = ".selectable-text";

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
export const isIncoming = (msg: Element): boolean => dataIdOf(msg).startsWith("false_");

const inQuote = (el: Element, stop: Element) => {
  const q = el.closest(QUOTED_SELECTOR);
  return !!q && stop.contains(q);
};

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

/** Incoming text messages under `root`, in document order. Outgoing and empty/media-only messages are skipped. */
export function extractIncoming(root: ParentNode | Element): IncomingMessage[] {
  return messageElements(root)
    .filter(isIncoming)
    .map((el) => ({ el, dataId: dataIdOf(el), text: messageText(el) }))
    .filter((m) => m.text.length > 0);
}

/** One-way id for a message: sha256(dataId + NUL + text), first 16 hex chars. The data-id itself is never stored. */
export async function messageId(dataId: string, text: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${dataId}\u0000${text}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest).slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
}
