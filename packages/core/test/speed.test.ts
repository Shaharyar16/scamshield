// Phase 8 speed pass: the streamed early verdict, and skipping Gemini Nano when its answer can't change the verdict.
// PRIVACY: runOnDeviceStream is an ONLY_ON_DEVICE adapter like runOnDevice: raw text only, only when available.
import { checkMessage, earlyVerdictFields, modelCanChangeVerdict, calibrateVerdict, normalizeVerdict } from "../src/router.ts";
import { analyzeHeuristics } from "../src/heuristics.ts";
import type { CheckResult, ModelAdapters } from "../src/types.ts";
import { assert, eq, fixture, fixtures, leaks, messageBlock, test, type Fixture } from "./harness.ts";

const reply = (o: object = {}) => ({ verdict: "scam", confidence: 0.9, category: "fake_prize", redFlags: [{ quote: "Congratulations", reason: "A prize you never entered." }], advice: "Don't send anything.", names: [], language: "en", ...o });

interface StreamRec {
  models: ModelAdapters;
  stream: string[];
  onDevice: string[];
  hybrid: string[];
  cloud: string[];
}

/** Mock adapters whose stream sends the JSON a few characters at a time (like Gemini Nano does). */
function streaming(o: { available?: boolean; text?: string; failAfter?: number; failBefore?: boolean; chunk?: number; hang?: boolean } = {}): StreamRec {
  const rec: StreamRec = { stream: [], onDevice: [], hybrid: [], cloud: [], models: undefined as unknown as ModelAdapters };
  const available = o.available ?? true;
  const text = o.text ?? JSON.stringify(reply());
  rec.models = {
    isOnDeviceAvailable: async () => available,
    runOnDevice: async (p) => { rec.onDevice.push(p); if (!available) throw new Error("runOnDevice while unavailable"); return { text }; },
    runOnDeviceStream: async (p, _schema, onText) => {
      rec.stream.push(p);
      if (!available) throw new Error("runOnDeviceStream while unavailable");
      if (o.failBefore) throw new Error("session crashed");
      const step = o.chunk ?? 7;
      for (let i = step; i < text.length + step; i += step) {
        await Promise.resolve();
        if (o.failAfter !== undefined && i > o.failAfter) {
          if (o.hang) await new Promise(() => undefined);
          throw new Error("stream broke");
        }
        onText(text.slice(0, Math.min(i, text.length)));
      }
      return { text };
    },
    runHybrid: async (p) => { rec.hybrid.push(p); return { text, ranOnDevice: false }; },
    runCloud: async (p) => { rec.cloud.push(p); return { text: "{}" }; },
  };
  return rec;
}

test("speed: earlyVerdictFields reads verdict, confidence and category only once each value is complete", () => {
  const full = '{"verdict": "scam", "confidence": 0.95, "category": "fake_prize", "redFlags": [';
  eq(earlyVerdictFields('{"verdict": "sca'), null, "verdict cut off");
  eq(earlyVerdictFields('{"verdict": "scam", "confidence": 0.9'), null, "number may still grow (0.9 -> 0.95)");
  eq(earlyVerdictFields('{"verdict": "scam", "confidence": 0.95, "category": "fake_pr'), null, "category cut off");
  const f = earlyVerdictFields(full);
  assert(f !== null, "complete prefix parses");
  eq(f.verdict, "scam", "verdict");
  eq(f.confidence, 0.95, "confidence");
  eq(f.category, "fake_prize", "category");
  // Any key order, any whitespace.
  const g = earlyVerdictFields('{\n"category":"courier_fee",\n"verdict":"suspicious",\n"confidence":1\n}');
  assert(g !== null && g.category === "courier_fee" && g.verdict === "suspicious" && g.confidence === 1, JSON.stringify(g));
  // Escaped quotes inside a string value are never mistaken for keys.
  eq(earlyVerdictFields('{"redFlags": [{"quote": "\\"verdict\\": \\"safe\\", \\"confidence\\": 1, \\"category\\": \\"none\\""'), null, "escaped text ignored");
});

test("speed: a streamed check sends one early result, then the full one with the SAME verdict, category and confidence", async () => {
  const f = fixture("s01");
  const rec = streaming();
  const early: CheckResult[] = [];
  const out = await checkMessage(f.text, rec.models, { onEarlyResult: (r) => early.push(r) });
  eq(early.length, 1, "one early result");
  const e = early[0];
  eq(e.partial, true, "early result is marked partial");
  eq(out.result.partial, undefined, "final result is not partial");
  eq(e.source, "on-device", "early source");
  eq(e.stage, 1, "early stage");
  eq(e.verdict, out.result.verdict, "verdict unchanged");
  eq(e.category, out.result.category, "category unchanged");
  eq(e.confidence, out.result.confidence, "confidence unchanged");
  assert(e.latencyMs <= out.result.latencyMs, "early comes first");
  assert(e.advice.length > 0, "early has a next step");
  for (const fl of e.redFlags) assert(f.text.toLowerCase().includes(fl.quote.toLowerCase()), `early flag quote in message: ${fl.quote}`);
  eq(rec.stream.length, 1, "one streamed on-device call");
  eq(rec.onDevice.length + rec.hybrid.length + rec.cloud.length, 0, "no other model call");
});

