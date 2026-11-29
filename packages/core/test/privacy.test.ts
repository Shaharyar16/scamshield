// PRIVACY INVARIANT: no unmasked user text may reach a code path that can run in the cloud.
// runHybrid (PREFER_ON_DEVICE, may fall back to cloud) and runCloud (ONLY_IN_CLOUD) must never see
// any fixture's PII. Only runOnDevice (ONLY_ON_DEVICE) may see raw text, and only when Nano is available.
import { checkMessage, secondOpinion, modelCanChangeVerdict } from "../src/router.ts";
import { analyzeHeuristics } from "../src/heuristics.ts";
import { verdictPrompt } from "../src/prompts.ts";
import type { CheckOutput } from "../src/router.ts";
import { assert, eq, fixtures, leaks, messageBlock, recorder, test, type Fixture, type Recorder } from "./harness.ts";

const piiFixtures = fixtures.filter((f) => f.pii?.length);
/** Does stage 1 run for this text? (Plain chat and reassurance-only messages are answered by the rules.) */
const usesModel = (t: string) => { const h = analyzeHeuristics(t); return h.needsModel && modelCanChangeVerdict(h); };

/** The on-device mock returns the fixture's real names (as Nano would), or none (worst case). */
const reply = (f: Fixture, giveNames: boolean) => () => ({
  verdict: f.label, confidence: 0.9, category: f.category ?? "other", redFlags: [], advice: "Check another way.",
  names: giveNames ? (f.pii ?? []).filter((p) => !/\d|[۰-۹]|@/.test(p)) : [], language: f.lang ?? "en",
});

function assertNoPii(rec: Recorder, f: Fixture, where: string) {
  for (const prompt of [...rec.hybrid, ...rec.cloud]) {
    const msg = messageBlock(prompt);
    for (const p of f.pii ?? []) assert(!leaks(msg, p), `${where} ${f.id}: "${p}" reached a cloud-capable adapter:\n${msg}`);
  }
}

async function runAll(f: Fixture, rec: Recorder): Promise<CheckOutput> {
  const out = await checkMessage(f.text, rec.models);
  if (out.result.verdict !== "safe" || out.result.stage === 1) await secondOpinion(f.text, out.result, out.names, rec.models);
  return out;
}

test("privacy: the verdict prompt template itself contains no real-looking name or number", () => {
  const template = verdictPrompt("MESSAGE", []).replace(/"""[\s\S]*"""/, "");
  for (const f of piiFixtures) for (const p of f.pii!) assert(!leaks(template, p), `template contains "${p}"`);
  assert(!/\d{4}/.test(template), "template has no digit runs");
});

test("privacy: on-device UNAVAILABLE — every fixture: hybrid/cloud never see PII, runOnDevice never called", async () => {
  for (const f of fixtures) {
    const rec = recorder({ available: false, reply: reply(f, true) });
    const out = await runAll(f, rec);
    eq(rec.onDevice.length, 0, `${f.id}: runOnDevice called while unavailable`);
    assertNoPii(rec, f, "unavailable");
    const h = analyzeHeuristics(f.text);
    eq(out.result.source, usesModel(f.text) ? "cloud" : "rules", `${f.id}: source`);
    if (usesModel(f.text)) {
      eq(rec.hybrid.length, 1, `${f.id}: one hybrid call`);
      assert(out.result.sentToCloud !== undefined && !(f.pii ?? []).some((p) => leaks(out.result.sentToCloud!, p)), `${f.id}: sentToCloud masked`);
    } else {
      eq(rec.hybrid.length + rec.cloud.length, 0, `${f.id}: ordinary chat calls no model`);
    }
  }
});

test("privacy: on-device unavailable but the SDK reports it ran on-device anyway — still masked, labelled on-device", async () => {
  for (const f of piiFixtures) {
    const rec = recorder({ available: false, hybridRanOnDevice: true, reply: reply(f, false) });
    const out = await checkMessage(f.text, rec.models);
    assertNoPii(rec, f, "hybrid-on-device");
    if (out.result.stage === 1) {
      eq(out.result.source, "on-device", `${f.id}: source from inferenceSource`);
      eq(out.result.sentToCloud, undefined, `${f.id}: nothing left the device`);
    }
  }
});

test("privacy: on-device AVAILABLE — raw text only to runOnDevice; second opinion masked even when Nano finds no names", async () => {
  for (const giveNames of [true, false]) {
    for (const f of fixtures) {
      const rec = recorder({ available: true, reply: reply(f, giveNames) });
      const out = await runAll(f, rec);
      eq(rec.hybrid.length, 0, `${f.id}: no hybrid call when on-device works`);
      assertNoPii(rec, f, `available(names=${giveNames})`);
      const h = analyzeHeuristics(f.text);
      eq(out.result.source, usesModel(f.text) ? "on-device" : "rules", `${f.id}: source`);
      eq(rec.onDevice.length, usesModel(f.text) ? 1 : 0, `${f.id}: on-device calls`);
      eq(out.result.sentToCloud, undefined, `${f.id}: stage 1 sent nothing`);
    }
  }
});

test("privacy: Nano crashes mid-call — the hybrid fallback only gets masked text", async () => {
  for (const f of piiFixtures) {
    const rec = recorder({ available: true, onDeviceThrows: true, reply: reply(f, false) });
    const out = await checkMessage(f.text, rec.models, { onDeviceRetryDelayMs: 0 });
    eq(rec.onDevice.length, usesModel(f.text) ? 2 : 0, `${f.id}: one retry, never more`);
    assertNoPii(rec, f, "crash-fallback");
    if (out.result.stage === 1) eq(out.result.source, "cloud", `${f.id}: fallback labelled cloud`);
  }
});

test("privacy: safe short chats are answered by the rules and never reach a model", async () => {
  const short = fixtures.filter((f) => f.label === "safe" && f.text.length < 40);
  assert(short.length >= 5, "enough short safe fixtures");
  for (const f of short) {
    for (const available of [true, false]) {
      const rec = recorder({ available });
      const out = await checkMessage(f.text, rec.models);
      eq(out.result.source, "rules", `${f.id}: source`);
      eq(out.result.reason, "ordinary", `${f.id}: reason`);
      eq(rec.onDevice.length + rec.hybrid.length + rec.cloud.length, 0, `${f.id}: no model calls`);
    }
  }
});
