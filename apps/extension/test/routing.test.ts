import { describe, expect, it } from "vitest";
import type { CheckResult, ModelAdapters } from "@scamshield/core";
import { allowed, handleRequest, type HandlerDeps } from "../src/background/handler.ts";
import { createOffscreenHandler } from "../src/offscreen/handler.ts";
import { parseRequest, type OffscreenRequest, type OffscreenResponseFor } from "../src/lib/messages.ts";
import { addResult, currentStats, emptyStats, shiftToCloud, siteToggles, StatsStore, STATS_KEY, type KV } from "../src/lib/stats.ts";

const SCAM =
  "Congratulations! Your BISP payment of Rs 25,000 is approved. Pay Rs 500 fee to 0311 0000482 via JazzCash to receive it.";
const PHONE = "0311 0000482";

function memKV(init: Record<string, unknown> = {}): KV & { data: Record<string, unknown> } {
  const data = { ...init };
  return {
    data,
    // Yield between get and set like the real async storage, so lost updates would show up.
    get: async (k) => {
      await new Promise((r) => setTimeout(r, 1));
      return k in data ? { [k]: structuredClone(data[k]) } : {};
    },
    set: async (items) => {
      await new Promise((r) => setTimeout(r, 1));
      Object.assign(data, structuredClone(items));
    },
  };
}

const result = (verdict: CheckResult["verdict"], source: CheckResult["source"]): CheckResult => ({
  verdict, source, confidence: 0.9, category: verdict === "safe" ? "none" : "fake_prize", redFlags: [], advice: "x",
  language: "en", latencyMs: 1, signals: [], stage: 1,
});

/** Cloud-capable adapters that record every prompt they receive. On-device is unavailable (Nano downloading). */
function cloudOnlyAdapters(seen: string[]): ModelAdapters {
  return {
    isOnDeviceAvailable: async () => false,
    runOnDevice: async () => { throw new Error("on-device must not be called when unavailable"); },
    runHybrid: async (p) => {
      seen.push(p);
      return {
        text: JSON.stringify({ verdict: "scam", confidence: 0.95, category: "fake_prize", redFlags: [{ quote: "Pay Rs 500 fee", reason: "Real BISP payments never ask for a fee." }], advice: "Don't pay. Delete the message.", names: [], language: "en" }),
        ranOnDevice: false,
      };
    },
    runCloud: async (p) => {
      seen.push(p);
      return { text: JSON.stringify({ title: "This is a fake BISP message.", explanation: "BISP never charges a fee.", steps: ["Don't pay"], reportTo: ["Report the number to PTA"] }) };
    },
  };
}

describe("parseRequest", () => {
  it("accepts valid requests and rejects malformed or offscreen-targeted ones", () => {
    expect(parseRequest({ type: "check", id: "a", text: "hi", site: "whatsapp" })).toEqual({ type: "check", id: "a", text: "hi", site: "whatsapp" });
    expect(parseRequest({ type: "check", id: "a", text: "hi", site: "facebook" })).toBeNull();
    expect(parseRequest({ type: "check", id: "", text: "hi", site: "gmail" })).toBeNull();
    expect(parseRequest({ type: "feedback", id: "a", notScam: "yes" })).toBeNull();
    expect(parseRequest({ target: "offscreen", type: "offscreen:status" })).toBeNull();
    expect(parseRequest("check")).toBeNull();
    expect(parseRequest({ type: "status" })).toEqual({ type: "status" });
  });
});

