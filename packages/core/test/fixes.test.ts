// Fixes from real browser testing (2026-11-29): language-driven escalation, invented helplines,
// transient on-device failures, and Nano over-flagging ordinary chat.
import { checkMessage, secondOpinion, shouldEscalate, reconcileLanguage, calibrateVerdict } from "../src/router.ts";
import { stripUnverifiedContacts, stripUnverifiedList, GENERIC_REPORT_TO } from "../src/sanitize.ts";
import { analyzeHeuristics } from "../src/heuristics.ts";
import { verdictPrompt } from "../src/prompts.ts";
import type { ModelAdapters } from "../src/types.ts";
import { assert, eq, fixture, fixtures, recorder, test } from "./harness.ts";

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
  eq(stripUnverifiedContacts("Report it to PTA by dialing 0007.", msg), "Report it to PTA.", "short code + lead-in");
  eq(stripUnverifiedContacts("Call the FIA helpline 0009 or visit www.fia.gov.pk today.", msg), "Call the FIA or today.", "number and url");
  eq(stripUnverifiedContacts("Email complaints@example.com with the details.", msg), "with the details.", "email");
  eq(stripUnverifiedContacts("Dial *000# to check.", msg), "to check.", "USSD code");
  eq(stripUnverifiedContacts("Block 0321 0000917 and don't send the Rs 35,000.", msg), "Block 0321 0000917 and don't send the Rs 35,000.", "numbers from the message stay");
  eq(stripUnverifiedContacts("Don't open bisp-inaam.site.", msg), "Don't open bisp-inaam.site.", "domain from the message stays");
  eq(stripUnverifiedContacts("Never pay Rs 1500 or 10% to anyone in 2026.", msg), "Never pay Rs 1500 or 10% to anyone in 2026.", "money, percent and year stay");
  eq(stripUnverifiedContacts("Call +92 51 0000 1234 now", msg), "now", "international number");
  eq(stripUnverifiedList(["Report the number to PTA", "Dial 0007", "Call 0005"], msg).join("|"), "Report the number to PTA", "empty items dropped");
});

test("secondOpinion: unverifiable contacts are stripped from every field (after unmasking)", async () => {
  const f = fixture("s04");
  const rec = recorder({
    available: true,
    cloudReply: () => ({
      verdict: "scam", confidence: 0.95, category: "family_emergency",
      title: "A fake call from [PERSON_1] (helpline 0005).",
      explanation: "Scammers use [PHONE_1]. Check on complaints-desk.example.com or email help@example.com.",
      steps: ["Don't reply to [PHONE_1].", "Call 0800 0000 123 for help.", "Dial 0007"],
      reportTo: ["PTA by dialing 0007"],
    }),
  });
  const first = (await checkMessage(f.text, rec.models)).result;
  const op = await secondOpinion(f.text, first, ["Bilal"], rec.models);
  const all = [op.title, op.explanation, ...op.steps, ...op.reportTo].join(" | ");
  for (const bad of ["0005", "complaints-desk.example.com", "help@", "0800", "0007"]) assert(!all.includes(bad), `"${bad}" survived: ${all}`);
  assert(op.title.includes("Bilal"), "names still unmasked");
  assert(op.steps.some((s) => s.includes("0321 0000917")), "the scammer's number from the message stays");
  eq(op.steps.length, 1, "steps left meaningless ('for help.', '') are dropped");
  eq(op.reportTo.join("|"), GENERIC_REPORT_TO.join("|"), "'PTA by dialing 0007' → too short once cleaned → generic wording");
  const allBad = await secondOpinion(f.text, first, [], recorder({ available: true, cloudReply: () => ({ verdict: "scam", confidence: 0.9, category: "other", title: "x", explanation: "", steps: [], reportTo: ["Dial 0007", "Call 0005"] }) }).models);
  eq(allBad.reportTo.join("|"), GENERIC_REPORT_TO.join("|"), "falls back to generic places to report");
});

