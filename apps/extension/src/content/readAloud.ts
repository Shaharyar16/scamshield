// "Read this to me" on the warning card (Phase 9.2), spoken with `speechSynthesis` right here in the content script.
//
// Why here: content scripts share the page's DOM `window`, so `window.speechSynthesis` works in the isolated world
// and needs no new permission (no "tts", no offscreen round trip). The button click is the user gesture Chrome
// wants before speaking. The page can't read what we speak (it can only see that speech is playing).
//
// The words come from core `spokenSummary`, the voice from core `pickVoice` (voices on this device first). When
// the only voice is online (`localService === false`), the caller masks names and numbers first (`online: true`).
// One reader per page: starting a new card stops the old one.
import { pickVoice, type SpokenSummary, type UiLang, type VoicePick } from "@scamshield/core";

export const READ_RATE = 0.9;

type Synth = Pick<SpeechSynthesis, "speak" | "cancel" | "getVoices"> & Partial<Pick<SpeechSynthesis, "addEventListener" | "removeEventListener">>;

function synth(win: Window | null | undefined): Synth | null {
  try {
    const w = (win ?? (typeof window !== "undefined" ? window : undefined)) as (Window & { speechSynthesis?: Synth; SpeechSynthesisUtterance?: unknown }) | undefined;
    const s = w?.speechSynthesis;
    if (!s || typeof s.speak !== "function" || typeof w?.SpeechSynthesisUtterance !== "function") return null;
    return s;
  } catch {
    return null;
  }
}

export function speechSupported(win?: Window | null): boolean {
  return synth(win) !== null;
}

export function voices(win?: Window | null): SpeechSynthesisVoice[] {
  try {
    return synth(win)?.getVoices() ?? [];
  } catch {
    return [];
  }
}

export function voiceFor(lang: UiLang, win?: Window | null): VoicePick<SpeechSynthesisVoice> | null {
  return pickVoice(voices(win), lang);
}

/** Chrome fills the voice list in a moment after load. Wait up to `ms` for it. */
export function voicesReady(win?: Window | null, ms = 1500): Promise<SpeechSynthesisVoice[]> {
  const s = synth(win);
  const now = voices(win);
  if (now.length || !s?.addEventListener) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      s.removeEventListener?.("voiceschanged", done);
      resolve(voices(win));
    };
    const timer = setTimeout(done, ms);
    s.addEventListener?.("voiceschanged", done);
  });
}

let owner: object | null = null;
let generation = 0;
let onOwnerChange: Array<() => void> = [];

/** Called whenever a reading starts or ends (cards re-render their button). */
export function onReaderChange(cb: () => void): () => void {
  onOwnerChange.push(cb);
  return () => {
    onOwnerChange = onOwnerChange.filter((x) => x !== cb);
  };
}

const notify = () => onOwnerChange.slice().forEach((cb) => cb());

export function isReading(who: object): boolean {
  return owner === who;
}

export function stopReading(win?: Window | null): void {
  generation++;
  const was = owner;
  owner = null;
  try {
    synth(win)?.cancel();
  } catch {
    /* ignore */
  }
  if (was) notify();
}

export function stopReadingFor(who: object, win?: Window | null): void {
  if (owner === who) stopReading(win);
}

/**
 * Speak, one utterance per sentence. `stillThere()` is checked before each sentence: a card that left the page
 * (WhatsApp switched chats) stops reading.
 */
export function startReading(who: object, summary: SpokenSummary, voice: SpeechSynthesisVoice, win?: Window | null, stillThere: () => boolean = () => true): boolean {
  const s = synth(win);
  const w = (win ?? window) as Window & { SpeechSynthesisUtterance: typeof SpeechSynthesisUtterance };
  if (!s || !summary.sentences.length) return false;
  stopReading(win);
  const gen = generation;
  owner = who;
  notify();
  const finish = () => {
    if (gen !== generation) return;
    owner = null;
    notify();
  };
  try {
    summary.sentences.forEach((text, i) => {
      const u = new w.SpeechSynthesisUtterance(text);
      u.voice = voice;
      u.lang = voice.lang;
      u.rate = READ_RATE;
      u.onstart = () => {
        if (gen === generation && !stillThere()) stopReading(win);
      };
      if (i === summary.sentences.length - 1) u.onend = finish;
      u.onerror = (e) => {
        if (e.error !== "interrupted" && e.error !== "canceled" && gen === generation) stopReading(win);
      };
      s.speak(u);
    });
  } catch {
    finish();
    return false;
  }
  return true;
}
