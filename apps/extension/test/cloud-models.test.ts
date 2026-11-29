// Cloud model choice from Remote Config, per-(mode, model, schema) caching, and the quota fallback.
// All fakes: no real cloud calls (the free-tier quota is exhausted).
import { describe, expect, it, vi } from "vitest";
import { analyzeLink, type ModelAdapters } from "@scamshield/core";
import { cardMarkup, type CardView } from "../src/content/card.ts";
import { linkCardMarkup } from "../src/content/linkCard.ts";
import { CloudBusy, isQuotaError, ModelCache, withQuotaFallback } from "../src/lib/cloudModels.ts";
import { cloudModelsFrom, parseRemoteValues, REMOTE_DEFAULTS } from "../src/lib/remoteValues.ts";
import { createOffscreenHandler } from "../src/offscreen/handler.ts";

const BUSY = "Gemini in the cloud has hit its daily limit. The check on this laptop still works.";
// Shapes seen from @firebase/ai: FirebaseError with "[429 ] ... RESOURCE_EXHAUSTED" and customErrorData.
const quota429 = () => Object.assign(new Error("AI: Error fetching from https://firebasevertexai.googleapis.com/...: [429 ] You exceeded your current quota (ai/fetch-error)"), { customErrorData: { status: 429, statusText: "Too Many Requests" } });
const exhausted = () => new Error("RESOURCE_EXHAUSTED: Quota exceeded for metric generate_content_free_tier_requests");

describe("cloud models from Remote Config", () => {
  const parse = (over: Record<string, string>) => parseRemoteValues((k) => over[k] ?? REMOTE_DEFAULTS[k]);

  it("defaults to gemini-3.5-flash-lite for both models", () => {
    expect(cloudModelsFrom(parse({}))).toEqual({ fast: "gemini-3.5-flash-lite", deep: "gemini-3.5-flash-lite" });
  });

  it("deep can be switched to flash; junk falls back to the default", () => {
    expect(cloudModelsFrom(parse({ cloud_model_deep: " gemini-3.5-flash " })).deep).toBe("gemini-3.5-flash");
    for (const bad of ["", "gpt-4", "gemini-", "gemini-3.5 flash", "gemini-../x", "x".repeat(80)])
      expect(cloudModelsFrom(parse({ cloud_model_fast: bad })).fast).toBe("gemini-3.5-flash-lite");
  });
});

describe("quota errors", () => {
  it("recognises 429 / RESOURCE_EXHAUSTED / quota, and nothing else", () => {
    expect(isQuotaError(quota429())).toBe(true);
    expect(isQuotaError(exhausted())).toBe(true);
    expect(isQuotaError({ status: 429 })).toBe(true);
    expect(isQuotaError("[429] Resource exhausted")).toBe(true);
    expect(isQuotaError(new CloudBusy("m"))).toBe(true);
    expect(isQuotaError(new Error("Failed to fetch"))).toBe(false);
    expect(isQuotaError(new Error("App Check token is invalid (403)"))).toBe(false);
    expect(isQuotaError(null)).toBe(false);
  });
});

