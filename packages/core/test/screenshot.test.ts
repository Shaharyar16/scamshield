import { checkScreenshot, normalizeBox, ScreenshotUnavailable, SCREENSHOT_FALLBACK_ADVICE, hasImpossibleTime, hasImpossibleDate, plausibleFinding, normalizeScreenshot } from "../src/screenshot.ts";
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

test("screenshot normalisation: 3 findings max, unknown area → other, bad boxes dropped, safe stays check-first", async () => {
  const six = Array.from({ length: 6 }, (_, i) => ({ finding: `f${i}`, why: "w", area: i === 0 ? "banner" : "amount", box: i === 1 ? [90, 10, 30, 5] : undefined }));
  const r = await checkScreenshot(image, adapters({ verdict: "safe", confidence: 95, findings: six, advice: "" }).models);
  eq(r.findings.length, 3, "kept 3");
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

// Screenshot speed and invented findings (orchestrator, after QA round 4) -------------------------------

test("screenshot: impossible times and dates are detected deterministically", () => {
  for (const t of ["Time 14:72", "at 25:10", "9:60 pm"]) assert(hasImpossibleTime(t), t);
  for (const t of ["14:59", "9:41", "00:00", "Rs 25,000", "TX-00213"]) assert(!hasImpossibleTime(t), t);
  for (const t of ["31 Feb", "Feb 30", "32 March", "31st Apr", "0 Jan"]) assert(hasImpossibleDate(t), t);
  for (const t of ["29 Nov 2026", "Feb 29", "31 Dec", "Nov 2026", "29 Nov"]) assert(!hasImpossibleDate(t), t);
});

test("screenshot: invented findings are dropped (echoed examples, 'future' dates, unquoted impossible times)", () => {
  const keep = (finding: string, why: string, area: string) => plausibleFinding({ finding, why, area: area as never });
  assert(keep("Impossible time (14:72)", "Minutes only go to 59.", "time"), "real impossible time");
  assert(keep("Phone clock says 9:41, payment says 14:72", "Taken before the payment.", "status_bar"), "status bar");
  assert(keep("Amount is in a different font", "Edited numbers rarely match the app's font.", "amount"), "font");
  // A quoted impossible date stays: core can't read the image, so the prompt no longer contains "31 Feb" to echo.
  assert(keep("Impossible date (31 Feb)", "That day doesn't exist.", "date"), "a quoted impossible date stays");
  assert(!keep("Date is 29 Nov 2026", "2026 is in the future.", "date"), "future reasoning");
  assert(!keep("The date is in the future", "Payments can't be made in the future.", "other"), "future, any area");
  assert(!keep("Impossible time", "The time can't exist.", "time"), "claims an impossible time but quotes none");
  assert(!keep("Time looks wrong", "Odd time.", "time"), "vague time finding");
  assert(!keep("Invalid date shown", "The date does not exist.", "other"), "unquoted impossible date in another area");
});

test("screenshot: the orchestrator's bad Nano answer is cleaned up; a 'scam' with nothing left is 'can't confirm'", () => {
  const r = normalizeScreenshot({ verdict: "scam", confidence: 0.9, findings: [
    { finding: "Impossible date", why: "The date shown can't exist.", area: "date" },
    { finding: "Date 29 Nov 2026", why: "2026 is in the future.", area: "date" },
  ] });
  eq(r.findings.length, 0, "both invented findings dropped");
  eq(r.verdict, "suspicious", "nothing believable left");
  eq(r.editSignal, "cant_confirm", "edit signal");
  const ok = normalizeScreenshot({ verdict: "scam", confidence: 0.8, findings: [
    { finding: "Impossible time 14:72", why: "Minutes only go to 59.", area: "time" },
    { finding: "Amount uses a different font", why: "Looks pasted in.", area: "amount" },
    { finding: "Phone clock 9:41 is before the payment time", why: "Screenshot taken before paying.", area: "status_bar" },
    { finding: "Logo missing", why: "Real receipts show it.", area: "logo" },
  ] });
  eq(ok.findings.length, 3, "max 3");
  eq(ok.verdict, "scam", "kept");
  eq(ok.advice, SCREENSHOT_FALLBACK_ADVICE, "fixed advice (not asked of the model)");
});

test("screenshot schema: max 3 findings, no boxes, no advice (shorter output on CPU)", () => {
  const items = (screenshotSchema.properties.findings as { maxItems?: number; items: { properties: Record<string, unknown> } });
  eq(items.maxItems, 3, "maxItems");
  assert(!("box" in items.items.properties), "no box");
  assert(!("advice" in screenshotSchema.properties), "no advice");
});
