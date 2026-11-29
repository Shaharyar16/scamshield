// Phase 8 speed pass (offscreen): the card gets Gemini Nano's verdict as soon as the streamed answer holds it, then
// the full on-device result (same verdict, Nano's red flags and advice) as the late answer. Nothing goes to the cloud.
// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { ModelAdapters } from "@scamshield/core";
import { createOffscreenHandler } from "../src/offscreen/handler.ts";
import { createOnDeviceStream } from "../src/offscreen/streaming.ts";
import { cardMarkup } from "../src/content/card.ts";

const S02 = "Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai. Inaam lene ke liye apna CNIC number aur abhi bheja gaya 6-digit code reply karein. Aaj 6 baje tak. bisp-inaam.site/claim";
const PAID_BACK = "Salam, I paid you back the Rs 2,000 for the groceries yesterday, check your account when you get time.";
const status = { modelStatus: async () => "available" as const, cloudStatus: async () => ({ auth: true, appCheck: true }) };
const ANSWER = JSON.stringify({ verdict: "scam", confidence: 0.92, category: "fake_prize", redFlags: [{ quote: "6-digit code", reason: "Asks for your code." }], advice: "Do not share the code with anyone.", names: [], language: "roman_urdu" });

function deferred<T = void>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** Streams the verdict part, then waits for `gate` before the rest. */
function streamingAdapters(gate: Promise<void>, cloud = vi.fn()) {
  const calls = { stream: 0, single: 0 };
  const adapters: ModelAdapters = {
    isOnDeviceAvailable: async () => true,
    runOnDevice: async () => { calls.single++; return { text: ANSWER }; },
    runOnDeviceStream: async (_p, _s, onText) => {
      calls.stream++;
      const cut = ANSWER.indexOf('"redFlags"');
      onText(ANSWER.slice(0, cut));
      await gate;
      onText(ANSWER);
      return { text: ANSWER };
    },
    runHybrid: async () => { cloud(); throw new Error("never"); },
    runCloud: async () => { cloud(); throw new Error("never"); },
  };
  return { adapters, calls, cloud };
}

