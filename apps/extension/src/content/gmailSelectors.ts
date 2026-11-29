// Every Gmail DOM assumption lives here (gmail.md section 4). Roles, aria-*, data-* and plain attributes only;
// the one class is `.gmail_quote` / `.gmail_signature`, which are part of the email's own HTML, not Gmail's UI.
// NEEDS HUMAN: verify each selector on a real signed-in Gmail session.

export const SEL = {
  main: '[role="main"]',
  /** One per message in an opened thread; the value is the message id. */
  message: "[data-message-id]",
  /** First match in the message header: attribute "email" = address, text (or "name") = display name. */
  senderEmail: "span[email]",
  subject: "h2[data-thread-perm-id], h2[data-legacy-thread-id]",
  /** Signed-in account button; its aria-label contains the address. */
  account: 'a[aria-label*="@"][href*="accounts.google.com"]',
  quoted: 'blockquote, .gmail_quote, .gmail_signature, [data-smartmail="gmail_signature"]',
} as const;

const NOT_BODY = 'h1, h2, h3, [role="heading"], [role="toolbar"], [role="button"], [role="menu"], [role="dialog"]';
export const MAX_BODY = 4000;

/** Text of `el` without quoted replies and signatures. */
export function visibleText(el: Element): string {
  const clone = el.cloneNode(true) as Element;
  for (const q of Array.from(clone.querySelectorAll(SEL.quoted))) q.remove();
  return (clone.textContent ?? "").replace(/\s+/g, " ").trim();
}

/**
 * The element holding the email body: among the message's divs that don't contain the sender span and aren't
 * inside headings / toolbars / buttons / quotes, the one with the longest text; on ties the innermost.
 */
export function findBody(message: Element): HTMLElement | null {
  let best: HTMLElement | null = null;
  let bestLen = 0;
  for (const div of Array.from(message.querySelectorAll<HTMLElement>("div"))) {
    if (div.querySelector(SEL.senderEmail) || div.closest(NOT_BODY) || div.closest(SEL.quoted)) continue;
    if (div.hidden || div.closest("[hidden], [aria-hidden='true']")) continue;
    const len = visibleText(div).length;
    // Strictly longer wins; equal length keeps descending into the innermost block (document order = outer first).
    if (len > bestLen || (len === bestLen && len > 0 && (best as HTMLElement | null)?.contains(div))) {
      best = div;
      bestLen = len;
    }
  }
  return bestLen > 0 ? best : null;
}

/** Address of the signed-in account, from the account button's aria-label ("Google Account: Name (me@x.com)"). */
export function accountEmail(doc: Document): string | null {
  const label = doc.querySelector(SEL.account)?.getAttribute("aria-label") ?? "";
  return label.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0]?.toLowerCase() ?? null;
}

export interface OpenedEmail {
  el: HTMLElement;
  /** data-message-id value. */
  messageId: string;
  body: HTMLElement;
  /** The text sent for checking: subject, sender name + domain only, body (quotes removed, max 4,000 chars). */
  text: string;
  senderEmail: string;
}

/** Expanded messages inside the opened thread. The inbox list (no [data-message-id]) is never read. */
export function openedEmails(doc: Document): OpenedEmail[] {
  const main = doc.querySelector(SEL.main);
  if (!main) return [];
  const subject = (main.querySelector(SEL.subject)?.textContent ?? "").replace(/\s+/g, " ").trim();
  const out: OpenedEmail[] = [];
  for (const el of Array.from(main.querySelectorAll<HTMLElement>(SEL.message))) {
    if (el.parentElement?.closest(SEL.message)) continue; // nested ids: keep the outermost
    const body = findBody(el);
    if (!body) continue; // collapsed: checked once the user expands it
    const bodyText = visibleText(body).slice(0, MAX_BODY);
    if (!bodyText) continue;
    const sender = el.querySelector(SEL.senderEmail);
    const senderEmail = (sender?.getAttribute("email") ?? "").toLowerCase();
    const name = (sender?.getAttribute("name") ?? sender?.textContent ?? "").replace(/\s+/g, " ").trim();
    const domain = senderEmail.split("@")[1] ?? "";
    const from = domain ? `${name} (${domain})` : name; // parentheses: a masked link chip reads cleanly (QA2-P2-14)
    out.push({ el, messageId: el.getAttribute("data-message-id") as string, body, senderEmail, text: `Subject: ${subject}\nFrom: ${from}\n\n${bodyText}` });
  }
  return out;
}

export function linksInBody(body: Element): HTMLAnchorElement[] {
  return Array.from(body.querySelectorAll<HTMLAnchorElement>("a[href]")).filter((a) => !a.closest(SEL.quoted));
}