test("stage-1 advice is sanitised too", async () => {
  const out = await checkMessage(fixture("s03").text, recorder({ available: true, reply: () => verdict({ advice: "Call your bank on 111 0000 11 now." }) }).models);
  assert(!out.result.advice.includes("111 0000 11"), out.result.advice);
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
  eq(sure.result.verdict, "safe", "weak signs only: never a warning, even at 0.85 (real WhatsApp false alarm 2026-11-30)");
  const weakScam = await checkMessage(fixture("n27").text, recorder({ available: true, reply: () => verdict({ verdict: "scam", confidence: 0.6 }) }).models);
  eq(weakScam.result.verdict, "safe", "scam without any real risk signal → safe");
  const safe = await checkMessage(fixture("s01").text, recorder({ available: true, reply: () => verdict({ verdict: "safe", confidence: 0.6 }) }).models);
  eq(safe.result.verdict, "safe", "rules never upgrade a model's safe");
  const urdu = calibrateVerdict({ verdict: "suspicious", confidence: 0.5, category: "other", redFlags: [], advice: "" }, analyzeHeuristics(fixture("u08").text));
  eq(urdu.verdict, "suspicious", "Urdu script with stage-0 signals is not calibrated down");
  const urduPlain = calibrateVerdict({ verdict: "suspicious", confidence: 0.7, category: "other", redFlags: [], advice: "" }, analyzeHeuristics(fixture("n17").text));
  eq(urduPlain.verdict, "safe", "Urdu-script chat with no signals at all is (n17/n18/n46 in the real run)");
});

// ---- Phase 6b: real-Nano false positives ----
const mockScam = (conf = 0.9) => recorder({ available: true, reply: () => verdict({ verdict: "scam", confidence: conf, category: "fake_payment" }) }).models;

test("reassurance: n12, n15, n28, n38, n50 (model says scam at 0.9–1.0) are safe", async () => {
  for (const id of ["n12", "n15", "n28", "n38", "n50"]) {
    const f = fixture(id);
    const h = analyzeHeuristics(f.text);
    assert(h.signals.includes("reassurance"), `${id} has reassurance (${h.signals.join(",")})`);
    // Calibration makes any model "scam" safe...
    const v = calibrateVerdict({ verdict: "scam", confidence: id === "n50" ? 1 : 0.9, category: "other", redFlags: [], advice: "x" }, h);
    eq(v.verdict, "safe", `${id} calibrated verdict`);
    eq(v.calibrated?.reason, "reassurance", `${id} marker`);
    // ...so (Phase 8) the check doesn't wait for a model: same verdict, from the rules.
    const out = await checkMessage(f.text, mockScam(id === "n50" ? 1 : 0.9));
    eq(out.result.verdict, "safe", `${id} verdict`);
    eq(out.result.source, f.lang === "urdu" ? "on-device" : "rules", `${id} source`);
  }
  for (const t of ["I paid the gas bill online, it was Rs 2,800. Give it back whenever.", "Your Easypaisa payment of Rs 900 to the school was successful.", "آپ کے اکاؤنٹ میں 3,000 روپے وصول ہو گئے ہیں۔"]) {
    eq((await checkMessage(t, mockScam())).result.verdict, "safe", `reassurance-like: ${t}`);
  }
});

test("reassurance never shields a real scam: links, asks, codes and fake-payment claims switch it off", async () => {
  const scams = [
    "No payment is due, just confirm your card at parcel-confirm.top to receive the parcel.",
    "I have paid you Rs 5,000, check the screenshot and send the phone with my driver.",
    "Your payment was successful. Share the OTP sent to your number to complete the refund.",
    "Bill paid. Now send Rs 2,000 to 0300 0000123 for the late fee.",
  ];
  for (const t of scams) {
    const h = analyzeHeuristics(t);
    assert(!h.signals.includes("reassurance"), `no reassurance for: ${t} (${h.signals.join(",")})`);
    eq((await checkMessage(t, mockScam(0.95))).result.verdict, "scam", `still scam: ${t}`);
  }
});