describe("Phase 8: early on-device verdict in the extension", () => {
  it("answers with the early verdict (late: true), then the full on-device result; same verdict, nothing sent", async () => {
    const gate = deferred();
    const { adapters, calls, cloud } = streamingAdapters(gate.promise);
    const h = createOffscreenHandler({ adapters, ...status, onDeviceTimeoutMs: 5000 });
    const res = await h.handle({ target: "offscreen", type: "offscreen:check", id: "m1", text: S02, site: "whatsapp", settings: { askBeforeCloud: true } });
    expect(res).toMatchObject({ ok: true, late: true });
    if (!res.ok) return;
    expect(res.result.partial).toBe(true);
    expect(res.result.source).toBe("on-device");
    expect(res.result.verdict).toBe("scam");
    expect("cloudPreview" in res).toBe(false); // the late answer brings it, masked with Nano's names too
    const late = h.handle({ target: "offscreen", type: "offscreen:check-late", id: "m1" });
    gate.resolve();
    const up = await late;
    expect(up.ok).toBe(true);
    if (!up.ok) return;
    expect(up.result.partial).toBeUndefined();
    expect(up.result.verdict).toBe("scam");
    expect(up.result.advice).toBe("Do not share the code with anyone.");
    expect(up.replaced).toEqual({ verdict: "scam", source: "on-device" });
    expect(up.askFirst).toBe(true);
    expect(up.cloudPreview).toBeTruthy();
    expect(calls).toEqual({ stream: 1, single: 0 });
    expect(cloud).not.toHaveBeenCalled();
  });

  it("the next message waits for the model until the first one's details are written (one Nano call at a time)", async () => {
    const gate = deferred();
    const { adapters, calls } = streamingAdapters(gate.promise);
    const h = createOffscreenHandler({ adapters, ...status, onDeviceTimeoutMs: 5000 });
    await h.handle({ target: "offscreen", type: "offscreen:check", id: "a", text: S02, site: "whatsapp" });
    let second = false;
    const p2 = h.handle({ target: "offscreen", type: "offscreen:check", id: "b", text: S02 + " ", site: "whatsapp" }).then((r) => { second = true; return r; });
    await new Promise((r) => setTimeout(r, 20));
    expect(second).toBe(false);
    expect(calls.stream).toBe(1);
    gate.resolve();
    await p2;
    expect(calls.stream).toBe(2);
  });

  it("family-linked laptops wait for the full result (the masked alert uses Nano's names)", async () => {
    const gate = deferred();
    gate.resolve();
    const { adapters } = streamingAdapters(gate.promise);
    const h = createOffscreenHandler({ adapters, ...status, onDeviceTimeoutMs: 5000 });
    const res = await h.handle({ target: "offscreen", type: "offscreen:check", id: "f", text: S02, site: "whatsapp", family: { deviceLabel: "Ammi laptop" } });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.result.partial).toBeUndefined();
    expect("late" in res && res.late).toBeFalsy();
    expect("alert" in res && res.alert).toBeTruthy();
  });

  it("a reassurance-only message never waits for the model (its verdict can't change)", async () => {
    const run = vi.fn();
    const adapters: ModelAdapters = {
      isOnDeviceAvailable: async () => true,
      runOnDevice: async () => { run(); return { text: ANSWER }; },
      runOnDeviceStream: async () => { run(); return { text: ANSWER }; },
      runHybrid: async () => { run(); throw new Error("never"); },
      runCloud: async () => { run(); throw new Error("never"); },
    };
    const h = createOffscreenHandler({ adapters, ...status });
    const res = await h.handle({ target: "offscreen", type: "offscreen:check", id: "p", text: PAID_BACK, site: "whatsapp" });
    expect(res).toMatchObject({ ok: true, result: { verdict: "safe", source: "rules" } });
    expect(run).not.toHaveBeenCalled();
  });

  it("the card says the verdict is in and the details are still coming (no Nano advice block yet)", () => {
    const html = cardMarkup({
      kind: "verdict", result: { verdict: "scam", confidence: 0.9, category: "fake_prize", redFlags: [], advice: "Don't send any fee.", language: "en", source: "on-device", latencyMs: 4200, signals: [], stage: 1, partial: true },
      linksOff: false, linkCount: 0, askBeforeCloud: true, cloudEnabled: true, expanded: true, opinion: { status: "idle" }, pending: true,
    });
    expect(html).toContain("Checked on this laptop, details still coming");
    expect(html).not.toContain("What the check on this laptop said");
  });
});

describe("Phase 8: streamed on-device adapter guards", () => {
  const chunk = (text: string, src = "on_device") => ({ inferenceSource: src, text: () => text });
  it("refuses before the SDK sees the text when Gemini Nano isn't available", async () => {
    const model = vi.fn();
    const run = createOnDeviceStream({ status: async () => "downloadable", model });
    await expect(run("raw text", {}, () => undefined)).rejects.toThrow(/unavailable/);
    expect(model).not.toHaveBeenCalled();
  });
  it("passes the growing text on and returns the full answer", async () => {
    const seen: string[] = [];
    const run = createOnDeviceStream({
      status: async () => "available",
      model: () => ({
        generateContentStream: async () => ({
          stream: (async function* () { yield chunk('{"verdict":'); yield chunk('"safe"}'); })(),
          response: Promise.resolve(chunk('{"verdict":"safe"}')),
        }),
      }),
    });
    expect(await run("p", {}, (t) => seen.push(t))).toEqual({ text: '{"verdict":"safe"}' });
    expect(seen).toEqual(['{"verdict":', '{"verdict":"safe"}']);
  });
  it("discards a stream that didn't run on the device", async () => {
    const run = createOnDeviceStream({
      status: async () => "available",
      model: () => ({ generateContentStream: async () => ({ stream: (async function* () { yield chunk("{}", "in_cloud"); })(), response: Promise.resolve(chunk("{}", "in_cloud")) }) }),
    });
    await expect(run("p", {}, () => undefined)).rejects.toThrow(/did not run on-device/);
  });
});
