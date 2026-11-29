// Message text direction and language for display (QA6-P1-05). Urdu (and other Arabic-script text) must render
// right to left and be read with the right voice, so message views use dir="auto" plus lang="ur" when the text is
// mostly Arabic script. Roman Urdu stays "en": it is Latin script.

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

/** Attributes for an element that shows a message: `<p {...messageTextProps(text)}>`. */
export function messageTextProps(text: string): { dir: "auto"; lang?: string } {
  return isMostlyArabicScript(text) ? { dir: "auto", lang: "ur" } : { dir: "auto" };
}