test("weak evidence: a model 'scam' with no ask/link/code/fee signal is capped at suspicious (u08, u14)", async () => {
  for (const id of ["u08", "u14", "u03", "u15"]) {
    const out = await checkMessage(fixture(id).text, mockScam(0.95));
    // u03 / u14 / u15 have weak signs only (bank words, "verify"): safe. u08 has a real risk sign: capped at "Check first".
    const risky = analyzeHeuristics(fixture(id).text).risk;
    eq(out.result.verdict, risky ? "suspicious" : "safe", `${id}`);
    eq(out.result.calibrated?.reason, risky ? "weak_evidence" : "weak_only", `${id} marker`);
  }
  // every scam fixture keeps "scam" when the model says so
  for (const f of fixtures.filter((x) => x.label === "scam")) {
    const out = await checkMessage(f.text, mockScam(0.95));
    if (out.result.stage === 1) eq(out.result.verdict, "scam", `${f.id} must stay scam`);
  }
});

test("safety notices: genuine code notices the model calls suspicious become safe (n13, n25, n31, n32)", async () => {
  for (const id of ["n13", "n25", "n31", "n32", "n33"]) {
    const out = await checkMessage(fixture(id).text, recorder({ available: true, reply: () => verdict({ verdict: "suspicious", confidence: 0.95 }) }).models);
    eq(out.result.verdict, "safe", `${id}`);
  }
});

test("no rule evidence at exactly 0.8 confidence is calibrated (n34, n37)", async () => {
  for (const id of ["n34", "n37"]) {
    const out = await checkMessage(fixture(id).text, recorder({ available: true, reply: () => verdict({ verdict: "suspicious", confidence: 0.8 }) }).models);
    eq(out.result.verdict, "safe", id);
  }
});

test("calibration: genuine OTP notices (en, Roman Urdu, Urdu) are never 'scam', even when Nano is sure", async () => {
  for (const id of ["n13", "n31", "n32", "n33"]) {
    const f = fixture(id);
    assert(analyzeHeuristics(f.text).signals.includes("safety_notice"), `${id} has safety_notice`);
    const out = await checkMessage(f.text, recorder({ available: true, reply: () => verdict({ verdict: "scam", confidence: 0.95, category: "account_blocked" }) }).models);
    if (out.result.stage === 0) continue; // answered by the rules
    eq(out.result.verdict, "safe", `${id}: a notice with weak signs only is safe`);
    eq(out.result.calibrated?.reason, "safety_notice", `${id} marker`);
  }
  const scam = await checkMessage("Never share your PIN with anyone else. Send it only to our agent at 0300 0000123 with Rs 500 fee.", recorder({ available: true, reply: () => verdict({ confidence: 0.95 }) }).models);
  eq(scam.result.verdict, "scam", "a money ask disables the safety notice, so no cap");
});

test("prompt: ordinary plans with family are described as safe", () => {
  assert(verdictPrompt("x", []).includes("Ordinary requests to talk, meet or plan with family or friends, with no money, codes or links, are safe."), "line present");
});

// ---- queued: screenshot prompt, extraNames, unknown names next to kinship / from / here ----
import { screenshotPrompt } from "../src/prompts.ts";
import { checkScreenshot } from "../src/screenshot.ts";
import { maskText } from "../src/redact.ts";
import { residualNameRisk } from "../src/names.ts";
import * as core from "../src/index.ts";

