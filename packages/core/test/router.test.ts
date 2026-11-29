import { checkMessage, secondOpinion, parseJson, shouldEscalate, cloudGate, CloudDisabled, PrivacyViolation } from "../src/router.ts";
import type { ModelAdapters } from "../src/types.ts";
import { assert, assertRejects, eq, fixture, recorder, test } from "./harness.ts";

const verdict = (o: object = {}) => ({ verdict: "scam", confidence: 0.9, category: "family_emergency", redFlags: [], advice: "Call him on his old number.", names: [], language: "en", ...o });

test("on-device path: raw text allowed, labelled on-device, hallucinated quotes dropped", async () => {
  const models: ModelAdapters = {
    isOnDeviceAvailable: async () => true,
    runOnDevice: async () => ({ text: "```json\n" + JSON.stringify(verdict({ category: "account_blocked", redFlags: [{ quote: "BLOCKED in 2 hours", reason: "Rushes you." }, { quote: "not in message", reason: "x" }] })) + "\n```" }),
    runHybrid: async () => { throw new Error("hybrid must not be called when on-device works"); },
    runCloud: async () => { throw new Error("cloud must not be called"); },
  };
  const out = await checkMessage(fixture("s03").text, models);
  eq(out.result.source, "on-device", "source");
  assert(!out.result.redFlags.some((f) => f.quote === "not in message"), "hallucinated quote dropped");
  assert(out.result.redFlags.some((f) => f.quote === "4-digit PIN"), "the PIN ask Nano left out is added with the rules' exact quote");
  eq(out.result.sentToCloud, undefined, "nothing sent to cloud");
  eq(out.result.reason, undefined, "no rules reason when a model ran");
});

test("masked path: red-flag quotes with placeholders are unmasked locally and kept", async () => {
  const f = fixture("s04");
  const rec = recorder({ available: false, reply: () => verdict({ redFlags: [{ quote: "my new number [PHONE_1]", reason: "A new number asking for money." }], advice: "Call [PERSON_1] on the old number.", names: ["[PERSON_1]"] }) });
  const out = await checkMessage(f.text, rec.models);
  eq(out.result.source, "cloud", "source");
  // The model's flag (unmasked on the client) overlaps the rules' "new number": it takes the rule's quote and label.
  assert(out.result.redFlags.some((f) => f.quote === "new number"), JSON.stringify(out.result.redFlags));
  assert(out.result.redFlags.some((f) => f.quote.includes("0110 0000 4455")), `money-to-number flag quotes the raw account on the client`);
  assert(!out.result.redFlags.some((f) => f.quote.includes("[")), "no placeholders left in quotes");
  eq(out.result.advice, "Call Bilal on the old number.", "advice unmasked on the client");
  assert(out.names.includes("Bilal") && !out.names.some((n) => n.startsWith("[")), `names are local, not placeholders: ${out.names}`);
});

test("on-device path: names = model names present in the message + locally detected", async () => {
  const rec = recorder({ available: true, reply: () => verdict({ names: ["Hamza", "Imaginary"] }) });
  const out = await checkMessage(fixture("s05").text, rec.models);
  assert(out.names.includes("Hamza") && !out.names.includes("Imaginary"), `names ${out.names}`);
});

test("rules-only reasons: ordinary, on_device_unavailable, cloud_not_allowed, model_error", async () => {
  eq((await checkMessage("ok see you at 5", recorder({ available: true }).models)).result.reason, "ordinary", "ordinary");
  const s = fixture("s01").text;
  const off = await checkMessage(s, recorder({ available: false }).models, { cloudEscalationEnabled: false });
  eq(off.result.reason, "on_device_unavailable", "remote config off");
  eq(off.result.source, "rules", "rules source");
  eq(off.result.verdict, "scam", "rules verdict still catches it");
  eq(off.result.category, "fake_prize", "rules category");
  eq((await checkMessage(s, recorder({ available: false }).models, { askBeforeCloud: true })).result.reason, "cloud_not_allowed", "ask first");
  eq((await checkMessage(s, recorder({ available: true, onDeviceThrows: true }).models, { askBeforeCloud: true, onDeviceRetryDelayMs: 0 })).result.reason, "model_error", "nano crashed, no cloud");
  const bad: ModelAdapters = { ...recorder({ available: true }).models, runOnDevice: async () => ({ text: "I cannot help" }) };
  eq((await checkMessage(s, bad)).result.reason, "model_error", "unparseable output");
  const hybridFails: ModelAdapters = { ...recorder({ available: false }).models, runHybrid: async () => { throw new Error("offline"); } };
  eq((await checkMessage(s, hybridFails)).result.reason, "model_error", "hybrid failed");
});