describe("withQuotaFallback", () => {
  const models = { fast: "gemini-3.5-flash-lite", deep: "gemini-3.5-flash" };

  it("uses the deep model when it answers", async () => {
    const call = vi.fn(async (m: string) => `ok:${m}`);
    expect(await withQuotaFallback(models, call)).toBe("ok:gemini-3.5-flash");
    expect(call.mock.calls.map((c) => c[0])).toEqual(["gemini-3.5-flash"]);
  });

  it("on 429 from deep retries once with the fast model", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const call = vi.fn(async (m: string) => { if (m === models.deep) throw quota429(); return `ok:${m}`; });
    expect(await withQuotaFallback(models, call)).toBe("ok:gemini-3.5-flash-lite");
    expect(call.mock.calls.map((c) => c[0])).toEqual(["gemini-3.5-flash", "gemini-3.5-flash-lite"]);
    warn.mockRestore();
  });

  it("both out of quota: CloudBusy after exactly two calls", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const call = vi.fn(async () => { throw exhausted(); });
    await expect(withQuotaFallback(models, call)).rejects.toBeInstanceOf(CloudBusy);
    expect(call).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it("same model for fast and deep: no pointless retry", async () => {
    const call = vi.fn(async () => { throw quota429(); });
    await expect(withQuotaFallback({ fast: "a", deep: "a" }, call)).rejects.toBeInstanceOf(CloudBusy);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("other errors pass through without a retry", async () => {
    const call = vi.fn(async () => { throw new Error("Failed to fetch"); });
    await expect(withQuotaFallback(models, call)).rejects.toThrow("Failed to fetch");
    expect(call).toHaveBeenCalledTimes(1);
  });
});

describe("ModelCache", () => {
  it("one model per (mode, model, schema)", () => {
    const make = vi.fn((mode: string, model: string) => ({ mode, model }));
    const cache = new ModelCache(make);
    const s1 = { type: "object" }, s2 = { type: "object" };
    const a = cache.get("only_in_cloud", "gemini-3.5-flash", s1);
    expect(cache.get("only_in_cloud", "gemini-3.5-flash", s1)).toBe(a);
    expect(cache.get("only_in_cloud", "gemini-3.5-flash-lite", s1)).not.toBe(a);
    expect(cache.get("prefer_on_device", "gemini-3.5-flash", s1)).not.toBe(a);
    expect(cache.get("only_in_cloud", "gemini-3.5-flash", s2)).not.toBe(a);
    expect(make).toHaveBeenCalledTimes(4);
  });
});

describe("busy state reaches the cards", () => {
  const SCAM = "Mubarak ho! Aap ka BISP inaam 25,000 nikla hai. Fee 500 bhej kar claim karein: http://bisp-inaam.site";
  const base = { modelStatus: async () => "available" as const, cloudStatus: async () => ({ auth: true, appCheck: true }), online: () => true };
  const adapters: ModelAdapters = {
    isOnDeviceAvailable: async () => true,
    runOnDevice: async () => ({ text: JSON.stringify({ verdict: "scam", confidence: 0.9, category: "fake_prize", redFlags: [], advice: "Don’t pay.", names: [], language: "en" }) }),
    runHybrid: async () => { throw new Error("never"); },
    runCloud: async () => { throw new CloudBusy("gemini-3.5-flash-lite", quota429()); },
  };

  it("offscreen maps an exhausted cloud to error 'busy' for explain and link reads", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const h = createOffscreenHandler({ adapters, ...base });
    const res = await h.handle({ target: "offscreen", type: "offscreen:check", id: "m", text: SCAM, site: "whatsapp" });
    expect(res.ok && res.result.source).toBe("on-device"); // the check on this laptop still works
    expect(await h.handle({ target: "offscreen", type: "offscreen:explain", id: "m", userAsked: true })).toEqual({ ok: false, error: "busy" });
    expect(await h.handle({ target: "offscreen", type: "offscreen:link-cloud", domain: "bisp-inaam.site", reasons: ["odd_tld"] })).toEqual({ ok: false, error: "busy" });
    warn.mockRestore();
  });

  it("warning card and link card say so plainly, with no Try again", () => {
    const result = { verdict: "scam", confidence: 0.9, category: "fake_prize", redFlags: [], advice: "Don’t pay.", language: "en", source: "on-device", latencyMs: 900, signals: [], stage: 1 } as const;
    const v: CardView = { kind: "verdict", result: { ...result, redFlags: [], signals: [] }, linksOff: true, expanded: true, opinion: { status: "error", code: "busy" }, askBeforeCloud: false, cloudEnabled: true };
    const html = cardMarkup(v);
    expect(html).toContain(BUSY);
    expect(html).not.toContain("Try again");
    const link = linkCardMarkup({ check: analyzeLink("https://g00gle.com/forms"), inScam: false, modelPending: false, cloud: { status: "error", busy: true } }, "hover");
    expect(link).toContain(BUSY);
  });
});