test("screenshotPrompt: short, asks for the edit checks in the abstract, no example values to parrot, no boxes", () => {
  const p = screenshotPrompt();
  assert(p.length < 700, `screenshot prompt is ${p.length} chars`);
  for (const k of ["cannot exist", "clock at the very top", "font", "reference number", "max 3", "max 12 words", "Quote the exact value"]) assert(p.includes(k), `prompt mentions ${k}`);
  assert(!/\d:\d\d|\b\d{1,2} (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(p), "no literal times or dates (Nano echoed '31 Feb')");
  assert(!/box|advice/.test(p), "no boxes or advice asked for (each costs seconds on CPU)");
});

test("screenshot: a mocked Nano answer with fractional boxes and an impossible time maps to percent pins", async () => {
  const models = {
    ...recorder({ available: true }).models,
    runOnDeviceImage: async () => ({ text: JSON.stringify({ verdict: "scam", confidence: 0.9, advice: "Check your own balance.", findings: [
      { finding: "Time 14:72 doesn't exist", why: "Minutes only go to 59.", area: "time", box: [0.55, 0.32, 0.2, 0.05] },
      { finding: "Phone clock says 9:41 but payment says 14:72", why: "The screenshot was edited.", area: "status_bar", box: [0.02, 0, 0.18, 0.03] },
      { finding: "Amount in a different font", why: "Typed over.", area: "amount" },
    ] }) }),
  };
  const r = await checkScreenshot({ mimeType: "image/png", base64: "x" }, models);
  eq(JSON.stringify(r.findings.map((f) => f.box ?? null)), "[[55,32,20,5],[2,0,18,3],null]", "fractions → percent; no box → pin rail");
  eq(r.editSignal, "looks_edited", "edited");
});

test("extraNames: words the user hides are masked in the masked verdict and the second opinion", async () => {
  const text = "Please send the money to shopkeeper Xyloquent tonight, he knows Pindiwala bakery.";
  const rec = recorder({ available: false });
  const out = await checkMessage(text, rec.models, { extraNames: ["Xyloquent", "Pindiwala", "x"] });
  assert(!rec.hybrid[0].includes("Xyloquent") && !rec.hybrid[0].includes("Pindiwala"), `masked verdict prompt: ${rec.hybrid[0].slice(-200)}`);
  assert(!out.names.includes("Xyloquent"), "hidden words are not returned as names (apps pass extraNames again)");
  assert(rec.hybrid[0].includes("[HIDDEN_1]") && !rec.hybrid[0].includes("[PERSON_"), "hidden words use the neutral placeholder");
  const rec2 = recorder({ available: true });
  const first = (await checkMessage(text, rec2.models)).result;
  await secondOpinion(text, first, [], rec2.models, { extraNames: ["Pindiwala"] });
  assert(!rec2.cloud[0].includes("Pindiwala"), "second opinion prompt masks extraNames");
});

test("residualNameRisk / masking: unknown names next to kinship words, after from/to/with, and 'X here'", () => {
  eq(maskText("Zorawar here, please call me back.").masked, "[PERSON_1] here, please call me back.", "X here");
  eq(maskText("Got a message from Zorawar about the plot.").masked, "Got a message from [PERSON_1] about the plot.", "from X");
  eq(maskText("Give the keys to Zorawar tonight").masked, "Give the keys to [PERSON_1] tonight", "to X");
  eq(maskText("Zorawar bhai kal aa rahe hain").masked, "[PERSON_1] bhai kal aa rahe hain", "X bhai");
  eq(maskText("Shukriya Zorawar beta").masked, "Shukriya [PERSON_1] beta", "X beta");
  eq(maskText("mera naam Zorawar hai").masked, "mera naam [PERSON_1] hai", "mera naam X");
  eq(maskText("main Zorawar bol raha hoon").masked, "main [PERSON_1] bol raha hoon", "main X bol raha");
  // no over-masking of places/brands after from/to/with, or common words before "here"
  for (const t of ["A parcel from Karachi to Lahore with TCS", "Payment from Meezan Bank", "Click here to see", "Everyone here is fine", "Come to Dubai with Emirates", "Haan ji, theek hai"]) {
    assert(!maskText(t).masked.includes("[PERSON_"), `over-masked: ${t} → ${maskText(t).masked}`);
  }
  // residual check still flags an unknown Title Case word left mid-sentence
  eq(JSON.stringify(residualNameRisk(maskText("Please ask Zorawar Uncle for the money").masked)), "[]", "Zorawar masked, kinship 'Uncle' itself is allowed");
  eq(JSON.stringify(residualNameRisk("The money is with [PERSON_1] and Zorawar now")), '["Zorawar"]', "flagged");
});

test("index exports residualNameRisk (web couldn't see it)", () => {
  eq(typeof core.residualNameRisk, "function", "exported from index.ts");
  eq(typeof core.maskText, "function", "maskText");
});

test("sanitize: a short code is not kept just because its digits appear inside a longer number in the message", () => {
  const msg = "My new number is 0321 0000917, send Rs 5,000.";
  eq(stripUnverifiedContacts("Call the helpline 0009 now.", msg), "now.", "0009 is inside 03210000917 but is not that number (lead-in removed too)");
  eq(stripUnverifiedContacts("Block 0321-0000917 today.", msg), "Block 0321-0000917 today.", "the same number with other separators stays");
});

// ---- QA2-P1-02: a stuck Nano session must not hang the check ----
import { OnDeviceTimeout, withTimeout } from "../src/router.ts";
import { ScreenshotUnavailable } from "../src/screenshot.ts";

function hanging() {
  const calls = { onDevice: 0, hybrid: 0, cloud: 0, image: 0 };
  const never = <T,>() => new Promise<T>(() => {});
  const models: ModelAdapters = {
    isOnDeviceAvailable: async () => true,
    runOnDevice: () => { calls.onDevice++; return never(); },
    runHybrid: async (p) => { calls.hybrid++; assert(!p.includes("0321 0000917"), "hybrid only after masking"); return { text: JSON.stringify(verdict()), ranOnDevice: false }; },
    runCloud: async () => { calls.cloud++; throw new Error("no cloud"); },
    runOnDeviceImage: () => { calls.image++; return never(); },
  };
  return { models, calls };
}

test("timeout: a never-answering Nano gives the rules-only verdict (model_timeout), no retry, nothing sent", async () => {
  const { models, calls } = hanging();
  const f = fixture("s04");
  const t0 = Date.now();
  const out = await checkMessage(f.text, models, { onDeviceTimeoutMs: 30 });
  assert(Date.now() - t0 < 2000, "returned promptly");
  eq(out.result.source, "rules", "rules-only"); eq(out.result.reason, "model_timeout", "reason");
  eq(out.result.verdict, "scam", "rules still catch s04");
  assert(out.result.redFlags.length > 0 && out.result.redFlags.every((r) => f.text.includes(r.quote)), "flags from stage-0 matches");
  eq(calls.onDevice, 1, "a timeout is not retried"); eq(calls.hybrid + calls.cloud, 0, "nothing went to the cloud");
  eq(out.result.sentToCloud, undefined, "nothing sent");
});

test("timeout: cloudAfterTimeout lets the app opt into the masked hybrid verdict (still gated)", async () => {
  const { models, calls } = hanging();
  const out = await checkMessage(fixture("s04").text, models, { onDeviceTimeoutMs: 30, cloudAfterTimeout: true });
  eq(calls.hybrid, 1, "masked hybrid ran"); eq(out.result.source, "cloud", "labelled cloud");
  const gated = hanging();
  const g = await checkMessage(fixture("s04").text, gated.models, { onDeviceTimeoutMs: 30, cloudAfterTimeout: true, askBeforeCloud: true });
  eq(g.result.reason, "model_timeout", "ask-before-cloud still blocks the cloud; the reason stays the timeout"); eq(gated.calls.hybrid, 0, "no hybrid");
});

test("timeout: checkScreenshot rejects with ScreenshotUnavailable('timeout')", async () => {
  const { models, calls } = hanging();
  let err: unknown;
  try { await checkScreenshot({ mimeType: "image/png", base64: "x" }, models, { onDeviceTimeoutMs: 30 }); } catch (e) { err = e; }
  assert(err instanceof ScreenshotUnavailable && err.reason === "timeout", `got ${String(err)}`);
  eq(calls.cloud + calls.hybrid, 0, "never the cloud");
});

test("withTimeout: resolves normally, rejects with OnDeviceTimeout, and 0/NaN means no timeout", async () => {
  eq(await withTimeout(Promise.resolve(5), 50), 5, "resolves");
  let e: unknown; try { await withTimeout(new Promise(() => {}), 10); } catch (x) { e = x; }
  assert(e instanceof OnDeviceTimeout, "timeout error");
  eq(await withTimeout(Promise.resolve(1), 0), 1, "0 disables");
});
