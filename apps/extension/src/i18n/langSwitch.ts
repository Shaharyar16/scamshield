// "English | اردو" switch for the popup and the welcome tab (Phase 9.1). Each language is written in its own script
// and carries its own lang/dir, so someone who can't read the current language can still find their own.
// The choice is stored in chrome.storage.local["settings"].uiLang; open cards and pages follow storage.onChanged.

import { UI_LANG_META, UI_LANGS, type UiLang } from "@scamshield/core";
import { ensureUrduFont } from "./urduFont.ts";

/** Group label in both languages: findable whichever language is showing. */
export const LANG_GROUP_LABEL = "Language / زبان";

export function langSwitchHtml(current: UiLang): string {
  const btn = (l: UiLang) => {
    const m = UI_LANG_META[l];
    return `<button type="button" class="lang-opt" data-lang="${l}" lang="${m.lang}" dir="${m.dir}" aria-pressed="${l === current}">${m.nativeName}</button>`;
  };
  return `<div class="lang-switch" role="group" aria-label="${LANG_GROUP_LABEL}">${UI_LANGS.map(btn).join("")}</div>`;
}

/** Extension pages: <html lang dir> and the bundled Urdu font when needed. */
export function applyPageLang(doc: Document, lang: UiLang): void {
  const m = UI_LANG_META[lang];
  doc.documentElement.lang = m.lang;
  doc.documentElement.dir = m.dir;
  ensureUrduFont(doc, lang);
}
