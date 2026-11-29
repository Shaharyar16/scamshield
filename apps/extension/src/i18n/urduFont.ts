// Bundled Urdu font (Noto Nastaliq Urdu, Arabic-script subset, weights 400 + 700) for Urdu mode. MV3 forbids remote
// fonts, so the woff2 files ship in the extension (assets/*, web_accessible_resources for the in-page card).
// The @font-face rules are added only when the language is Urdu, and `unicode-range` limits them to Arabic script,
// so Latin text, brand names and Western digits keep using Fira Sans / Bitter.

import nastaliq400 from "@fontsource/noto-nastaliq-urdu/files/noto-nastaliq-urdu-arabic-400-normal.woff2?url";
import nastaliq700 from "@fontsource/noto-nastaliq-urdu/files/noto-nastaliq-urdu-arabic-700-normal.woff2?url";
import type { UiLang } from "@scamshield/core";

/** Private family name, so the font never changes WhatsApp's or Gmail's own text. */
export const URDU_FAMILY = "ScamShield Nastaliq";

/** Arabic-script ranges of the fontsource "arabic" subset (Urdu letters, ، ؟ ۔, ZWNJ/ZWJ). */
export const URDU_RANGE =
  "U+0600-06FF,U+0750-077F,U+0870-088E,U+0890-0891,U+0897-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC";

const FACES: [weight: number, url: string][] = [
  [400, nastaliq400],
  [700, nastaliq700],
];

/** @font-face rules; `resolve` turns the bundled path into a loadable URL (chrome.runtime.getURL in content scripts). */
export function urduFontFaces(resolve: (path: string) => string = (p) => p): string {
  return FACES.map(([w, u]) => `@font-face{font-family:'${URDU_FAMILY}';font-style:normal;font-weight:${w};font-display:swap;src:url(${resolve(u)}) format('woff2');unicode-range:${URDU_RANGE}}`).join("\n");
}

const STYLE_ID = "scamshield-urdu-font";

/** Adds the Urdu @font-face rules to `doc` once, only for Urdu. Returns true when they are (now) present. */
export function ensureUrduFont(doc: Document, lang: UiLang, resolve?: (path: string) => string): boolean {
  if (lang !== "ur") return !!doc.getElementById(STYLE_ID);
  if (doc.getElementById(STYLE_ID)) return true;
  const style = doc.createElement("style");
  style.id = STYLE_ID;
  style.textContent = urduFontFaces(resolve);
  (doc.head ?? doc.documentElement).appendChild(style);
  return true;
}
