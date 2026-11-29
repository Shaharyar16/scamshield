// "Going around this week" banner in the popup (Phase 9.4, docs/features/scam-wave.md). Pure markup (unit-tested);
// popup.ts asks the service worker for the wave and stores "Hide this for a week" in chrome.storage.local.

import { SCAM_WAVE_STRINGS, scamWaveDismissKey, scamWaveText, type ScamWave, type UiLang } from "@scamshield/core";

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

/** The hide key for this wave now (category + local week). */
export const waveHideKey = (wave: ScamWave, now: number, tzOffsetMinutes: number): string => scamWaveDismissKey(wave.category, now, tzOffsetMinutes);

/**
 * Compact for the popup: the title on one line, the count line, and the two links on one row. The category's next
 * step is left to the web banner and the board (the popup has little height to spare).
 * "" when there is no wave or the user hid this one this week. `boardUrl` is the hosted /community page. */
export function waveBannerHtml(wave: ScamWave | null, lang: UiLang, o: { hidden: string | null; now: number; tzOffsetMinutes: number; boardUrl: string }): string {
  if (!wave) return "";
  const key = waveHideKey(wave, o.now, o.tzOffsetMinutes);
  if (o.hidden === key) return "";
  const S = SCAM_WAVE_STRINGS[lang];
  const t = scamWaveText(wave, lang);
  return `<aside class="wave" aria-labelledby="wave-title" data-wave="${esc(wave.category)}">
    <b id="wave-title" title="${esc(t.title)}">${esc(t.title)}</b>
    <p>${esc(t.body)}</p>
    <div class="wave-acts"><a class="link" href="${esc(o.boardUrl)}" target="_blank" rel="noopener" data-act="wave-board">${esc(S.SEE_BOARD)}</a><button class="link" data-act="wave-hide" data-key="${esc(key)}">${esc(S.DISMISS)}</button></div>
  </aside>`;
}
