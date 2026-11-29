import { afterEach, describe, expect, it, vi } from "vitest";
import { PROMPT_VERSION, type CheckResult, type ModelAdapters } from "@scamshield/core";
import TEMPLATE from "../../../remoteconfig.template.json?raw";
import { handleRequest, RC_KEY, type HandlerDeps } from "../src/background/handler.ts";
import { ALERT_LOG_KEY, ALERT_QUEUE_KEY, FAMILY_KEY, mayAlert, pruneQueue } from "../src/lib/family.ts";
import type { OffscreenRequest } from "../src/lib/messages.ts";
import { checkOptionsFrom, parseRemoteValues, REMOTE_DEFAULTS, REMOTE_KEYS } from "../src/lib/remoteValues.ts";
import { onSettingsChange } from "../src/lib/settings.ts";
import { StatsStore, type KV } from "../src/lib/stats.ts";
import { createOffscreenHandler } from "../src/offscreen/handler.ts";
import { familyHtml, step3, type WelcomeState } from "../src/welcome/view.ts";

const S04 = "Ammi, it's me Bilal. My phone fell in water, this is my new number 0321 0000917. I'm at the hospital, please send Rs 35,000 to 0110 0000 4455 urgently. Don't call, I can't talk right now.";

function memKV(init: Record<string, unknown> = {}): KV & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = { ...init };
  return {
    data,
    get: async (k) => (k in data ? { [k]: structuredClone(data[k]) } : {}),
    set: async (items) => void Object.assign(data, structuredClone(items)),
  };
}

describe("Remote Config values", () => {
  it("built-in defaults equal remoteconfig.template.json", () => {
    const tpl = JSON.parse(TEMPLATE) as { parameters: Record<string, { defaultValue: { value: string } }> };
    for (const k of REMOTE_KEYS) expect(REMOTE_DEFAULTS[k]).toBe(tpl.parameters[k]?.defaultValue.value);
    expect(Object.keys(tpl.parameters).sort()).toEqual([...REMOTE_KEYS].sort());
  });

  it("parses and falls back exactly as the spec says", () => {
    const parse = (over: Partial<Record<(typeof REMOTE_KEYS)[number], string>>) => parseRemoteValues((k) => over[k] ?? REMOTE_DEFAULTS[k]);
    expect(parse({ escalation_threshold: "1.5" }).escalationThreshold).toBe(0.6);
    expect(parse({ escalation_threshold: "abc" }).escalationThreshold).toBe(0.6);
    expect(parse({ escalation_threshold: "0.95" }).escalationThreshold).toBe(0.95);
    expect(parse({ scam_keywords_extra: '["Sim Block", "sim block", "x", 5]' }).scamKeywordsExtra).toEqual(["sim block"]);
    expect(parse({ scam_keywords_extra: "not json" }).scamKeywordsExtra).toEqual([]);
    expect(parse({ cloud_escalation_enabled: "FALSE" }).cloudEscalationEnabled).toBe(false);
    expect(parse({ prompt_version: "v2" }).promptVersion).toBe("v2");
    expect(parse({ prompt_version: "latest" }).promptVersion).toBe(PROMPT_VERSION);
    expect(checkOptionsFrom(parse({ scam_keywords_extra: '["sim block"]', escalation_threshold: "0.95" }))).toEqual({ escalationThreshold: 0.95, cloudEscalationEnabled: true, extraKeywords: ["sim block"] });
  });

  it("the offscreen handler uses the active values for every check (extra keyword reaches stage 0)", async () => {
    const adapters: ModelAdapters = {
      isOnDeviceAvailable: async () => true,
      runOnDevice: async () => ({ text: JSON.stringify({ verdict: "suspicious", confidence: 0.9, category: "account_blocked", redFlags: [], advice: "Check first.", names: [], language: "en" }) }),
      runHybrid: async () => { throw new Error("never"); },
      runCloud: async () => { throw new Error("never"); },
    };
    let keywords: string[] = [];
    const h = createOffscreenHandler({ adapters, modelStatus: async () => "available", cloudStatus: async () => ({ auth: true, appCheck: true }), config: () => ({ extraKeywords: keywords }) });
    // (Core now flags "sim block" by itself via threat_block, so the demo uses an invented phrase.)
    const text = "Golden ticket draw tonight, reply 1";
    const before = await h.handle({ target: "offscreen", type: "offscreen:check", id: "a", text, site: "whatsapp" });
    expect(before.ok && before.result.source).toBe("rules");
    keywords = ["golden ticket"]; // "published" without a rebuild
    const after = await h.handle({ target: "offscreen", type: "offscreen:check", id: "b", text, site: "whatsapp" });
    expect(after.ok && after.result.signals).toContain("keyword:golden ticket");
    expect(after.ok && after.result.source).toBe("on-device");
  });
});