describe("daily stats", () => {
  it("resets on a new day and counts verdicts and sources", () => {
    const old = { ...emptyStats("2026-11-28"), checkedToday: 9 };
    expect(currentStats(old, "2026-11-29")).toEqual(emptyStats("2026-11-29"));
    expect(currentStats(undefined, "2026-11-29")).toEqual(emptyStats("2026-11-29"));
    let s = emptyStats("2026-11-29");
    s = addResult(s, result("scam", "cloud"));
    s = addResult(s, result("safe", "rules"));
    s = addResult(s, result("suspicious", "on-device"));
    expect(s).toMatchObject({ checkedToday: 3, scamsToday: 1, suspiciousToday: 1, cloud: 1, rules: 1, onDevice: 1 });
  });

  it("does not lose updates when checks finish at the same time", async () => {
    const kv = memKV();
    const store = new StatsStore(kv, () => "2026-11-29");
    await Promise.all(Array.from({ length: 20 }, () => store.update((s) => addResult(s, result("scam", "cloud")))));
    expect((kv.data[STATS_KEY] as { checkedToday: number }).checkedToday).toBe(20);
  });

  it("site toggles default to on and keep stored values", () => {
    expect(siteToggles(undefined)).toEqual({ whatsapp: true, gmail: true });
    expect(siteToggles({ gmail: false })).toEqual({ whatsapp: true, gmail: false });
  });
});

describe("service worker routing", () => {
  function deps(over: Partial<HandlerDeps> = {}) {
    const sent: OffscreenRequest[] = [];
    const kv = memKV();
    const d: HandlerDeps = {
      toOffscreen: (async (req: OffscreenRequest) => {
        sent.push(req);
        if (req.type === "offscreen:check") return { ok: true, result: result("scam", "cloud") };
        if (req.type === "offscreen:status") return { ok: true, model: "downloading", cloudEnabled: true, cloud: { auth: true, appCheck: true } };
        return { ok: true };
      }) as HandlerDeps["toOffscreen"],
      closeOffscreen: async () => undefined,
      local: memKV(),
      settings: async () => ({ askBeforeCloud: false }),
      stats: new StatsStore(kv, () => "2026-11-29"),
      sites: async () => ({ whatsapp: true, gmail: false }),
      downloadProgress: async () => 0.4,
      ...over,
    };
    return { d, sent, kv };
  }

  it("forwards checks to the offscreen document and counts them", async () => {
    const { d, sent, kv } = deps();
    const res = await handleRequest({ type: "check", id: "whatsapp:1", text: SCAM, site: "whatsapp" }, d);
    expect(res.ok && res.result.verdict).toBe("scam");
    expect(sent).toEqual([{ target: "offscreen", type: "offscreen:check", id: "whatsapp:1", text: SCAM, site: "whatsapp", settings: { askBeforeCloud: false } }]);
    expect(kv.data[STATS_KEY]).toMatchObject({ checkedToday: 1, scamsToday: 1, cloud: 1 });
  });

  it("refuses checks for disabled sites without touching the offscreen document", async () => {
    const { d, sent } = deps();
    expect(await handleRequest({ type: "check", id: "gmail:1", text: SCAM, site: "gmail" }, d)).toEqual({ ok: false, error: "site_disabled" });
    expect(sent).toHaveLength(0);
  });

  it("counts failed checks as errors (not as checks) and turns thrown errors into {ok:false}", async () => {
    const { d, kv } = deps({ toOffscreen: (async () => { throw new Error("boom"); }) as HandlerDeps["toOffscreen"] });
    expect(await handleRequest({ type: "check", id: "whatsapp:2", text: SCAM, site: "whatsapp" }, d)).toEqual({ ok: false, error: "boom" });
    expect(kv.data[STATS_KEY]).toMatchObject({ checkedToday: 0, errors: 1 });
  });

  it("cloud-used moves one message from on-device to cloud so the popup split counts each message once", async () => {
    const { d, kv } = deps({
      toOffscreen: (async () => ({ ok: true, result: result("scam", "on-device") })) as HandlerDeps["toOffscreen"],
    });
    await handleRequest({ type: "check", id: "whatsapp:3", text: SCAM, site: "whatsapp" }, d);
    await handleRequest({ type: "cloud-used", from: "on-device" }, d);
    expect(kv.data[STATS_KEY]).toMatchObject({ checkedToday: 1, onDevice: 0, cloud: 1 });
    expect(shiftToCloud(emptyStats("d"), "rules")).toEqual(emptyStats("d")); // never negative
  });

  it("web pages may only check, explain and give feedback; cloud-used only from offscreen", () => {
    expect(allowed("check", "content")).toBe(true);
    expect(allowed("restart", "content")).toBe(false);
    expect(allowed("status", "content")).toBe(false);
    expect(allowed("cloud-used", "content")).toBe(false);
    expect(allowed("cloud-used", "extension-page")).toBe(false);
    expect(allowed("cloud-used", "offscreen")).toBe(true);
    expect(allowed("restart", "extension-page")).toBe(true);
  });

  it("explain passes userAsked through", async () => {
    const { d, sent } = deps();
    await handleRequest({ type: "explain", id: "whatsapp:1", userAsked: true }, d);
    expect(sent[0]).toMatchObject({ type: "offscreen:explain", id: "whatsapp:1", userAsked: true });
  });

  it("'It's not a scam' is counted and makes the offscreen document forget the message", async () => {
    const { d, sent, kv } = deps();
    expect(await handleRequest({ type: "feedback", id: "whatsapp:1", notScam: true }, d)).toEqual({ ok: true });
    expect(sent).toEqual([{ target: "offscreen", type: "offscreen:forget", id: "whatsapp:1" }]);
    expect(kv.data[STATS_KEY]).toMatchObject({ markedNotScam: 1 });
  });

  it("status merges offscreen model status with stored download progress", async () => {
    const { d } = deps();
    expect(await handleRequest({ type: "status" }, d)).toEqual({ ok: true, model: "downloading", cloudEnabled: true, downloadProgress: 0.4, cloud: { auth: true, appCheck: true } });
  });
});

