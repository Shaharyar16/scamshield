import { useSyncExternalStore } from "react";
import { getSettingsSnapshot, subscribeSettings, writeSettings, type Settings } from "../lib/settings";

/** Current settings (live across tabs) and a setter that saves immediately. */
export function useSettings(): [Settings, (patch: Partial<Settings>) => Settings & { persisted?: boolean }] {
  const s = useSyncExternalStore(subscribeSettings, getSettingsSnapshot, getSettingsSnapshot);
  return [s, writeSettings];
}
