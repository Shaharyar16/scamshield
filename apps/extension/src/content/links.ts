// Turning links off inside scam messages without touching WhatsApp's React tree: href stays, but a
// capture-phase listener on the message swallows clicks, middle-clicks and Enter on the marked links.

const ATTR = "data-ss-disabled";
const HREF_ATTR = "data-scamshield-href";
import type { UiLang } from "@scamshield/core";
import { t } from "../i18n/strings.ts";

const STYLE = "color:#8A949C;text-decoration:line-through;cursor:not-allowed";
let TITLE = t("en", "card.disabledLinkTitle");

/** UI language for the tooltip on turned-off links; retitles the ones already turned off in `doc`. */
export function setDisabledLinkLang(lang: UiLang, doc?: Document): void {
  TITLE = t(lang, "card.disabledLinkTitle");
  for (const a of Array.from(doc?.querySelectorAll(`a[${ATTR}]`) ?? [])) a.setAttribute("title", TITLE);
}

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

/**
 * Disables every link in `links`; `container` gets the capture listener. Returns how many were disabled.
 * moveHref (Gmail): also moves href to data-scamshield-href so no Gmail handler can follow it. WhatsApp keeps
 * href because its React tree re-renders links from props.
 */
export function disableLinks(container: Element, links: HTMLAnchorElement[], opts: { moveHref?: boolean } = {}): number {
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
    if (opts.moveHref && a.hasAttribute("href")) {
      a.setAttribute(HREF_ATTR, a.getAttribute("href") as string);
      a.removeAttribute("href");
      a.dataset.ssPrevRole = a.getAttribute("role") ?? "";
      a.dataset.ssPrevTabindex = a.getAttribute("tabindex") ?? "";
      a.setAttribute("role", "link");
      a.setAttribute("tabindex", "-1");
    }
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
    const moved = a.getAttribute(HREF_ATTR);
    if (moved !== null) {
      a.setAttribute("href", moved);
      a.removeAttribute(HREF_ATTR);
      for (const [attr, key] of [["role", "ssPrevRole"], ["tabindex", "ssPrevTabindex"]] as const) {
        const prev = a.dataset[key] ?? "";
        if (prev) a.setAttribute(attr, prev);
        else a.removeAttribute(attr);
        delete a.dataset[key];
      }
    }
  }
}

export const isDisabled = (a: Element): boolean => a.hasAttribute(ATTR);
