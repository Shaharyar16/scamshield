// Fixes from real browser testing (2026-11-29): language-driven escalation, invented helplines,
// transient on-device failures, and Nano over-flagging ordinary chat.
import { checkMessage, secondOpinion, shouldEscalate, reconcileLanguage, calibrateVerdict } from "../src/router.ts";
import { stripUnverifiedContacts, stripUnverifiedList, GENERIC_REPORT_TO } from "../src/sanitize.ts";
import { analyzeHeuristics } from "../src/heuristics.ts";
import { verdictPrompt } from "../src/prompts.ts";
import type { ModelAdapters } from "../src/types.ts";
import { assert, eq, fixture, recorder, test } from "./harness.ts";

const verdict = (o: object = {}) => ({ verdict: "scam", confidence: 0.9, category: "other", redFlags: [], advice: "Don't reply.", names: [], language: "en", ...o });

// ---- 1. language ----
test("language: a model 'other' for plain English is normalised to stage 0 and does not escalate", async () => {
  const rec = recorder({ available: true, reply: () => verdict({ verdict: "suspicious", confidence: 0.5, language: "other" }) });
  const out = await checkMessage(fixture("s03").text, rec.models);
  eq(out.result.language, "en", "normalised to stage 0");
  assert(shouldEscalate({ ...out.result, verdict: "safe" }) === false, "safe never escalates");
  assert(shouldEscalate({ ...out.result, confidence: 0.95 }) === false, "confident English: no language escalation");
  eq(shouldEscalate({ ...out.result, language: "other", confidence: 0.95 }), false, "'other' alone never escalates now");
});

test("language: Urdu script is always 'urdu' and escalates; model can't make Latin text 'urdu'", async () => {
  const urdu = await checkMessage(fixture("s16").text, recorder({ available: true, reply: () => verdict({ language: "en", confidence: 0.95 }) }).models);
  eq(urdu.result.language, "urdu", "stage 0 wins for Urdu script");
  assert(shouldEscalate(urdu.result), "Urdu escalates for a second opinion");
  const roman = await checkMessage(fixture("s05").text, recorder({ available: true, reply: () => verdict({ language: "urdu" }) }).models);
  eq(roman.result.language, "roman_urdu", "Latin text labelled urdu → stage-0 roman_urdu");
  const h = analyzeHeuristics("Your parcel is waiting, please confirm the address today");
  eq(reconcileLanguage("roman_urdu", h), "roman_urdu", "model may pick roman_urdu for Latin text");
  eq(reconcileLanguage("other", h), "en", "other → stage 0");
});

// ---- 2. invented helplines ----
test("sanitize: invented short codes, numbers, URLs and emails are removed; message numbers and money stay", () => {
  const msg = "Ammi it's me, send Rs 35,000 to 0321 0000917 now. Visit bisp-inaam.site";
  eq(stripUnverifiedContacts("Report it to PTA by dialing 8866.", msg), "Report it to PTA.", "short code + lead-in");
  eq(stripUnverifiedContacts("Call the FIA helpline 9911 or visit www.fia.gov.pk today.", msg), "Call the FIA or today.", "number and url");
  eq(stripUnverifiedContacts("Email complaints@pta.gov.pk with the details.", msg), "with the details.", "email");
  eq(stripUnverifiedContacts("Dial *786# to check.", msg), "to check.", "USSD code");
  eq(stripUnverifiedContacts("Block 0321 0000917 and don't send the Rs 35,000.", msg), "Block 0321 0000917 and don't send the Rs 35,000.", "numbers from the message stay");
  eq(stripUnverifiedContacts("Don't open bisp-inaam.site.", msg), "Don't open bisp-inaam.site.", "domain from the message stays");
  eq(stripUnverifiedContacts("Never pay Rs 1500 or 10% to anyone in 2026.", msg), "Never pay Rs 1500 or 10% to anyone in 2026.", "money, percent and year stay");
  eq(stripUnverifiedContacts("Call +92 51 0000 1234 now", msg), "now", "international number");
  eq(stripUnverifiedList(["Report the number to PTA", "Dial 8866", "Call 1234"], msg).join("|"), "Report the number to PTA", "empty items dropped");
});

