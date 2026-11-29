import { describe, expect, it, vi } from "vitest";
import { checkScreenshot, ScreenshotUnavailable, type ModelAdapters } from "@scamshield/core";
import { fileProblem, fitWithin, MAX_BYTES } from "./image";
import { announceResult, maskFindingText, runScreenshotCheck, screenshotHistoryRecord, screenshotLogEntry } from "./screenshotCheck";

const IMAGE = { mimeType: "image/png" as const, base64: "iVBORw0KGgo=" };
const DESIGN = JSON.stringify({
  verdict: "scam",
  confidence: 0.9,
  findings: [
    { finding: "The amount is in a different font.", why: "Edited numbers rarely match.", area: "amount", box: [20, 30, 60, 8] },
    { finding: "The time says 14:72, which doesn't exist.", why: "Apps generate real times.", area: "time" },
    { finding: "The phone clock says 9:41 but the payment is in the afternoon.", why: "Taken before it happened.", area: "status_bar" },
  ],
  advice: "Don't hand anything over until the money shows in your own account.",
});

function adapters(over: Partial<ModelAdapters> = {}) {
  const never = vi.fn(async () => {
    throw new Error("must not be called");
  });
  const a: ModelAdapters = {
    isOnDeviceAvailable: async () => true,
    runOnDevice: never,
    runHybrid: never,
    runCloud: never,
    isOnDeviceImageAvailable: async () => true,
    runOnDeviceImage: vi.fn(async () => ({ text: DESIGN })),
    ...over,
  };
  return { a, never };
}

describe("screenshot check (web)", () => {
  it("runs only the on-device image adapter and never the cloud", async () => {
    const { a, never } = adapters();
    const out = await runScreenshotCheck(IMAGE, { imageStatus: async () => "available", check: (img) => checkScreenshot(img, a) });
    expect(out.kind).toBe("result");
    if (out.kind !== "result") return;
    expect(out.result.findings).toHaveLength(3);
    expect(out.result.source).toBe("on-device");
    expect(never).not.toHaveBeenCalled();
  });

  it("reports the model state instead of checking when images can't run here", async () => {
    const check = vi.fn();
    for (const status of ["downloading", "downloadable", "unavailable"] as const) {
      expect(await runScreenshotCheck(IMAGE, { imageStatus: async () => status, check })).toEqual({ kind: "not-ready", status });
    }
    expect(check).not.toHaveBeenCalled();
    const { a, never } = adapters({ runOnDeviceImage: undefined });
    const out = await runScreenshotCheck(IMAGE, { imageStatus: async () => "available", check: (img) => checkScreenshot(img, a) });
    expect(out).toEqual({ kind: "not-ready", status: "unavailable" });
    expect(never).not.toHaveBeenCalled();
    expect(new ScreenshotUnavailable()).toBeInstanceOf(Error);
  });

  it("maps junk JSON to the error state", async () => {
    const { a } = adapters({ runOnDeviceImage: async () => ({ text: "```json {verdict:" }) });
    const out = await runScreenshotCheck(IMAGE, { imageStatus: async () => "available", check: (img) => checkScreenshot(img, a) });
    expect(out.kind).toBe("error");
  });

  it("stores no image data in history or the log", async () => {
    const { a } = adapters();
    const r = await checkScreenshot(IMAGE, a);
    const rec = screenshotHistoryRecord(r);
    expect(rec).toMatchObject({ kind: "screenshot", preview: "Payment screenshot", source: "on-device", stage: 1, category: "fake_payment" });
    const json = JSON.stringify([rec, screenshotLogEntry(r, "available")]);
    expect(json).not.toContain(IMAGE.base64);
    expect(json).not.toMatch(/base64|inlineData|objectUrl/);
    expect(screenshotLogEntry(r, "available").calls[0]).toMatchObject({ mode: "ONLY_ON_DEVICE", bytesSent: 0 });
  });

  it("masks payer names and numbers that findings quote before history keeps them (privacy audit L4)", () => {
    const r = {
      verdict: "scam" as const,
      editSignal: "looks_edited" as const,
      stamp: "check_first" as const,
      confidence: 0.9,
      source: "on-device" as const,
      stage: 1 as const,
      latencyMs: 900,
      findings: [
        { finding: "The receiver name Zorawar looks pasted in a different font.", why: "x", area: "name" as const },
        { finding: "Sent to Zorawar Khan, account 0311 0000482.", why: "x", area: "name" as const },
        { finding: "The amount is in a different font.", why: "x", area: "amount" as const },
      ],
      advice: "Ask Zorawar to wait until the money shows in your own account.",
    };
    const rec = screenshotHistoryRecord(r as Parameters<typeof screenshotHistoryRecord>[0]);
    const json = JSON.stringify(rec);
    expect(json).not.toContain("Zorawar");
    expect(json).not.toContain("0000482");
    expect(rec.flagReasons?.[2]).toBe("The amount is in a different font.");
    expect(maskFindingText("The JazzCash logo is blurry.")).toBe("The JazzCash logo is blurry.");
  });

  it("announces the result", () => {
    expect(announceResult("Looks edited", 3)).toBe("Check first. Looks edited. 3 things to look at.");
  });
});

describe("image preparation (pure parts)", () => {
  it("fits 3000x6000 inside 1024 and never upscales", () => {
    expect(fitWithin(3000, 6000)).toEqual({ width: 512, height: 1024 });
    expect(fitWithin(400, 800)).toEqual({ width: 400, height: 800 });
  });
  it("accepts only PNG/JPEG up to 10 MB", () => {
    expect(fileProblem({ type: "image/png", size: 1000 })).toBeNull();
    expect(fileProblem({ type: "image/jpeg", size: MAX_BYTES })).toBeNull();
    expect(fileProblem({ type: "image/gif", size: 10 })).toBe("wrong_type");
    expect(fileProblem({ type: "image/png", size: MAX_BYTES + 1 })).toBe("too_large");
  });

  it("reports a Gemini Nano timeout as a timeout, not as 'this laptop can't'", async () => {
    const out = await runScreenshotCheck(IMAGE, {
      imageStatus: async () => "available",
      check: async () => {
        throw new ScreenshotUnavailable("timeout");
      },
    });
    expect(out).toEqual({ kind: "timeout" });
  });
});
