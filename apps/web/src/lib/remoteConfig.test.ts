import { PROMPT_VERSION } from "@scamshield/core";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { getConfig, setConfig, subscribeConfig, DEFAULT_CONFIG } from "./config";
import { REMOTE_DEFAULTS, REMOTE_KEYS, parseKeywords, parseRemoteValues, toAppConfig, type RemoteKey } from "./remoteConfig";

const template = JSON.parse(readFileSync(fileURLToPath(new URL("../../../../remoteconfig.template.json", import.meta.url)), "utf8")) as {
  parameters: Record<string, { defaultValue: { value: string } }>;
};

const parse = (over: Partial<Record<RemoteKey, string>>) => parseRemoteValues((k) => over[k] ?? REMOTE_DEFAULTS[k]);

describe("Remote Config", () => {
  it("built-in defaults equal remoteconfig.template.json", () => {
    expect(Object.keys(template.parameters).sort()).toEqual([...REMOTE_KEYS].sort());
    for (const k of REMOTE_KEYS) expect(REMOTE_DEFAULTS[k]).toBe(template.parameters[k].defaultValue.value);
    expect(toAppConfig(parse({}))).toEqual(DEFAULT_CONFIG);
  });

  it("parses valid values", () => {
    const v = parse({ escalation_threshold: "0.95", cloud_escalation_enabled: "FALSE", community_enabled: "false", prompt_version: "v2" });
    expect(v).toMatchObject({ escalationThreshold: 0.95, cloudEscalationEnabled: false, communityEnabled: false, promptVersion: "v2" });
    expect(parseKeywords('["Sim Block", "sim block", "x", 5]')).toEqual(["sim block"]);
  });

  it("falls back to defaults on invalid values and never throws", () => {
    const v = parse({ escalation_threshold: "abc", scam_keywords_extra: "not json", prompt_version: "latest", cloud_escalation_enabled: "maybe" });
    expect(v).toMatchObject({ escalationThreshold: 0.6, cloudEscalationEnabled: true, scamKeywordsExtra: [], promptVersion: PROMPT_VERSION, communityEnabled: true });
    expect(parse({ cloud_model_deep: "not a model" }).cloudModelDeep).toBe("gemini-3.5-flash-lite");
    expect(parse({ cloud_model_deep: "gemini-3.5-flash" }).cloudModelDeep).toBe("gemini-3.5-flash");
    expect(parse({ escalation_threshold: "1.5" }).escalationThreshold).toBe(0.6);
    expect(parse({ escalation_threshold: "" }).escalationThreshold).toBe(0.6);
    expect(parseKeywords('{"a":1}')).toEqual([]);
  });

  it("setConfig notifies only on change", () => {
    let n = 0;
    const off = subscribeConfig(() => n++);
    setConfig({ communityEnabled: getConfig().communityEnabled });
    expect(n).toBe(0);
    setConfig({ communityEnabled: false });
    expect(n).toBe(1);
    setConfig({ communityEnabled: true });
    off();
  });
});