describe("family alerts", () => {
  it("throttle: 1 per category per 10 min, 20 per day, never twice for one message; queue keeps fresh alerts", () => {
    const now = 1_000_000_000;
    expect(mayAlert([], "m1", "fake_prize", now)).toBe(true);
    const log = [{ id: "m1", category: "fake_prize", at: now - 60_000 }];
    expect(mayAlert(log, "m2", "fake_prize", now)).toBe(false);
    expect(mayAlert(log, "m2", "fake_job", now)).toBe(true);
    expect(mayAlert(log, "m1", "fake_job", now)).toBe(false);
    expect(mayAlert([{ id: "m1", category: "fake_prize", at: now - 11 * 60_000 }], "m2", "fake_prize", now)).toBe(true);
    const many = Array.from({ length: 20 }, (_, i) => ({ id: `x${i}`, category: `c${i}`, at: now - i * 1000 }));
    expect(mayAlert(many, "y", "new", now)).toBe(false);
    const alert = { category: "fake_prize" as const, maskedSnippet: "x", deviceLabel: "Ammi laptop", site: "whatsapp" as const, action: "blocked" as const, source: "on-device" as const };
    expect(pruneQueue([{ familyId: "f", alert, caughtAt: now - 25 * 3600_000 }, { familyId: "f", alert, caughtAt: now - 1000 }], now)).toHaveLength(1);
  });

  it("offscreen builds a MASKED alert next to the raw text, only for scams in a family", async () => {
    const adapters: ModelAdapters = {
      isOnDeviceAvailable: async () => true,
      runOnDevice: async () => ({ text: JSON.stringify({ verdict: "scam", confidence: 0.95, category: "family_emergency", redFlags: [], advice: "Call him on his old number.", names: ["Bilal"], language: "en" }) }),
      runHybrid: async () => { throw new Error("never"); },
      runCloud: async () => { throw new Error("never"); },
    };
    const h = createOffscreenHandler({ adapters, modelStatus: async () => "available", cloudStatus: async () => ({ auth: true, appCheck: true }) });
    const res = await h.handle({ target: "offscreen", type: "offscreen:check", id: "m", text: S04, site: "whatsapp", family: { deviceLabel: "Ammi laptop" } });
    if (!res.ok || !("alert" in res) || !res.alert) throw new Error("expected an alert");
    expect(res.alert.category).toBe("family_emergency");
    expect(res.alert.deviceLabel).toBe("Ammi laptop");
    for (const pii of ["Bilal", "0321 0000917", "0110 0000 4455"]) expect(res.alert.maskedSnippet).not.toContain(pii);
    const noFamily = await h.handle({ target: "offscreen", type: "offscreen:check", id: "n", text: S04, site: "whatsapp" });
    expect("alert" in noFamily && noFamily.alert).toBeFalsy();
  });

  it("SW strips the alert from the content-script response, throttles, and sends it", async () => {
    const sent: OffscreenRequest[] = [];
    const alert = { category: "fake_prize" as const, maskedSnippet: "Pay [PHONE_1] now", deviceLabel: "Ammi laptop", site: "whatsapp" as const, action: "blocked" as const, source: "on-device" as const };
    const result: CheckResult = { verdict: "scam", confidence: 0.9, category: "fake_prize", redFlags: [], advice: "x", language: "en", source: "on-device", latencyMs: 1, signals: [], stage: 1 };
    const local = memKV({ [FAMILY_KEY]: { familyId: "fam1", familyName: "Khan family", deviceLabel: "Ammi laptop", joinedAt: 1, alertsEnabled: true } });
    const deps: HandlerDeps = {
      toOffscreen: (async (req: OffscreenRequest) => {
        sent.push(req);
        if (req.type === "offscreen:check") return { ok: true, result, alert };
        return { ok: true };
      }) as HandlerDeps["toOffscreen"],
      closeOffscreen: async () => undefined, stats: new StatsStore(memKV(), () => "d"), sites: async () => ({ whatsapp: true, gmail: true }),
      settings: async () => ({}), downloadProgress: async () => undefined, local, now: () => 1_000_000_000,
    };
    const res = await handleRequest({ type: "check", id: "whatsapp:m1", text: "x", site: "whatsapp" }, deps);
    expect(res).toEqual({ ok: true, result });
    expect(sent[0]).toMatchObject({ type: "offscreen:check", family: { deviceLabel: "Ammi laptop" } });
    await new Promise((r) => setTimeout(r, 5));
    expect(sent.filter((r) => r.type === "offscreen:family-send")).toEqual([{ target: "offscreen", type: "offscreen:family-send", familyId: "fam1", alert, caughtAt: 1_000_000_000 }]);
    await handleRequest({ type: "check", id: "whatsapp:m2", text: "y", site: "whatsapp" }, deps);
    await new Promise((r) => setTimeout(r, 5));
    expect(sent.filter((r) => r.type === "offscreen:family-send")).toHaveLength(1); // same category within 10 min
    expect((local.data[ALERT_LOG_KEY] as unknown[]).length).toBe(1);
    // Paused: no family context at all.
    local.data[FAMILY_KEY] = { ...(local.data[FAMILY_KEY] as object), alertsEnabled: false };
    sent.length = 0;
    await handleRequest({ type: "check", id: "whatsapp:m3", text: "z", site: "whatsapp" }, deps);
    expect(sent[0]).not.toHaveProperty("family");
  });

  it("offline alerts are queued and sent with the next one", async () => {
    let offline = true;
    const sends: string[] = [];
    const local = memKV({ [FAMILY_KEY]: { familyId: "fam1", familyName: "K", deviceLabel: "Ammi laptop", joinedAt: 1, alertsEnabled: true } });
    let t = 1_000_000_000;
    const deps: HandlerDeps = {
      toOffscreen: (async (req: OffscreenRequest) => {
        if (req.type === "offscreen:check") return { ok: true, result: { verdict: "scam", category: req.id.endsWith("1") ? "fake_prize" : "fake_job", source: "on-device" }, alert: { category: req.id.endsWith("1") ? "fake_prize" : "fake_job", maskedSnippet: "x", deviceLabel: "Ammi laptop", site: "whatsapp", action: "blocked", source: "on-device" } };
        if (req.type === "offscreen:family-send") {
          if (offline) return { ok: false, error: "offline" };
          sends.push(req.alert.category);
        }
        return { ok: true };
      }) as HandlerDeps["toOffscreen"],
      closeOffscreen: async () => undefined, stats: new StatsStore(memKV(), () => "d"), sites: async () => ({ whatsapp: true, gmail: true }),
      settings: async () => ({}), downloadProgress: async () => undefined, local, now: () => t,
    };
    await handleRequest({ type: "check", id: "w:1", text: "x", site: "whatsapp" }, deps);
    await new Promise((r) => setTimeout(r, 5));
    expect((local.data[ALERT_QUEUE_KEY] as unknown[]).length).toBe(1);
    offline = false;
    t += 1000;
    await handleRequest({ type: "check", id: "w:2", text: "y", site: "whatsapp" }, deps);
    await new Promise((r) => setTimeout(r, 5));
    expect(sends).toEqual(["fake_prize", "fake_job"]);
    expect(local.data[ALERT_QUEUE_KEY]).toEqual([]);
  });

  it("join stores the family; rc:get stores the snapshot", async () => {
    const local = memKV();
    const deps: HandlerDeps = {
      toOffscreen: (async (req: OffscreenRequest) => {
        if (req.type === "offscreen:family-join") return { ok: true, familyId: "fam9", familyName: "Khan family" };
        if (req.type === "offscreen:rc") return { ok: true, snapshot: { status: "success" } };
        return { ok: true };
      }) as HandlerDeps["toOffscreen"],
      closeOffscreen: async () => undefined, stats: new StatsStore(memKV(), () => "d"), sites: async () => ({ whatsapp: true, gmail: true }),
      settings: async () => ({}), downloadProgress: async () => undefined, local, now: () => 5,
    };
    expect(await handleRequest({ type: "family-join", code: "K7Q4MP", deviceLabel: " Ammi laptop " }, deps)).toEqual({ ok: true, familyId: "fam9", familyName: "Khan family" });
    expect(local.data[FAMILY_KEY]).toEqual({ familyId: "fam9", familyName: "Khan family", deviceLabel: "Ammi laptop", joinedAt: 5, alertsEnabled: true });
    await handleRequest({ type: "rc:get" }, deps);
    expect(local.data[RC_KEY]).toEqual({ status: "success" });
  });
});

