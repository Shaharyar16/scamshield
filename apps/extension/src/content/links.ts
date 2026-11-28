// Turning links off inside scam messages without touching WhatsApp's React tree: href stays, but a
// capture-phase listener on the message swallows clicks, middle-clicks and Enter on the marked links.

const ATTR = "data-ss-disabled";
const STYLE = "color:#8A949C;text-decoration:line-through;cursor:not-allowed";
const TITLE = "ScamShield turned off this link";

const guarded = new WeakSet<Element>();

function block(e: Event) {
  const a = (e.target as Element | null)?.closest?.(`a[${ATTR}]`);
  if (!a) return;
  if (e instanceof KeyboardEvent && e.key !== "Enter") return;
  e.preventDefault();
  e.stopImmediatePropagation();
}

function guard(container: Element) {
  if (guarded.has(container)) return;
  guarded.add(container);
  for (const type of ["click", "auxclick", "keydown", "mousedown"] as const) container.addEventListener(type, block, true);
}

/** Disables every link in `links`; `container` gets the capture listener. Returns how many were disabled. */
export function disableLinks(container: Element, links: HTMLAnchorElement[]): number {
  if (links.length === 0) return 0;
  guard(container);
  for (const a of links) {
    if (a.hasAttribute(ATTR)) continue;
    a.setAttribute(ATTR, "1");
    a.setAttribute("aria-disabled", "true");
    a.dataset.ssPrevStyle = a.getAttribute("style") ?? "";
    a.dataset.ssPrevTitle = a.getAttribute("title") ?? "";
    a.setAttribute("style", `${a.dataset.ssPrevStyle};${STYLE}`.replace(/^;/, ""));
    a.setAttribute("title", TITLE);
  }
  return links.length;
}

/** Undoes disableLinks for every disabled link inside `container`. */
export function restoreLinks(container: Element): void {
  for (const a of Array.from(container.querySelectorAll<HTMLAnchorElement>(`a[${ATTR}]`))) {
    a.removeAttribute(ATTR);
    a.removeAttribute("aria-disabled");
    const prevStyle = a.dataset.ssPrevStyle ?? "";
    const prevTitle = a.dataset.ssPrevTitle ?? "";
    if (prevStyle) a.setAttribute("style", prevStyle);
    else a.removeAttribute("style");
    if (prevTitle) a.setAttribute("title", prevTitle);
    else a.removeAttribute("title");
    delete a.dataset.ssPrevStyle;
    delete a.dataset.ssPrevTitle;
  }
}

export const isDisabled = (a: Element): boolean => a.hasAttribute(ATTR);
