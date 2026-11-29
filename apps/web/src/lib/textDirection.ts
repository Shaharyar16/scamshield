// Message text direction and language for display (QA6-P1-05). Urdu (and other Arabic-script text) must render
// right to left and be read with the right voice, so message views use dir="auto" plus lang="ur" when the text is
// mostly Arabic script. Roman Urdu stays "en": it is Latin script.

import type { UiLang } from "@scamshield/core";
import { getLang } from "../i18n/lang";

const ARABIC = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/u;
const LETTER = /\p{L}/u;

/** True when more than half of the letters are Arabic script. */
export function isMostlyArabicScript(text: string): boolean {
  let letters = 0;
  let arabic = 0;
  for (const ch of text) {
    if (!LETTER.test(ch)) continue;
    letters++;
    if (ARABIC.test(ch)) arabic++;
  }
  return letters > 0 && arabic * 2 > letters;
}

/**
 * Attributes for an element that shows a message: `<p {...messageTextProps(text)}>`.
 * In the Urdu UI (Phase 9.1) a Latin-script message is marked lang="en" (else it would inherit "ur" and be read with
 * an Urdu voice), and an empty box (placeholder) follows the page direction.
 */
export function messageTextProps(text: string, uiLang: UiLang = getLang()): { dir: "auto" | "rtl"; lang?: string } {
  if (isMostlyArabicScript(text)) return { dir: "auto", lang: "ur" };
  if (uiLang === "ur") return text.trim() ? { dir: "auto", lang: "en" } : { dir: "rtl" };
  return { dir: "auto" };
}