describe("welcome: family join copy and large-text row", () => {
  it("code, error, consent, joined", () => {
    expect(familyHtml({ stage: "code", code: "", label: "" })).toContain("Type the code your family member gave you.");
    expect(familyHtml({ stage: "code", code: "X", label: "", error: "expired" })).toContain("That code didn’t work.");
    const consent = familyHtml({ stage: "consent", code: "K7Q4MP", label: "", familyName: "Khan family" });
    // The family name sits in a <bdi> (own direction in Urdu mode); compare the visible text.
    const text = (h: string) => h.replace(/<\/?bdi>/g, "");
    expect(text(consent)).toContain("Join Khan family?");
    expect(consent).toContain("They will never see your chats, your contacts or messages that aren’t scams.");
    expect(consent).toContain("Join and send alerts");
    expect(text(familyHtml({ stage: "joined", code: "", label: "", familyName: "Khan family" }))).toContain("This laptop is now in the Khan family circle.");
    expect(familyHtml({ stage: "consent", code: "", label: "<b>", familyName: "<img>" })).not.toContain("<img>");
  });

  it("step 3 has the large text row", () => {
    const s: WelcomeState = { step: 3, model: "available", downloading: false, downloadError: false, online: true, cloudWhileDownloading: true, sites: { whatsapp: true, gmail: true }, perms: { whatsapp: "granted", gmail: "granted" }, privacyUrl: "", largeText: true };
    expect(step3(s)).toContain("You can change this later in the ScamShield popup.");
    expect(step3(s)).toContain('data-setting="largeText"');
  });
});

describe("settings helper", () => {
  const g = globalThis as Record<string, unknown>;
  afterEach(() => void delete g.chrome);
  it("onSettingsChange fires once per change and unsubscribes", () => {
    const listeners = new Set<(c: Record<string, { newValue?: unknown }>, area: string) => void>();
    g.chrome = { storage: { onChanged: { addListener: (l: never) => listeners.add(l), removeListener: (l: never) => listeners.delete(l) } } };
    const cb = vi.fn();
    const off = onSettingsChange(cb);
    for (const l of listeners) l({ settings: { newValue: { largeText: true } } }, "local");
    for (const l of listeners) l({ sites: { newValue: {} } }, "sync");
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb.mock.calls[0][0]).toMatchObject({ largeText: true, linkCheck: true });
    off();
    expect(listeners.size).toBe(0);
  });
});