test("speed: early and final verdicts agree for every fixture and every kind of model answer", async () => {
  const answers = [
    { verdict: "scam", confidence: 0.95 }, { verdict: "scam", confidence: 0.6 }, { verdict: "suspicious", confidence: 0.85 },
    { verdict: "suspicious", confidence: 0.5 }, { verdict: "safe", confidence: 0.9 }, { verdict: "scam", confidence: 95 },
  ];
  for (const f of fixtures) {
    if (!analyzeHeuristics(f.text).needsModel) continue;
    for (const a of answers) {
      const rec = streaming({ text: JSON.stringify(reply({ ...a, category: f.category ?? "other", redFlags: [] })), chunk: 5 });
      let early: CheckResult | undefined;
      const out = await checkMessage(f.text, rec.models, { onEarlyResult: (r) => (early = r) });
      if (out.result.source === "rules") continue; // skipped: the model couldn't change the verdict
      assert(early, `${f.id}: early result sent`);
      const msg = `${f.id} ${JSON.stringify(a)}`;
      eq(early.verdict, out.result.verdict, `${msg} verdict`);
      eq(early.category, out.result.category, `${msg} category`);
      eq(early.confidence, out.result.confidence, `${msg} confidence`);
      eq(early.calibrated?.reason, out.result.calibrated?.reason, `${msg} calibration`);
    }
  }
});

test("speed: without onEarlyResult the check makes the usual single (non-streamed) on-device call", async () => {
  const rec = streaming();
  const out = await checkMessage(fixture("s01").text, rec.models);
  eq(rec.stream.length, 0, "no stream");
  eq(rec.onDevice.length, 1, "runOnDevice");
  eq(out.result.source, "on-device", "source");
});

test("speed: the stream breaks after the early verdict: that verdict becomes the result (no retry, nothing sent)", async () => {
  const f = fixture("s01");
  const rec = streaming({ failAfter: 75 });
  let early: CheckResult | undefined;
  const out = await checkMessage(f.text, rec.models, { onEarlyResult: (r) => (early = r), onDeviceRetryDelayMs: 0 });
  assert(early, "early result sent");
  eq(out.result.source, "on-device", "still on-device");
  eq(out.result.verdict, early.verdict, "same verdict");
  eq(out.result.partial, undefined, "final is not partial");
  eq(rec.stream.length, 1, "no retry");
  eq(rec.hybrid.length + rec.cloud.length, 0, "nothing sent to a cloud-capable adapter");
});

test("speed: the stream hangs after the early verdict: the timeout returns that verdict, not a rules-only result", async () => {
  const rec = streaming({ failAfter: 75, hang: true });
  let early: CheckResult | undefined;
  const out = await checkMessage(fixture("s01").text, rec.models, { onEarlyResult: (r) => (early = r), onDeviceTimeoutMs: 30 });
  assert(early, "early result sent");
  eq(out.result.source, "on-device", "on-device");
  eq(out.result.reason, undefined, "not a timeout result");
  eq(rec.hybrid.length + rec.cloud.length, 0, "nothing sent");
});

test("speed: unusable JSON after the early verdict keeps the early verdict", async () => {
  const text = '{"verdict": "scam", "confidence": 0.9, "category": "fake_prize", "redFlags": [{"quote": "Congra';
  const rec = streaming({ text });
  let early: CheckResult | undefined;
  const out = await checkMessage(fixture("s01").text, rec.models, { onEarlyResult: (r) => (early = r) });
  assert(early, "early sent");
  eq(out.result.source, "on-device", "on-device, not model_error");
  eq(out.result.verdict, "scam", "verdict");
});

test("speed: the stream fails before any verdict: one retry, then the masked path as before (privacy)", async () => {
  const f = fixture("s04");
  const rec = streaming({ failBefore: true });
  let early: CheckResult | undefined;
  const out = await checkMessage(f.text, rec.models, { onEarlyResult: (r) => (early = r), onDeviceRetryDelayMs: 0 });
  eq(early, undefined, "no early result");
  eq(rec.stream.length, 2, "one retry");
  eq(rec.hybrid.length, 1, "masked hybrid path");
  for (const p of f.pii ?? []) assert(!leaks(messageBlock(rec.hybrid[0]), p), `"${p}" reached runHybrid`);
  eq(out.result.source, "cloud", "source");
});

