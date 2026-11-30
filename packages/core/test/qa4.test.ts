// QA round 4 (docs/QA.md, "QA round 4"): QA4-P1-01, QA4-P1-02, QA4-P1-03 (core part), QA4-P2-03, QA4-P2-04.
import { analyzeHeuristics } from "../src/heuristics.ts";
import { checkMessage, calibrateVerdict, hasRuleFloor, reconcileFlags, rulesOnlyVerdict, CALIBRATED_MAX_CONFIDENCE } from "../src/router.ts";
import { SIGNAL_LABEL, confidenceLabel } from "../src/labels.ts";
import type { ModelAdapters, RedFlag } from "../src/types.ts";
import { assert, eq, fixture, fixtures, test } from "./harness.ts";

const onDevice = (reply: object): ModelAdapters => ({
  isOnDeviceAvailable: async () => true,
  runOnDevice: async () => ({ text: JSON.stringify(reply) }),
  runHybrid: async () => { throw new Error("hybrid must not run"); },
  runCloud: async () => { throw new Error("cloud must not run"); },
});
const nano = (o: object = {}) => ({ verdict: "suspicious", confidence: 0.9, category: "account_blocked", redFlags: [], advice: "Check with your wallet.", names: [], language: "en", ...o });
const LUNCH = "Here is the place for Sunday lunch, see you at 1: https://www.google.com/maps";

// QA4-P1-01 ---------------------------------------------------------------------------------------------

test("QA4-P1-01: s03 (BLOCKED + 4-digit PIN + wallet-verify-pk.top) stays 'scam' when Nano says 'suspicious'", async () => {
  const out = await checkMessage(fixture("s03").text, onDevice(nano()));
  eq(out.result.verdict, "scam", "floor");
  eq(out.result.calibrated?.reason, "rule_floor", "reason");
  assert(out.result.confidence >= 0.85, `meter matches the verdict: ${out.result.confidence}`);
});

test("QA4-P1-01: a PIN/code/CNIC ask + a scam-looking link or a blocking threat is a floor; a genuine notice is not", () => {
  assert(hasRuleFloor(analyzeHeuristics("Enter your OTP at hbl-secure-login.top to continue").signals), "code + scam link");
  assert(hasRuleFloor(analyzeHeuristics("Your SIM will be blocked today. Send your CNIC number to keep it.").signals), "CNIC + threat");
  assert(!hasRuleFloor(analyzeHeuristics("Your card was blocked for your safety. We never ask for your PIN. Do not share it with anyone.").signals), "safety notice");
  assert(!hasRuleFloor(analyzeHeuristics("Your OTP is 0000. It expires in 5 minutes.").signals), "a code alone");
  let fired = 0;
  for (const f of fixtures) if (hasRuleFloor(analyzeHeuristics(f.text).signals)) { fired++; eq(f.label, "scam", `floor fired on ${f.id}`); }
  assert(fired >= 6, `floor fired on ${fired} scam fixtures`);
});

test("QA4-P1-01: a calibrated verdict's confidence never contradicts it", () => {
  const h = analyzeHeuristics("Hello, how are you? Long time no see, let's catch up soon at the cafe near the old school.");
  const down = calibrateVerdict({ verdict: "scam" as const, confidence: 0.95, category: "other" as const, redFlags: [], advice: "x" }, h);
  eq(down.verdict, "safe", "no real risk signal");
  assert(down.confidence <= CALIBRATED_MAX_CONFIDENCE && confidenceLabel(down.confidence) !== "Very sure", `stepped down: ${down.confidence}`);
  const safe = calibrateVerdict({ verdict: "suspicious" as const, confidence: 0.95, category: "other" as const, redFlags: [], advice: "x" }, analyzeHeuristics(LUNCH));
  eq(safe.verdict, "safe", "harmless link");
  assert(confidenceLabel(safe.confidence) !== "Very sure", `calibrated safe: ${safe.confidence}`);
  const up = calibrateVerdict({ verdict: "suspicious" as const, confidence: 0.4, category: "other" as const, redFlags: [], advice: "x" }, analyzeHeuristics(fixture("s03").text));
  eq(up.verdict, "scam", "floor");
  assert(up.confidence >= 0.6, `floor lifts a 'Not sure' meter: ${up.confidence}`);
});

// QA4-P1-02 ---------------------------------------------------------------------------------------------

const flagsFor = async (id: string, redFlags: RedFlag[], verdict = "scam") =>
  (await checkMessage(fixture(id).text, onDevice(nano({ verdict, redFlags })))).result.redFlags;

