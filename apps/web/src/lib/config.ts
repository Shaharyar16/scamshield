// App configuration that will come from Remote Config (Tier 2 task replaces getConfig()).
// Defaults mirror remoteconfig.template.json.

export interface AppConfig {
  /** Below this on-device confidence, ask the cloud for a second opinion automatically. */
  escalationThreshold: number;
  /** Master switch for every cloud call (verdict fallback and second opinions). */
  cloudEscalationEnabled: boolean;
  /** Extra stage-0 keywords. */
  extraKeywords: string[];
}

export const DEFAULT_CONFIG: AppConfig = {
  escalationThreshold: 0.6,
  cloudEscalationEnabled: true,
  extraKeywords: [],
};

let current: AppConfig = DEFAULT_CONFIG;

export function getConfig(): AppConfig {
  return current;
}

/** For the Remote Config task and for tests. */
export function setConfig(next: Partial<AppConfig>): void {
  current = { ...current, ...next };
}