test("secondOpinion: unverifiable contacts are stripped from every field (after unmasking)", async () => {
  const f = fixture("s04");
  const rec = recorder({
    available: true,
    cloudReply: () => ({
      verdict: "scam", confidence: 0.95, category: "family_emergency",
      title: "A fake call from [PERSON_1] (helpline 1234).",
      explanation: "Scammers use [PHONE_1]. Check on pta.gov.pk or email help@pta.gov.pk.",
      steps: ["Don't reply to [PHONE_1].", "Call 0800 0000 123 for help.", "Dial 8866"],
      reportTo: ["PTA by dialing 8866"],
    }),
  });
  const first = (await checkMessage(f.text, rec.models)).result;
  const op = await secondOpinion(f.text, first, ["Bilal"], rec.models);
  const all = [op.title, op.explanation, ...op.steps, ...op.reportTo].join(" | ");
  for (const bad of ["1234", "pta.gov.pk", "help@", "0800", "8866"]) assert(!all.includes(bad), `"${bad}" survived: ${all}`);
  assert(op.title.includes("Bilal"), "names still unmasked");
  assert(op.steps.some((s) => s.includes("0321 0000917")), "the scammer's number from the message stays");
  eq(op.steps.length, 1, "steps left meaningless ('for help.', '') are dropped");
  eq(op.reportTo.join("|"), GENERIC_REPORT_TO.join("|"), "'PTA by dialing 8866' → too short once cleaned → generic wording");
  const allBad = await secondOpinion(f.text, first, [], recorder({ available: true, cloudReply: () => ({ verdict: "scam", confidence: 0.9, category: "other", title: "x", explanation: "", steps: [], reportTo: ["Dial 8866", "Call 1234"] }) }).models);
  eq(allBad.reportTo.join("|"), GENERIC_REPORT_TO.join("|"), "falls back to generic places to report");
});

test("stage-1 advice is sanitised too", async () => {
  const out = await checkMessage(fixture("s03").text, recorder({ available: true, reply: () => verdict({ advice: "Call your bank on 111 000 111 now." }) }).models);
  assert(!out.result.advice.includes("111 000 111"), out.result.advice);
});

// ---- 3. on-device retry ----
function flaky(failures: number) {
  const calls = { onDevice: 0, hybrid: 0 };
  const models: ModelAdapters = {
    isOnDeviceAvailable: async () => true,
    runOnDevice: async () => { calls.onDevice++; if (calls.onDevice <= failures) throw new Error("session failed"); return { text: JSON.stringify(verdict()) }; },
    runHybrid: async (p) => { calls.hybrid++; assert(!p.includes("0321 0000917"), "hybrid gets masked text"); return { text: JSON.stringify(verdict()), ranOnDevice: false }; },
    runCloud: async () => { throw new Error("no cloud"); },
  };
  return { models, calls };
}

test("retry: one transient on-device failure is retried on-device (no hybrid call)", async () => {
  const { models, calls } = flaky(1);
  const t0 = Date.now();
  const out = await checkMessage(fixture("s04").text, models, { onDeviceRetryDelayMs: 30 });
  eq(out.result.source, "on-device", "stayed on device");
  eq(calls.onDevice, 2, "retried once"); eq(calls.hybrid, 0, "no hybrid");
  assert(Date.now() - t0 >= 25, "waited before retrying");
});

test("retry: never more than once, then the masked hybrid fallback", async () => {
  const { models, calls } = flaky(5);
  const out = await checkMessage(fixture("s04").text, models, { onDeviceRetryDelayMs: 0 });
  eq(calls.onDevice, 2, "exactly one retry"); eq(calls.hybrid, 1, "then hybrid");
  eq(out.result.source, "cloud", "labelled cloud");
  assert(out.result.sentToCloud !== undefined && !out.result.sentToCloud.includes("0321 0000917"), "masked");
});

