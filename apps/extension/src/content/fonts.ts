// Bundled fonts for the in-page card. Chrome ignores @font-face inside shadow roots, so the rules go into the
// page <head> once, under private family names ("ScamShield …") so they never change WhatsApp's own text.
// Files are served from the extension (web_accessible_resources: assets/*.woff2).

import bitter700 from "@fontsource/bitter/files/bitter-latin-700-normal.woff2?url";
import bitter900 from "@fontsource/bitter/files/bitter-latin-900-normal.woff2?url";
import fira400 from "@fontsource/fira-sans/files/fira-sans-latin-400-normal.woff2?url";
import fira500 from "@fontsource/fira-sans/files/fira-sans-latin-500-normal.woff2?url";
import fira600 from "@fontsource/fira-sans/files/fira-sans-latin-600-normal.woff2?url";
import type { UiLang } from "@scamshield/core";
import { ensureUrduFont } from "../i18n/urduFont.ts";

const FACES: [family: string, weight: number, url: string][] = [
  ["ScamShield Bitter", 700, bitter700],
  ["ScamShield Bitter", 900, bitter900],
  ["ScamShield Fira Sans", 400, fira400],
  ["ScamShield Fira Sans", 500, fira500],
  ["ScamShield Fira Sans", 600, fira600],
];

export const FLAG_UNDERLINE_FORCED_CSS =
  "@media (forced-colors:active){::highlight(ss-flag){text-decoration:underline wavy 2px CanvasText;text-underline-offset:3px}}";

/** Page-level styles: fonts + the red-flag underline (CSS Custom Highlight API). */
export function injectPageStyles(doc: Document): void {
  if (doc.getElementById("scamshield-page-styles")) return;
  const style = doc.createElement("style");
  style.id = "scamshield-page-styles";
  const src = (u: string) => chrome.runtime.getURL(u.replace(/^\//, ""));
  style.textContent =
    FACES.map(([f, w, u]) => `@font-face{font-family:'${f}';font-style:normal;font-weight:${w};font-display:swap;src:url(${src(u)}) format('woff2')}`).join("\n") +
    `\n::highlight(ss-flag){text-decoration:underline 3px #F0C3C9;text-underline-offset:3px}` +
    // Windows high contrast (QA6-P1-02): a pale pink line would be lost, so use a real underline in the text colour.
    `\n${FLAG_UNDERLINE_FORCED_CSS}` +
    `\nscamshield-card{display:block}`;
  (doc.head ?? doc.documentElement).appendChild(style);
}

/** Urdu mode (Phase 9.1): the bundled Nastaliq font, added to the page only once Urdu is chosen. */
export function injectUrduPageFont(doc: Document, lang: UiLang): void {
  ensureUrduFont(doc, lang, (u) => chrome.runtime.getURL(u.replace(/^\//, "")));
}
