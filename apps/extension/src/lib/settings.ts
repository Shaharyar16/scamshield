// Typed access to chrome.storage.local["settings"] (large-text.md section 4). Booleans plus the UI language ("en" / "ur").

import { settingsFrom, SETTINGS_KEY, type Settings } from "./stats.ts";

export type ExtSettings = Settings;

export async function getSettings(): Promise<ExtSettings> {
  return settingsFrom((await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY]);
}

export async function setSettings(patch: Partial<ExtSettings>): Promise<void> {
  const now = await getSettings();
  await chrome.storage.local.set({ [SETTINGS_KEY]: { ...now, ...patch } });
}

/** Calls `cb` once per change of the settings object. Returns an unsubscribe function. */
export function onSettingsChange(cb: (s: ExtSettings) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === "local" && SETTINGS_KEY in changes) cb(settingsFrom(changes[SETTINGS_KEY].newValue));
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

/** Pages: html[data-text="large"] scales rem-based CSS by 1.25. */
export function applyTextSize(doc: Document, large: boolean): void {
  if (large) doc.documentElement.dataset.text = "large";
  else delete doc.documentElement.dataset.text;
}
