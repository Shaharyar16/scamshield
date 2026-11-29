// UI language store (Phase 9.1): English (default) or Urdu. Persisted in localStorage (guarded: storage can be
// blocked or throw); `?lang=ur` / `?lang=en` in the address bar sets it once. Applying a language sets
// <html lang dir> so the whole layout mirrors (CSS uses logical properties; styles/urdu.css holds the Urdu font).
// index.html applies the same before first paint, with the same key, so there is no flash of the wrong direction.
import { DEFAULT_UI_LANG, UI_LANG_META, isUiLang, type UiLang } from "@scamshield/core";

export const LANG_KEY = "scamshield.lang.v1";

let memory: UiLang | null = null;
let current: UiLang | null = null;
const listeners = new Set<() => void>();

function readStored(): UiLang {
  if (memory) return memory;
  try {
    const v = globalThis.localStorage?.getItem(LANG_KEY);
    return isUiLang(v) ? v : DEFAULT_UI_LANG;
  } catch {
    return DEFAULT_UI_LANG;
  }
}

/** The current UI language (stable between changes, for useSyncExternalStore). */
export function getLang(): UiLang {
  return (current ??= readStored());
}

/** Sets <html lang dir>. */
export function applyLangToDocument(lang: UiLang): void {
  const root = globalThis.document?.documentElement;
  if (!root) return;
  const meta = UI_LANG_META[lang];
  root.lang = meta.lang;
  root.dir = meta.dir;
}

/** Saves the language (falls back to memory for this tab when storage is blocked) and re-renders. */
export function setLang(lang: UiLang): void {
  try {
    if (!globalThis.localStorage) throw new Error("no storage");
    globalThis.localStorage.setItem(LANG_KEY, lang);
    memory = null;
  } catch {
    memory = lang;
  }
  current = lang;
  applyLangToDocument(lang);
  listeners.forEach((l) => l());
}

export function subscribeLang(cb: () => void): () => void {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== LANG_KEY) return;
    current = null;
    applyLangToDocument(getLang());
    cb();
  };
  globalThis.addEventListener?.("storage", onStorage);
  return () => {
    listeners.delete(cb);
    globalThis.removeEventListener?.("storage", onStorage);
  };
}

/** "?lang=ur" → "ur", "?lang=en" → "en", anything else → undefined. */
export function langParamFromUrl(search: string): UiLang | undefined {
  const v = new URLSearchParams(search).get("lang");
  return isUiLang(v) ? v : undefined;
}

/** On load: apply ?lang= once (save it, then drop it from the address bar), and sync <html lang dir>. */
export function applyLangParam(): void {
  const loc = globalThis.location;
  const v = loc ? langParamFromUrl(loc.search) : undefined;
  if (v === undefined) {
    applyLangToDocument(getLang());
    return;
  }
  setLang(v);
  const url = new URL(loc.href);
  url.searchParams.delete("lang");
  globalThis.history?.replaceState(globalThis.history.state, "", url.pathname + url.search + url.hash);
}
