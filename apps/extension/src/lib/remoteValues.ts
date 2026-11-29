// Remote Config parsing (remote-config.md section 4). Pure. Core has no config.ts yet, so the extension keeps
// this copy of the spec's rules; swap to core's parseRemoteValues when it lands.

import { PROMPT_VERSION as CORE_PROMPT_VERSION, scamWaveConfigFrom, type CheckOptions } from "@scamshield/core";
import { DEFAULT_CLOUD_MODEL, type CloudModels } from "./cloudModels.ts";
import { REMOTE_KEYS, type RemoteKey, type RemoteSnapshot, type RemoteValues } from "./messages.ts";

export { REMOTE_KEYS };

/** Must equal the defaults in remoteconfig.template.json (unit-tested). */
export const REMOTE_DEFAULTS: Record<RemoteKey, string> = {
  escalation_threshold: "0.6",
  cloud_escalation_enabled: "true",
  scam_keywords_extra: "[]",
  prompt_version: CORE_PROMPT_VERSION,
  community_enabled: "true",
  cloud_model_fast: DEFAULT_CLOUD_MODEL,
  cloud_model_deep: DEFAULT_CLOUD_MODEL,
  scam_wave_enabled: "true",
  scam_wave_min_reports: "3",
  scam_wave_category: "auto",
};

/** The only prompt set this build has. */
export const PROMPT_VERSION = CORE_PROMPT_VERSION;

/** A Gemini model id such as gemini-3.5-flash-lite; anything else falls back to the default. */
const modelName = (x: string) => (/^gemini-[a-z0-9][a-z0-9.-]{0,58}$/.test(x.trim()) ? x.trim() : DEFAULT_CLOUD_MODEL);

const bool = (x: string, d: boolean) => (/^true$/i.test(x.trim()) ? true : /^false$/i.test(x.trim()) ? false : d);

export function parseRemoteValues(get: (key: RemoteKey) => string): RemoteValues {
  const t = Number(get("escalation_threshold"));
  let keywords: string[] = [];
  try {
    const raw = JSON.parse(get("scam_keywords_extra")) as unknown;
    if (Array.isArray(raw)) {
      const words = raw.filter((k): k is string => typeof k === "string").map((k) => k.trim().toLowerCase());
      keywords = [...new Set(words.filter((w) => w.length >= 2 && w.length <= 40))].slice(0, 50);
    }
  } catch {
    keywords = [];
  }
  const pv = get("prompt_version").trim();
  return {
    escalationThreshold: Number.isFinite(t) && t >= 0 && t <= 1 && get("escalation_threshold").trim() !== "" ? t : 0.6,
    cloudEscalationEnabled: bool(get("cloud_escalation_enabled"), true),
    scamKeywordsExtra: keywords,
    promptVersion: /^v\d+$/.test(pv) ? pv : CORE_PROMPT_VERSION,
    communityEnabled: bool(get("community_enabled"), true),
    cloudModelFast: modelName(get("cloud_model_fast")),
    cloudModelDeep: modelName(get("cloud_model_deep")),
    scamWave: scamWaveConfigFrom({ enabled: get("scam_wave_enabled"), minReports: get("scam_wave_min_reports"), category: get("scam_wave_category") }),
  };
}

export function defaultSnapshot(): RemoteSnapshot {
  const values = parseRemoteValues((k) => REMOTE_DEFAULTS[k]);
  return {
    values, raw: { ...REMOTE_DEFAULTS },
    sources: Object.fromEntries(REMOTE_KEYS.map((k) => [k, "default"])) as RemoteSnapshot["sources"],
    status: "no-fetch-yet", fetchedAt: null, activePromptVersion: PROMPT_VERSION,
  };
}

/** Remote Config values as core CheckOptions. */
export function checkOptionsFrom(v: RemoteValues): CheckOptions {
  return { escalationThreshold: v.escalationThreshold, cloudEscalationEnabled: v.cloudEscalationEnabled, extraKeywords: v.scamKeywordsExtra };
}

/** Remote Config values as the cloud model pair firebase.ts uses. */
export function cloudModelsFrom(v: RemoteValues): CloudModels {
  return { fast: v.cloudModelFast, deep: v.cloudModelDeep };
}