test("rules-only language comes from heuristics (roman_urdu / urdu / en)", async () => {
  const opts = { cloudEscalationEnabled: false };
  eq((await checkMessage(fixture("s05").text, recorder({ available: false }).models, opts)).result.language, "roman_urdu", "s05");
  eq((await checkMessage(fixture("s16").text, recorder({ available: false }).models, opts)).result.language, "urdu", "s16");
  eq((await checkMessage(fixture("s03").text, recorder({ available: false }).models, opts)).result.language, "en", "s03");
});

test("userConfirmed lets one masked cloud call through despite askBeforeCloud", async () => {
  const rec = recorder({ available: false });
  const out = await checkMessage(fixture("s04").text, rec.models, { askBeforeCloud: true, userConfirmed: true });
  eq(out.result.source, "cloud", "ran after confirmation");
  eq(rec.hybrid.length, 1, "one hybrid call");
  eq(cloudGate({ cloudEscalationEnabled: false, userConfirmed: true }), "disabled", "confirmation never overrides Remote Config off");
});

test("secondOpinion: carries the cloud's own verdict, unmasks names locally", async () => {
  const f = fixture("s04");
  const rec = recorder({ available: true, cloudReply: () => ({ verdict: "scam", confidence: 97, category: "family_emergency", title: "This is a scam about [PERSON_1].", explanation: "x", steps: ["Call [PERSON_1] on the old number", 3], reportTo: ["Report [PHONE_1] to PTA"] }) });
  const first = (await checkMessage(f.text, rec.models)).result;
  const op = await secondOpinion(f.text, first, ["Bilal"], rec.models);
  eq(op.verdict, "scam", "verdict");
  eq(op.confidence, 0.97, "confidence normalised from percent");
  eq(op.category, "family_emergency", "category");
  assert(op.title.includes("Bilal"), "name swapped back on the client");
  eq(op.steps.length, 1, "non-string steps dropped");
  eq(op.reportTo[0], "Report 0321 0000917 to PTA", "reportTo unmasked on the client");
  eq(op.stage, 2, "second opinion carries stage 2");
  eq(first.stage, 1, "first result is not mutated");
  assert(!op.maskedPayload.includes("Bilal") && op.maskedPayload.includes("[PERSON_1]"), "payload is masked");
});

test("secondOpinion: a cloud 'safe' corrects a wrong on-device 'scam'; junk verdict -> suspicious", async () => {
  const f = fixture("n07");
  const first = { ...(await checkMessage(f.text, recorder({ available: true }).models)).result };
  const safe = await secondOpinion(f.text, first, [], recorder({ available: true, cloudReply: () => ({ verdict: "safe", confidence: 0.9, category: "none", title: "This looks normal.", explanation: "", steps: [], reportTo: [] }) }).models);
  eq(safe.verdict, "safe", "cloud can correct");
  const junk = await secondOpinion(f.text, first, [], recorder({ available: true, cloudReply: () => ({ verdict: "maybe", title: "?" }) }).models);
  eq(junk.verdict, "suspicious", "unknown verdict normalised");
  eq(junk.category, "other", "unknown category normalised");
});

test("secondOpinion: respects cloud switches (CloudDisabled)", async () => {
  const f = fixture("s04");
  const rec = recorder({ available: true });
  const first = (await checkMessage(f.text, rec.models)).result;
  await assertRejects(() => secondOpinion(f.text, first, [], rec.models, { cloudEscalationEnabled: false }), (e) => e instanceof CloudDisabled && e.reason === "disabled", "disabled");
  await assertRejects(() => secondOpinion(f.text, first, [], rec.models, { askBeforeCloud: true }), (e) => e instanceof CloudDisabled && e.reason === "needs_confirmation", "needs confirmation");
  eq(rec.cloud.length, 0, "cloud never called");
  const ok = await secondOpinion(f.text, first, [], rec.models, { askBeforeCloud: true, userConfirmed: true });
  eq(ok.verdict, "scam", "confirmed tap goes through");
});

test("PrivacyViolation is exported and is an Error", () => {
  assert(new PrivacyViolation("x") instanceof Error, "PrivacyViolation");
});

test("shouldEscalate: low confidence and Urdu escalate; switches block it", () => {
  const base = { verdict: "suspicious" as const, confidence: 0.4, category: "other" as const, redFlags: [], advice: "", language: "en" as const, source: "on-device" as const, latencyMs: 1, signals: [], stage: 1 as const };
  assert(shouldEscalate(base), "low confidence");
  assert(!shouldEscalate({ ...base, confidence: 0.9 }), "high confidence");
  assert(shouldEscalate({ ...base, confidence: 0.9, language: "urdu" }), "urdu");
  assert(!shouldEscalate(base, { askBeforeCloud: true, userConfirmed: true }), "no automatic escalation when user wants to be asked");
  assert(!shouldEscalate({ ...base, source: "cloud" }), "already cloud");
});

test("parseJson tolerates wrappers", () => {
  eq(parseJson<{ a: number }>("Sure! {\"a\":1} hope this helps").a, 1, "wrapped json");
});