test("speed: a listener that throws never breaks the check", async () => {
  const rec = streaming();
  const out = await checkMessage(fixture("s01").text, rec.models, { onEarlyResult: () => { throw new Error("UI bug"); } });
  eq(out.result.source, "on-device", "check finished");
});

test("privacy: the stream adapter never runs when Gemini Nano is unavailable, and cloud-bound prompts are masked (every PII fixture)", async () => {
  for (const f of fixtures.filter((x) => x.pii?.length)) {
    const rec = streaming({ available: false, text: JSON.stringify(reply({ category: f.category ?? "other" })) });
    await checkMessage(f.text, rec.models, { onEarlyResult: () => undefined });
    eq(rec.stream.length + rec.onDevice.length, 0, `${f.id}: no on-device call`);
    for (const prompt of [...rec.hybrid, ...rec.cloud]) for (const p of f.pii!) assert(!leaks(messageBlock(prompt), p), `${f.id}: "${p}" reached a cloud-capable adapter`);
  }
});

test("speed: Gemini Nano is skipped only when no answer could change the verdict (every fixture, every answer)", async () => {
  const answers = ["scam", "suspicious", "safe"].flatMap((verdict) => [0.3, 0.75, 0.95].map((confidence) => ({ verdict, confidence })));
  let skipped = 0;
  for (const f of fixtures) {
    const h = analyzeHeuristics(f.text);
    if (!h.needsModel || modelCanChangeVerdict(h)) continue;
    skipped++;
    // Proof: whatever the model says, calibration ends at "safe".
    for (const a of answers) {
      const v = calibrateVerdict(normalizeVerdict({ ...reply({ category: "other" }), ...a }, f.text), h);
      eq(v.verdict, "safe", `${f.id} ${JSON.stringify(a)}`);
    }
    const rec = streaming();
    const out = await checkMessage(f.text, rec.models, { onEarlyResult: () => undefined });
    eq(rec.stream.length + rec.onDevice.length + rec.hybrid.length + rec.cloud.length, 0, `${f.id}: no model call`);
    eq(out.result.verdict, "safe", `${f.id} verdict`);
    eq(out.result.source, "rules", `${f.id} source`);
    eq(out.result.reason, "ordinary", `${f.id} reason`);
    eq(f.label, "safe", `${f.id} is a safe fixture`);
  }
  assert(skipped >= 8, `expected the reassurance / harmless-link fixtures to skip, got ${skipped}`);
});

test("speed: messages with any warning sign, a Remote Config keyword or Urdu script still go to the model", () => {
  const withSign = (f: Fixture) => analyzeHeuristics(f.text);
  for (const f of fixtures.filter((x) => x.label !== "safe")) {
    const h = withSign(f);
    if (h.needsModel) assert(modelCanChangeVerdict(h), `${f.id} must reach the model`);
  }
  const urdu = fixtures.filter((f) => f.lang === "urdu").map(withSign).filter((h) => h.needsModel);
  for (const h of urdu) assert(modelCanChangeVerdict(h), "Urdu script keeps the model (and its language escalation)");
  const kw = analyzeHeuristics("I paid you back the Rs 2,000 yesterday, check your account. Also the lottery thing.", ["lottery"]);
  if (kw.needsModel) assert(modelCanChangeVerdict(kw), "a Remote Config keyword keeps the model");
});

test("speed: the warm-up answer is one boolean (it only loads Gemini Nano) and holds no user data", async () => {
  const { warmupSchema } = await import("../src/schema.ts");
  const { warmupPrompt } = await import("../src/prompts.ts");
  eq(Object.keys(warmupSchema.properties).join(","), "ok", "one field");
  eq(warmupSchema.properties.ok.type, "boolean", "boolean");
  assert(!/\d/.test(warmupPrompt), "no numbers in the warm-up prompt");
});

test("speed: a stream that times out before the verdict never sends an early result afterwards", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const text = JSON.stringify(reply());
  const models: ModelAdapters = {
    isOnDeviceAvailable: async () => true,
    runOnDevice: async () => ({ text }),
    runOnDeviceStream: async (_p, _s, onText) => { await gate; onText(text); return { text }; },
    runHybrid: async () => { throw new Error("never"); },
    runCloud: async () => { throw new Error("never"); },
  };
  const early: CheckResult[] = [];
  const out = await checkMessage(fixture("s01").text, models, { onEarlyResult: (r) => early.push(r), onDeviceTimeoutMs: 10 });
  eq(out.result.reason, "model_timeout", "rules-only after the timeout");
  release();
  await new Promise((r) => setTimeout(r, 5));
  eq(early.length, 0, "no early result after checkMessage returned");
});
