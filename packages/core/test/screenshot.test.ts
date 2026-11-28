import { checkScreenshot, normalizeBox, ScreenshotUnavailable, SCREENSHOT_FALLBACK_ADVICE } from "../src/screenshot.ts";
import { screenshotSchema } from "../src/schema.ts";
import type { ImageInput, ModelAdapters } from "../src/types.ts";
import { assert, assertRejects, eq, test } from "./harness.ts";

const image: ImageInput = { mimeType: "image/png", base64: "iVBORw0KGgo=" };
const never = (name: string) => async (): Promise<never> => { throw new Error(`${name} must not be called`); };

function adapters(reply: unknown, extra: Partial<ModelAdapters> = {}) {
  const calls = { image: 0, cloud: 0 };
  const models: ModelAdapters = {
    isOnDeviceAvailable: async () => true,
    runOnDevice: never("runOnDevice"),
    runHybrid: never("runHybrid"),
    runCloud: async () => { calls.cloud++; throw new Error("runCloud must not be called"); },
    runOnDeviceImage: async (_p, img, schema) => {
      calls.image++;
      assert(img === image && schema === screenshotSchema, "image and schema passed through");
      return { text: typeof reply === "string" ? reply : JSON.stringify(reply) };
    },
    ...extra,
  };
  return { models, calls };
}

const design = {
  verdict: "scam", confidence: 0.88, advice: "Check your own balance first.",
  findings: [
    { finding: "The time says 14:72", why: "That time doesn't exist.", area: "time", box: [10, 20, 30, 6] },
    { finding: "The amount uses a different font", why: "It may have been typed on.", area: "amount" },
    { finding: "Phone clock shows 9:41", why: "It doesn't match the receipt time.", area: "status_bar", box: [0.7, 0.01, 0.25, 0.04] },
  ],
};

test("screenshot privacy: only runOnDeviceImage is called; result is on-device with 3 findings", async () => {
  const { models, calls } = adapters(design);
  const r = await checkScreenshot(image, models);
  eq(r.findings.length, 3, "3 findings");
  eq(r.source, "on-device", "source");
  eq(r.stamp, "check_first", "always check first");
  eq(r.editSignal, "looks_edited", "scam = looks edited");
  eq(calls.image, 1, "one image call");
  eq(calls.cloud, 0, "no cloud");
  assert(JSON.stringify(r.findings[0].box) === "[10,20,30,6]", "percent box kept");
  assert(r.findings[1].box === undefined, "no box → pin rail");
  assert(JSON.stringify(r.findings[2].box) === "[70,1,25,4]", `0..1 box scaled to percent: ${JSON.stringify(r.findings[2].box)}`);
});

test("screenshot: unavailable adapters reject with ScreenshotUnavailable and never touch the cloud", async () => {
  const { models, calls } = adapters(design);
  const noImage: ModelAdapters = { ...models, runOnDeviceImage: undefined };
  await assertRejects(() => checkScreenshot(image, noImage), (e) => e instanceof ScreenshotUnavailable && e.reason === "on_device_unavailable", "missing method");
  const off = adapters(design, { isOnDeviceImageAvailable: async () => false });
  await assertRejects(() => checkScreenshot(image, off.models), (e) => e instanceof ScreenshotUnavailable, "image input off");
  eq(off.calls.image, 0, "image adapter not called when unavailable");
  const nano = adapters(design, { isOnDeviceAvailable: async () => false });
  await assertRejects(() => checkScreenshot(image, nano.models), (e) => e instanceof ScreenshotUnavailable, "no availability method: falls back to isOnDeviceAvailable");
  eq(calls.cloud + off.calls.cloud + nano.calls.cloud, 0, "runCloud never called");
  await assertRejects(() => checkScreenshot({ mimeType: "image/gif" as "image/png", base64: "x" }, models), (e) => e instanceof TypeError, "gif rejected");
});

test("screenshot normalisation: 4 findings max, unknown area → other, bad boxes dropped, safe stays check-first", async () => {
  const six = Array.from({ length: 6 }, (_, i) => ({ finding: `f${i}`, why: "w", area: i === 0 ? "banner" : "date", box: i === 1 ? [90, 10, 30, 5] : undefined }));
  const r = await checkScreenshot(image, adapters({ verdict: "safe", confidence: 95, findings: six, advice: "" }).models);
  eq(r.findings.length, 4, "kept 4");
  eq(r.findings[0].area, "other", "unknown area");
  eq(r.findings[1].box, undefined, "box beyond 100% dropped");
  eq(r.confidence, 0.95, "percent confidence clamped");
  eq(r.verdict, "safe", "verdict kept for history");
  eq(r.editSignal, "no_edits_found", "safe = no edits found");
  eq(r.stamp, "check_first", "never a green stamp");
  eq(r.advice, SCREENSHOT_FALLBACK_ADVICE, "fallback advice");
  const junkVerdict = await checkScreenshot(image, adapters({ verdict: "maybe", findings: "x" }).models);
  eq(junkVerdict.verdict, "suspicious", "unknown verdict"); eq(junkVerdict.findings.length, 0, "non-array findings");
});

test("screenshot: broken JSON rejects (UI shows the error state)", async () => {
  await assertRejects(() => checkScreenshot(image, adapters("```json {verdict:").models), (e) => e instanceof Error && !(e instanceof ScreenshotUnavailable), "parse error");
});

test("normalizeBox rules", () => {
  eq(normalizeBox([10, 10, 1, 10]), undefined, "w < 2");
  eq(normalizeBox([-1, 10, 10, 10]), undefined, "negative");
  eq(normalizeBox([10, 10, 10]), undefined, "3 numbers");
  eq(normalizeBox([10, "a", 10, 10]), undefined, "non-number");
  eq(JSON.stringify(normalizeBox({ x: 5, y: 5, w: 20, h: 10 })), "[5,5,20,10]", "object form");
  eq(JSON.stringify(normalizeBox([0, 0, 100, 100])), "[0,0,100,100]", "full image");
});