test("QA4-P1-02: s03 run 1, a wrong reason on a rule's words takes the rule's plain label", async () => {
  const flags = await flagsFor("s03", [{ quote: "due to incomplete biometric verification", reason: "Claims account will be locked for inactivity." }]);
  assert(!flags.some((f) => /inactivity/.test(f.reason)), JSON.stringify(flags));
  eq(flags.length, 4, "as many as the quick look");
  assert(flags.some((f) => f.quote === "4-digit PIN" && f.reason === SIGNAL_LABEL.credential_ask), "PIN");
  assert(flags.some((f) => f.quote === "wallet-verify-pk.top/update" && f.reason === SIGNAL_LABEL.suspicious_domain), "link");
});

test("QA4-P1-02: s03 run 2, two PIN flags become one", async () => {
  const flags = await flagsFor("s03", [
    { quote: "enter your 4-digit PIN to keep your account active", reason: "Asks for PIN, updates account details, urgent threat of account blocking." },
    { quote: "PIN", reason: "Specifically asks for a PIN." },
  ]);
  eq(flags.filter((f) => /PIN/i.test(f.quote)).length, 1, `one PIN flag: ${JSON.stringify(flags)}`);
  eq(new Set(flags.map((f) => f.reason)).size, flags.length, "no repeated reason");
});

test("QA4-P1-02: s03 run 3, the link is labelled as a link, not 'Requests PIN'", async () => {
  const flags = await flagsFor("s03", [{ quote: "wallet-verify-pk.top/update", reason: "Requests PIN, code, or CNIC." }]);
  eq(flags.find((f) => f.quote === "wallet-verify-pk.top/update")?.reason, SIGNAL_LABEL.suspicious_domain, "link label");
  eq(flags.length, 4, "filled from the quick look (2 was too few)");
});

test("QA4-P1-02: s06 courier, the fee is named and model jargon on rule words is replaced", async () => {
  const s06 = fixture("s06").text;
  const flags = await flagsFor("s06", [
    { quote: "Your parcel is held at customs", reason: "Inflammatory claim without verification." },
    { quote: "tcs-delivery-pk.online/pay", reason: "Calls for payment without specifying the purpose." },
  ]);
  assert(flags.some((f) => f.reason === SIGNAL_LABEL.fee_to_release && f.quote === "Pay Rs 1,450"), JSON.stringify(flags));
  assert(!flags.some((f) => /Inflammatory|without specifying/.test(f.reason)), JSON.stringify(flags));
  for (const f of flags) assert(s06.includes(f.quote), `exact quote: ${f.quote}`);
});

test("QA4-P1-02: s04, money and 'don't call' get plain rule labels", async () => {
  const flags = await flagsFor("s04", [
    { quote: "Rs 35,000", reason: "Urgency and monetary request without context." },
    { quote: "Don't call, I can't talk", reason: "Attempts to deflect concern." },
  ]);
  assert(flags.some((f) => f.reason === SIGNAL_LABEL.money_to_number), JSON.stringify(flags));
  assert(flags.some((f) => f.reason === SIGNAL_LABEL.dont_call), JSON.stringify(flags));
  assert(!flags.some((f) => /deflect|without context/.test(f.reason)), JSON.stringify(flags));
});

test("QA4-P1-02: a model flag no rule matched keeps its own (tidied) words; hallucinated quotes go; max 4, by position", () => {
  const msg = fixture("s03").text;
  const h = analyzeHeuristics(msg);
  const flags = reconcileFlags([
    { quote: "Dear customer", reason: "Generic greeting, not your name." },
    { quote: "not in the message", reason: "x" },
  ], h, msg);
  eq(flags.length, 4, "max 4");
  assert(!flags.some((f) => f.quote === "not in the message"), "hallucinated quote dropped");
  const at = flags.map((f) => msg.indexOf(f.quote));
  assert(at.every((x, i) => x >= 0 && (i === 0 || x > at[i - 1])), `ordered by position: ${at}`);
  // with fewer rule signs, the model's own flag has room
  const m2 = "Dear customer, your parcel is waiting. Pay Rs 300 delivery charges today.";
  const f2 = reconcileFlags([{ quote: "Dear customer", reason: "Generic greeting, not your name." }], analyzeHeuristics(m2), m2);
  assert(f2.some((f) => f.quote === "Dear customer" && f.reason === "Generic greeting, not your name."), JSON.stringify(f2));
});

// QA4-P1-03 ---------------------------------------------------------------------------------------------