// ---- 4. calibration ----
test("calibration: n27-like ordinary chat flagged 'suspicious' by the model becomes safe", async () => {
  const n27 = fixture("n27").text;
  const flagged = () => verdict({ verdict: "suspicious", confidence: 0.6, category: "other", redFlags: [{ quote: "Need to discuss the plan", reason: "Vague." }] });
  for (const text of [n27, "Hi, can we talk tonight about the wedding plans? Call me when you get home.", "Let's meet at Nani's house on Sunday and plan the trip together."]) {
    const h = analyzeHeuristics(text);
    assert(h.needsModel, `"${text}" goes to the model`);
    const out = await checkMessage(text, recorder({ available: true, reply: flagged }).models);
    eq(out.result.verdict, "safe", `"${text}" calibrated (signals: ${h.signals.join(",")})`);
    eq(out.result.redFlags.length, 0, "flags cleared");
    eq(out.result.category, "none", "category none");
    assert(out.result.calibrated?.from === "suspicious" && out.result.calibrated.to === "safe", "marker for Under the hood");
    eq(out.result.source, "on-device", "source unchanged");
  }
});

test("calibration: never downgrades verdicts with rule evidence, confident verdicts, or Urdu script; never upgrades", async () => {
  const u04 = fixture("u04").text; // fake payment: strong stage-0 signals
  const scam = await checkMessage(u04, recorder({ available: true, reply: () => verdict({ verdict: "scam", confidence: 0.6 }) }).models);
  eq(scam.result.verdict, "scam", "scam with strong signals stays scam"); eq(scam.result.calibrated, undefined, "no marker");
  const sure = await checkMessage(fixture("n27").text, recorder({ available: true, reply: () => verdict({ verdict: "suspicious", confidence: 0.85 }) }).models);
  eq(sure.result.verdict, "suspicious", "confidence >= 0.8 is respected");
  const weakScam = await checkMessage(fixture("n27").text, recorder({ available: true, reply: () => verdict({ verdict: "scam", confidence: 0.6 }) }).models);
  eq(weakScam.result.verdict, "suspicious", "scam without any evidence → one step down only");
  const safe = await checkMessage(fixture("s01").text, recorder({ available: true, reply: () => verdict({ verdict: "safe", confidence: 0.6 }) }).models);
  eq(safe.result.verdict, "safe", "rules never upgrade a model's safe");
  const urdu = calibrateVerdict({ verdict: "suspicious", confidence: 0.5, category: "other", redFlags: [], advice: "" }, analyzeHeuristics(fixture("n17").text));
  eq(urdu.verdict, "suspicious", "Urdu script is not calibrated");
});

test("calibration: genuine OTP notices (en, Roman Urdu, Urdu) are never 'scam', even when Nano is sure", async () => {
  for (const id of ["n13", "n31", "n32", "n33"]) {
    const f = fixture(id);
    assert(analyzeHeuristics(f.text).signals.includes("safety_notice"), `${id} has safety_notice`);
    const out = await checkMessage(f.text, recorder({ available: true, reply: () => verdict({ verdict: "scam", confidence: 0.95, category: "account_blocked" }) }).models);
    if (out.result.stage === 0) continue; // answered by the rules
    eq(out.result.verdict, "suspicious", `${id} capped at suspicious`);
    eq(out.result.calibrated?.reason, "safety_notice", `${id} marker`);
  }
  const scam = await checkMessage("Never share your PIN with anyone else. Send it only to our agent at 0300 0000123 with Rs 500 fee.", recorder({ available: true, reply: () => verdict({ confidence: 0.95 }) }).models);
  eq(scam.result.verdict, "scam", "a money ask disables the safety notice, so no cap");
});

test("prompt: ordinary plans with family are described as safe", () => {
  assert(verdictPrompt("x", []).includes("Ordinary requests to talk, meet or plan with family or friends, with no money, codes or links, are safe."), "line present");
});
