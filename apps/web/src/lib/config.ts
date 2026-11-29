// The app configuration every check reads. Live source: Remote Config (lib/remoteConfig.ts pushes activated
// values here with setConfig). Until the first activate, the built-in defaults below are used; they mirror
// remoteconfig.template.json (unit-tested in remoteConfig.test.ts).
import { useSyncExternalStore } from "react";
import { PROMPT_VERSION, SCAM_WAVE_DEFAULTS, type ScamWaveConfig } from "@scamshield/core";

export interface AppConfig {
  /** Below this on-device confidence, ask the cloud for a second opinion automatically. */
  escalationThreshold: number;
  /** Master switch for every cloud call (verdict fallback and second opinions). */
  cloudEscalationEnabled: boolean;
  /** Extra stage-0 keywords. */
  extraKeywords: string[];
  /** Scams this week board + report buttons. Off = no reads or writes of community reports. */
  communityEnabled: boolean;
  /** Prompt set Remote Config asks for (this build only has core PROMPT_VERSION). */
  promptVersion: string;
  /** Cloud model for masked stage-1 fallback (hybrid) and the quota fallback. */
  cloudModelFast: string;
  /** Cloud model for second opinions. Lite by default: the free tier's flash quota is tiny. */
  cloudModelDeep: string;
  /** "Going around this week" banner (scam_wave_enabled / _min_reports / _category). */
  scamWave: ScamWaveConfig;
}

export const DEFAULT_CONFIG: AppConfig = {
  escalationThreshold: 0.6,
  cloudEscalationEnabled: true,
  extraKeywords: [],
  communityEnabled: true,
  promptVersion: PROMPT_VERSION,
  cloudModelFast: "gemini-3.5-flash-lite",
  cloudModelDeep: "gemini-3.5-flash-lite",
  scamWave: SCAM_WAVE_DEFAULTS,
};

let current: AppConfig = DEFAULT_CONFIG;
const listeners = new Set<() => void>();

export function getConfig(): AppConfig {
  return current;
}

/** Remote Config activations and tests. Notifies subscribers only when something changed. */
export function setConfig(next: Partial<AppConfig>): void {
  const merged = { ...current, ...next };
  if (JSON.stringify(merged) === JSON.stringify(current)) return;
  current = merged;
  for (const l of listeners) l();
}

export function subscribeConfig(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** React hook: re-renders when Remote Config activates new values. */
export function useConfig(): AppConfig {
  return useSyncExternalStore(subscribeConfig, getConfig, getConfig);
}
