// "Read this to me" (Phase 9.2): speaks a verdict with the browser's own speech (Web Speech API, speechSynthesis).
// Nothing is sent by ScamShield. The words come from core `spokenSummary` (fixed texts + what the slip shows); the
// voice comes from core `pickVoice` (voices on this device first). If the only voice for the language is an online
// one (`localService === false`), the caller passes `online: true` to spokenSummary so names and numbers are masked
// before the browser hands the text to its speech server, and the UI says so.
//
// One reader at a time for the whole page: starting a new one stops the old one. A component stops its own reading
// when it unmounts (navigation, a new check) or when the UI language changes.
import { pickVoice, type SpokenSummary, type UiLang, type VoicePick } from "@scamshield/core";

/** Speaking rate: a little slower than normal, for older listeners. */
export const READ_RATE = 0.9;

type Synth = Pick<SpeechSynthesis, "speak" | "cancel" | "getVoices"> & Partial<Pick<SpeechSynthesis, "addEventListener" | "removeEventListener">>;

function synth(): Synth | null {
  try {
    if (typeof window === "undefined") return null;
    const s = (window as { speechSynthesis?: Synth }).speechSynthesis;
    if (!s || typeof s.speak !== "function" || typeof window.SpeechSynthesisUtterance !== "function") return null;
    return s;
  } catch {
    return null;
  }
}

/** False when the browser has no speechSynthesis: the button is hidden. */
export function speechSupported(): boolean {
  return synth() !== null;
}

export function currentVoices(): SpeechSynthesisVoice[] {
  try {
    return synth()?.getVoices() ?? [];
  } catch {
    return [];
  }
}

// ---- voices list as an external store (Chrome fills it in after a `voiceschanged` event)

let voicesSnapshot: SpeechSynthesisVoice[] = [];
let voicesKey = "";
const voiceListeners = new Set<() => void>();

function refreshVoices(): boolean {
  const list = currentVoices();
  const key = list.map((v) => `${v.voiceURI}|${v.lang}|${v.localService}`).join(",");
  if (key === voicesKey) return false;
  voicesKey = key;
  voicesSnapshot = list;
  return true;
}

const onVoicesChanged = () => {
  if (refreshVoices()) voiceListeners.forEach((l) => l());
};

export function subscribeVoices(cb: () => void): () => void {
  const s = synth();
  if (voiceListeners.size === 0) s?.addEventListener?.("voiceschanged", onVoicesChanged);
  voiceListeners.add(cb);
  return () => {
    voiceListeners.delete(cb);
    if (voiceListeners.size === 0) s?.removeEventListener?.("voiceschanged", onVoicesChanged);
  };
}

export function getVoicesSnapshot(): SpeechSynthesisVoice[] {
  refreshVoices();
  return voicesSnapshot;
}

/** Voices can arrive a moment after the page loads. Wait up to `ms` for a non-empty list. */
export function voicesReady(ms = 1500): Promise<SpeechSynthesisVoice[]> {
  const now = currentVoices();
  const s = synth();
  if (now.length || !s?.addEventListener) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      s.removeEventListener?.("voiceschanged", done);
      resolve(currentVoices());
    };
    const timer = setTimeout(done, ms);
    s.addEventListener?.("voiceschanged", done);
  });
}

export function voiceFor(lang: UiLang, voices: readonly SpeechSynthesisVoice[] = currentVoices()): VoicePick<SpeechSynthesisVoice> | null {
  return pickVoice(voices, lang);
}

// ---- who is reading (one at a time)

let owner: string | null = null;
let generation = 0;
const ownerListeners = new Set<() => void>();
const notify = () => ownerListeners.forEach((l) => l());

export function subscribeReader(cb: () => void): () => void {
  ownerListeners.add(cb);
  return () => ownerListeners.delete(cb);
}

export function readerOwner(): string | null {
  return owner;
}

/** Stop any reading. Safe to call when nothing is reading. */
export function stopReading(): void {
  generation++;
  const was = owner;
  owner = null;
  try {
    synth()?.cancel();
  } catch {
    /* ignore */
  }
  if (was !== null) notify();
}

/** Stop only if `id` is the one reading. */
export function stopReadingFor(id: string): void {
  if (owner === id) stopReading();
}

/**
 * Speak a summary, one short utterance per sentence (Chrome cuts long utterances off). Returns false when the
 * browser can't speak.
 */
export function startReading(id: string, summary: SpokenSummary, voice: SpeechSynthesisVoice): boolean {
  const s = synth();
  if (!s || !summary.sentences.length) return false;
  stopReading();
  const gen = generation;
  owner = id;
  notify();
  const finish = () => {
    if (gen !== generation) return;
    owner = null;
    notify();
  };
  try {
    summary.sentences.forEach((text, i) => {
      const u = new SpeechSynthesisUtterance(text);
      u.voice = voice;
      u.lang = voice.lang;
      u.rate = READ_RATE;
      if (i === summary.sentences.length - 1) u.onend = finish;
      u.onerror = (e) => {
        // "interrupted"/"canceled" come from our own stop; anything else ends this reading.
        if (e.error !== "interrupted" && e.error !== "canceled" && gen === generation) stopReading();
      };
      s.speak(u);
    });
  } catch {
    finish();
    return false;
  }
  return true;
}