describe("offscreen handler", () => {
  it("ask-before-cloud: explain refuses until the user asks, then sends masked text once", async () => {
    const seen: string[] = [];
    const h = createOffscreenHandler({ adapters: cloudOnlyAdapters(seen), ...{ modelStatus: async () => "available" as const, cloudStatus: async () => ({ auth: true, appCheck: true }) } });
    const settings = { askBeforeCloud: true };
    const res = await h.handle({ target: "offscreen", type: "offscreen:check", id: "m", text: SCAM, site: "whatsapp", settings });
    // Nano "unavailable" in these adapters + ask-before-cloud => rules-only result, nothing sent.
    expect(res.ok && res.result.source).toBe("rules");
    expect(seen).toHaveLength(0);
    expect(await h.handle({ target: "offscreen", type: "offscreen:explain", id: "m", settings })).toEqual({ ok: false, error: "ask_first" });
    const ok = await h.handle({ target: "offscreen", type: "offscreen:explain", id: "m", settings, userAsked: true });
    expect(ok.ok).toBe(true);
    expect(seen).toHaveLength(1);
    expect(seen[0]).not.toContain(PHONE);
  });

  it("low-confidence on-device verdicts get a background second opinion and report the cloud use", async () => {
    const seen: string[] = [];
    const used: string[] = [];
    const adapters: ModelAdapters = {
      ...cloudOnlyAdapters(seen),
      isOnDeviceAvailable: async () => true,
      runOnDevice: async () => ({ text: JSON.stringify({ verdict: "suspicious", confidence: 0.4, category: "fake_prize", redFlags: [], advice: "Check first.", names: [], language: "en" }) }),
    };
    const h = createOffscreenHandler({ adapters, modelStatus: async () => "available", cloudStatus: async () => ({ auth: true, appCheck: true }), onCloudUsed: (f) => used.push(f) });
    // Only with "Never ask": by default the cloud waits for "Send the masked copy" (QA4-P2-07).
    const res = await h.handle({ target: "offscreen", type: "offscreen:check", id: "m", text: SCAM, site: "whatsapp", settings: { askBeforeCloud: false } });
    expect(res.ok && res.result.source).toBe("on-device");
    const ex = await h.handle({ target: "offscreen", type: "offscreen:explain", id: "m", settings: { askBeforeCloud: false } });
    expect(ex.ok).toBe(true);
    expect(seen).toHaveLength(1); // the background opinion was reused
    expect(used).toEqual(["on-device"]);
  });

  const status = { modelStatus: async () => "downloading" as const, cloudStatus: async () => ({ auth: true, appCheck: true }) };

  it("while Nano is downloading and the user chose 'don't ask', checks go to the cloud masked and explain reuses the stored names", async () => {
    const seen: string[] = [];
    const h = createOffscreenHandler({ adapters: cloudOnlyAdapters(seen), ...status });
    const res = await h.handle({ target: "offscreen", type: "offscreen:check", id: "whatsapp:1", text: SCAM, site: "whatsapp", settings: { askBeforeCloud: false } });
    if (!res.ok) throw new Error(res.error);
    expect(res.result.source).toBe("cloud");
    expect(res.result.sentToCloud).toBeDefined();
    expect(res.result.sentToCloud).not.toContain(PHONE);
    expect(JSON.stringify(res)).not.toContain("names");

    expect(res).not.toHaveProperty("askFirst");
    const ex = await h.handle({ target: "offscreen", type: "offscreen:explain", id: "whatsapp:1", settings: { askBeforeCloud: false } });
    expect(ex.ok && ex.opinion.title).toBe("This is a fake BISP message.");
    // Cached: a second tap does not call the cloud again.
    await h.handle({ target: "offscreen", type: "offscreen:explain", id: "whatsapp:1", settings: { askBeforeCloud: false } });
    expect(seen.length).toBe(2);
    for (const p of seen) expect(p).not.toContain(PHONE);
  });

  it("default (automatic) without Nano: nothing goes to the cloud until a tap; the card gets the exact masked preview", async () => {
    const seen: string[] = [];
    const h = createOffscreenHandler({ adapters: cloudOnlyAdapters(seen), ...status });
    const res = await h.handle({ target: "offscreen", type: "offscreen:check", id: "whatsapp:2", text: SCAM, site: "whatsapp" });
    if (!res.ok) throw new Error(res.error);
    expect(res.result.source).toBe("rules");
    expect(seen).toHaveLength(0);
    expect(res).toMatchObject({ askFirst: true });
    const preview = (res as { cloudPreview?: string }).cloudPreview!;
    expect(preview).toBeDefined();
    expect(preview).not.toContain(PHONE);
    // An automatic "Why is this a scam?" still asks first.
    expect(await h.handle({ target: "offscreen", type: "offscreen:explain", id: "whatsapp:2" })).toEqual({ ok: false, error: "ask_first" });
    expect(seen).toHaveLength(0);
    // The tap sends exactly the previewed text.
    const ex = await h.handle({ target: "offscreen", type: "offscreen:explain", id: "whatsapp:2", userAsked: true });
    expect(ex.ok && ex.opinion.maskedPayload).toBe(preview);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain(preview);
  });

  it("explain for an unknown or forgotten message fails cleanly", async () => {
    const h = createOffscreenHandler({ adapters: cloudOnlyAdapters([]), ...status });
    await h.handle({ target: "offscreen", type: "offscreen:check", id: "m", text: SCAM, site: "gmail" });
    await h.handle({ target: "offscreen", type: "offscreen:forget", id: "m" });
    expect(await h.handle({ target: "offscreen", type: "offscreen:explain", id: "m" })).toEqual({ ok: false, error: "unknown_message" });
  });

  it("keeps at most `capacity` messages in memory", async () => {
    const h = createOffscreenHandler({ adapters: cloudOnlyAdapters([]), ...status, capacity: 3 });
    for (let i = 0; i < 5; i++) await h.handle({ target: "offscreen", type: "offscreen:check", id: `m${i}`, text: SCAM, site: "whatsapp" });
    expect(h._memorySize()).toBe(3);
    const first: OffscreenResponseFor["offscreen:explain"] = await h.handle({ target: "offscreen", type: "offscreen:explain", id: "m0" });
    expect(first.ok).toBe(false);
  });
});