test("QA4-P1-03: a google.com/maps link is not a warning sign: no underline, and Nano's 'suspicious' becomes 'safe'", async () => {
  const h = analyzeHeuristics(LUNCH);
  assert(!h.signals.includes("has_link") && h.signals.includes("low_risk_link"), h.signals.join(","));
  eq(h.matches.length, 0, "no underline");
  const v = calibrateVerdict({ verdict: "suspicious", confidence: 0.9, category: "phishing_link", redFlags: [{ quote: "https://www.google.com/maps", reason: "Dangerous link." }], advice: "x" }, h);
  eq(v.verdict, "safe", "calibrated");
  eq(v.calibrated?.reason, "low_risk_link", "reason");
  eq(v.redFlags.length, 0, "no flags");
  // Phase 8: so the check doesn't wait for Gemini Nano at all.
  const out = await checkMessage(LUNCH, onDevice(nano({ category: "phishing_link", redFlags: [{ quote: "https://www.google.com/maps", reason: "Dangerous link." }] })));
  eq(out.result.verdict, "safe", "verdict");
  eq(out.result.source, "rules", "no model needed");
  eq(out.result.redFlags.length, 0, "no flags");
});

test("QA4-P1-03: a harmless link next to a real warning sign: the warning stays, the link is never flagged", async () => {
  const msg = "Urgent, send Rs 5,000 to 0300 0000123 now. Directions: https://www.google.com/maps";
  const h = analyzeHeuristics(msg);
  assert(!h.matches.some((m) => m.quote.includes("google.com")), JSON.stringify(h.matches));
  const out = await checkMessage(msg, onDevice(nano({ verdict: "scam", category: "other", redFlags: [{ quote: "https://www.google.com/maps", reason: "Suspicious link." }] })));
  eq(out.result.verdict, "scam", "not calibrated away");
  assert(!out.result.redFlags.some((f) => f.quote.includes("google.com")), JSON.stringify(out.result.redFlags));
  assert(out.result.redFlags.some((f) => f.reason === SIGNAL_LABEL.money_to_number), "money ask shown");
});

test("QA4-P1-03: a link the link check doesn't rate low still counts", () => {
  const h = analyzeHeuristics("Claim here: easypaisa-rewards.com");
  assert(h.signals.includes("has_link") && h.matches.some((m) => m.quote === "easypaisa-rewards.com"), JSON.stringify(h));
});

// QA4-P2-03 / P2-04 -------------------------------------------------------------------------------------

test("QA4-P2-03: 'send money' is one sign on the family example (s04)", () => {
  const h = analyzeHeuristics(fixture("s04").text);
  assert(!h.signals.includes("money_request") && h.signals.includes("money_to_number"), h.signals.join(","));
  eq(h.signals.length, 4, `four signs: ${h.signals.join(",")}`);
  const r = rulesOnlyVerdict(h, 1);
  eq(r.redFlags.length, 4, "four numbered");
  assert(!r.redFlags.some((f) => f.reason === SIGNAL_LABEL.money_request), "no generic money duplicate");
});

test("QA4-P2-04: the courier fee underlines the payment, not 'parcel is held'", () => {
  const s06 = analyzeHeuristics(fixture("s06").text);
  eq(s06.matches.find((m) => m.signal === "fee_to_release")?.quote, "Pay Rs 1,450", "s06");
  assert(!s06.signals.includes("money_request"), "money folded into the fee");
  const s19 = analyzeHeuristics(fixture("s19").text);
  eq(s19.matches.find((m) => m.signal === "fee_to_release")?.quote, "Rs 350 delivery charges", "s19");
  // a fee phrase with no amount falls back to the rule's own words
  const plain = analyzeHeuristics("Your parcel is held, a customs fee is due.");
  assert(plain.matches.some((m) => m.signal === "fee_to_release"), JSON.stringify(plain.matches));
});

// QA round 5 -------------------------------------------------------------------------------------------

test("QA5: the prize sign underlines the claim, not 'Congratulations'", () => {
  const q = (id: string) => analyzeHeuristics(fixture(id).text).matches.find((m) => m.signal === "prize")?.quote;
  eq(q("s01"), "won Rs 50,000 in the BISP lucky draw", "s01 (tour example)");
  eq(q("s02"), "qurandazi mein Rs 50,000 jeet gaya", "s02 Roman Urdu");
  eq(q("s10"), "lucky winner of an iPhone 16", "s10");
  eq(q("s28"), "won the Google Annual Lottery", "s28");
  eq(q("s33"), "Rs 1 lakh ka inaam nikla", "s33");
  eq(q("s16"), "قرعہ اندازی میں 25,000 روپے کا انعام جیت گیا", "s16 Urdu");
  eq(q("s15"), "Rs 25,000 has been approved", "approved amount unchanged");
  // s01 still shows its other signs
  const s01 = analyzeHeuristics(fixture("s01").text).matches.map((m) => m.signal);
  for (const s of ["cnic_ask", "credential_ask"]) assert(s01.includes(s), `s01 ${s}: ${s01}`);
});
