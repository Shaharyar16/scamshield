// QA round 3 (docs/QA.md, "QA round 3"): QA3-P1-01, QA3-P1-03 (core part), QA3-P1-04, QA3-P2-05, timeout.
import { analyzeHeuristics } from "../src/heuristics.ts";
import { checkMessage, calibrateVerdict, rulesOnlyVerdict, addMissingRuleFlags, tidySentence, hasRuleFloor, normalizeVerdict, DEFAULT_ON_DEVICE_TIMEOUT_MS } from "../src/router.ts";
import { verdictPrompt, PROMPT_VERSION } from "../src/prompts.ts";
import { SIGNAL_LABEL } from "../src/labels.ts";
import type { ModelAdapters } from "../src/types.ts";
import { assert, eq, fixture, fixtures, test } from "./harness.ts";

/** The "Parcel held at customs" email from /try/email.html (invented). */
const PARCEL = "Your parcel is held at customs. Pay Rs 1,450 within 24 hours to release it or it will be returned to sender. Pay here: parcel-delivery-pk.online/pay";

const onDevice = (reply: object): ModelAdapters => ({
  isOnDeviceAvailable: async () => true,
  runOnDevice: async () => ({ text: JSON.stringify(reply) }),
  runHybrid: async () => { throw new Error("hybrid must not run"); },
  runCloud: async () => { throw new Error("cloud must not run"); },
});
const nano = (o: object = {}) => ({ verdict: "suspicious", confidence: 0.7, category: "courier_fee", redFlags: [], advice: "Check with the courier.", names: [], language: "en", ...o });

// QA3-P1-01 ---------------------------------------------------------------------------------------------

test("QA3-P1-01: Nano's 'suspicious' on the customs-fee email with a lookalike link stays 'scam'", async () => {
  const out = await checkMessage(PARCEL, onDevice(nano()));
  eq(out.result.source, "on-device", "source");
  eq(out.result.verdict, "scam", "floor keeps the scam verdict");
  eq(out.result.category, "courier_fee", "model category kept");
  eq(out.result.calibrated?.reason, "rule_floor", "calibration reason");
  eq(out.result.calibrated?.from, "suspicious", "from");
});

test("QA3-P1-01: the floor needs BOTH a money demand and a scam-looking link", () => {
  const v = { verdict: "suspicious" as const, confidence: 0.6, category: "other" as const, redFlags: [], advice: "x" };
  const fee = calibrateVerdict(v, analyzeHeuristics("Your parcel is held. Pay Rs 300 delivery charges at the counter."));
  eq(fee.verdict, "suspicious", "fee without a link");
  const plain = calibrateVerdict(v, analyzeHeuristics("Your parcel is held. Pay Rs 300 delivery charges here: tcs.com.pk/track"));
  eq(plain.verdict, "suspicious", "fee with an ordinary link");
  const link = calibrateVerdict(v, analyzeHeuristics("Track your parcel at parcel-delivery-pk.online/track"));
  eq(link.verdict, "suspicious", "scam-looking link without a money demand");
  const both = calibrateVerdict(v, analyzeHeuristics(PARCEL));
  eq(both.verdict, "scam", "both");
  eq(both.category, "courier_fee", "'other' replaced with the rules' category");
  // a "safe" is never upgraded
  eq(calibrateVerdict({ ...v, verdict: "safe" as const }, analyzeHeuristics(PARCEL)).verdict, "safe", "safe untouched");
});

test("QA3-P1-01: across the fixtures the floor only ever fires on scam-labelled messages", () => {
  let fired = 0;
  for (const f of fixtures) {
    if (!hasRuleFloor(analyzeHeuristics(f.text).signals)) continue;
    fired++;
    eq(f.label, "scam", `floor fired on ${f.id}`);
  }
  assert(fired >= 3, `floor fired on ${fired} fixtures`);
});

// QA3-P1-03 ---------------------------------------------------------------------------------------------

test("QA3-P1-03: a PIN ask Nano left out is added as a numbered flag with the rules' exact quote", async () => {
  const s03 = fixture("s03").text;
  const out = await checkMessage(s03, onDevice(nano({ verdict: "scam", category: "account_blocked",
    redFlags: [{ quote: "BLOCKED in 2 hours", reason: "Threats account blocking with a short timeframe" }] })));
  const pin = out.result.redFlags.find((f) => f.quote === "4-digit PIN");
  assert(pin, JSON.stringify(out.result.redFlags));
  eq(pin.reason, SIGNAL_LABEL.credential_ask, "plain rules reason");
  assert(s03.includes(pin.quote), "quote is an exact substring");
  // QA4-P1-02: the model's flag on "BLOCKED in 2 hours" takes the rule's label; the quick look fills the rest
  eq(out.result.redFlags.length, 4, "the quick look's 4 signs");
});

test("QA3-P1-03: a sign the model already flagged (overlapping quote) is not added twice", () => {
  const s03 = fixture("s03").text;
  const h = analyzeHeuristics(s03);
  const flags = addMissingRuleFlags([{ quote: "enter your 4-digit PIN", reason: "It asks for your PIN." }], h.matches, s03);
  eq(flags.filter((f) => /PIN/.test(f.quote)).length, 1, "covered: no second PIN flag");
});

test("QA3-P1-03: CNIC and money-to-number asks are added too; a full list makes room; max 4", () => {
  const msg = "Congratulations! BISP Rs 25,000 approved. Send your CNIC and pay Rs 500 fee. JazzCash karein 0312 0000473 abhi.";
  const h = analyzeHeuristics(msg);
  const model = [
    { quote: "Congratulations", reason: "a" }, { quote: "BISP", reason: "b" },
    { quote: "Rs 25,000 approved", reason: "c" }, { quote: "abhi", reason: "d" },
  ];
  assert(h.matches.some((m) => m.signal === "cnic_ask"), `cnic underlined by the rules: ${JSON.stringify(h.matches)}`);
  const out = addMissingRuleFlags(model, h.matches, msg);
  eq(out.length, 4, "still max 4");
  assert(out.some((f) => f.reason === SIGNAL_LABEL.cnic_ask), `cnic added: ${JSON.stringify(out)}`);
  eq(out[0].quote, "Congratulations", "the model's first flags stay");
});

test("QA3-P1-03: a calibrated 'safe' gets no flags added", async () => {
  const out = await checkMessage("Can you call me when you're free? Need to discuss the plan for Eid.", onDevice(nano({ confidence: 0.6, category: "other" })));
  eq(out.result.verdict, "safe", "calibrated to safe");
  eq(out.result.redFlags.length, 0, "no flags");
});

test("QA3-P1-03: model advice and reasons become one plain sentence", () => {
  eq(tidySentence("Do not click the link; your wallet will likely be compromised."), "Do not click the link.", "semicolon chain cut");
  eq(tidySentence("delete it"), "Delete it.", "capital and full stop");
  eq(tidySentence("  It asks for your PIN!  "), "It asks for your PIN!", "keeps its own punctuation");
  eq(tidySentence("پن کوڈ مت بتائیں"), "پن کوڈ مت بتائیں.", "Urdu gets a stop");
  eq(tidySentence("پن کوڈ مت بتائیں۔"), "پن کوڈ مت بتائیں۔", "Urdu full stop kept");
  eq(tidySentence(""), "", "empty");
  const v = normalizeVerdict({ verdict: "scam", advice: "do not click the link; your wallet will likely be compromised", redFlags: [{ quote: "BLOCKED", reason: "threatens to block the account" }] }, fixture("s03").text);
  eq(v.advice, "Do not click the link.", "advice tidied");
  eq(v.redFlags[0].reason, "Threatens to block the account.", "reason tidied");
});

test("QA3-P1-03: prompt v6 asks for short plain reasons and one calm step, and stays short", () => {
  assert(/^v([6-9]|\d{2,})$/.test(PROMPT_VERSION), "version bumped past v5");
  const p = verdictPrompt("", []);
  assert(p.length < 1300, `template is ${p.length} chars`);
  assert(/no semicolons/.test(p) && /one sentence/.test(p), "advice rule");
  assert(/PIN, code, CNIC or money/.test(p), "always flag code / CNIC / money asks");
  assert(/one short plain sentence/.test(p), "reason rule");
});

// QA3-P1-04 ---------------------------------------------------------------------------------------------

test("QA3-P1-04: the quick look on s03 underlines the PIN ask (priority, not position)", () => {
  const s03 = fixture("s03").text;
  const h = analyzeHeuristics(s03);
  const r = rulesOnlyVerdict(h, 1);
  assert(r.redFlags.some((f) => f.quote === "4-digit PIN" && f.reason === SIGNAL_LABEL.credential_ask), JSON.stringify(r.redFlags));
  eq(h.matches.length, 4, "max 4");
  // numbered by position
  const at = h.matches.map((m) => s03.indexOf(m.quote));
  assert(at.every((x, i) => i === 0 || x > at[i - 1]), `ordered by position: ${at}`);
  assert(!h.matches.some((m) => m.quote === "biometric"), "'biometric' is not underlined");
});

test("QA3-P1-04: hard evidence beats weaker signs that come earlier; overlaps still dropped", () => {
  const msg = "Dear customer, helpline update: verify your KYC with our officer, urgent, last chance, send the 6-digit code we sent you.";
  const h = analyzeHeuristics(msg);
  // RT1: "send the 6-digit code" is a code hand-over: whatsapp_code (credential_ask folded into it).
  assert(h.matches.some((m) => m.signal === "whatsapp_code"), JSON.stringify(h.matches));
  for (const m of h.matches) assert(msg.includes(m.quote), `exact substring: ${m.quote}`);
  for (let i = 1; i < h.matches.length; i++) {
    const a = msg.indexOf(h.matches[i - 1].quote), b = msg.indexOf(h.matches[i].quote);
    assert(b >= a + h.matches[i - 1].quote.length, "no overlaps, by position");
  }
  // with 4+ strong signs, the weaker ones (helpline, verify, last chance) that come first are not underlined
  const many = analyzeHeuristics("Dear customer, helpline update: verify your KYC with our officer, last chance. Your account will be blocked, urgent: send the 6-digit code we sent you and pay Rs 500 now.");
  eq(many.matches.length, 4, "max 4");
  for (const m of many.matches) assert(!["impersonate_official", "verify_update", "scarcity"].includes(m.signal), `weak sign chosen: ${JSON.stringify(many.matches)}`);
});

test("QA3-P1-04: the verify_update underline is 'verification' / 'Update now' / 'verify', never inside a link", () => {
  const a = analyzeHeuristics("Your biometric verification is incomplete. Reply today.");
  eq(a.matches.find((m) => m.signal === "verify_update")?.quote, "verification", "verification over biometric");
  const b = analyzeHeuristics("KYC pending. Update now to continue.");
  eq(b.matches.find((m) => m.signal === "verify_update")?.quote, "Update now", "Update now");
  const c = analyzeHeuristics("Open wallet-verify-pk.top to verify today");
  eq(c.matches.find((m) => m.signal === "verify_update")?.quote, "verify", "the word, not the domain");
  assert(c.matches.some((m) => m.quote === "wallet-verify-pk.top"), "the link stays underlined");
});

// QA3-P2-05 ---------------------------------------------------------------------------------------------

test("QA3-P2-05: one link is one warning sign", () => {
  const LINK = ["has_link", "short_link", "suspicious_domain", "lookalike_domain"];
  const s03 = analyzeHeuristics(fixture("s03").text);
  eq(s03.signals.filter((s) => LINK.includes(s)).length, 1, `s03 link signs: ${s03.signals.join(",")}`);
  eq(s03.matches.filter((m) => LINK.includes(m.signal)).length, 1, "one underline for the link");
  const plain = analyzeHeuristics("Photos from the wedding are here: jazzcash-help.com/login");
  assert(plain.signals.includes("has_link"), `a plain (not low-risk) link still counts once: ${plain.signals}`);
  for (const f of fixtures) {
    const h = analyzeHeuristics(f.text);
    const link = h.signals.filter((s) => LINK.includes(s));
    assert(!(link.includes("has_link") && link.length > 1), `${f.id}: has_link next to a specific link sign`);
    // every link sign in signals that is underlined is underlined exactly once
    eq(h.matches.filter((m) => LINK.includes(m.signal)).length <= 1, true, `${f.id}: one link underline`);
  }
});

test("QA3-P2-05: the score still counts every link sign (accuracy unchanged)", () => {
  const h = analyzeHeuristics(fixture("s03").text);
  // credential .35 + threat .3 + urgency .2 + verify .15 + link .1 + suspicious .25 + lookalike .2 -> capped at 1
  eq(h.score, 1, "score");
});

// Timeout --------------------------------------------------------------------------------------------------

test("QA3: the default on-device budget is 90 s", () => {
  eq(DEFAULT_ON_DEVICE_TIMEOUT_MS, 90_000, "default");
});

test("QA3 follow-up: each rule counts once (loan_offer, stranger_friendly, account_alert were listed twice)", () => {
  eq(analyzeHeuristics("Hi dear, want to be friends?").score, 0.1, "stranger_friendly once");
  eq(analyzeHeuristics("We noticed unusual activity on your account").score, 0.1, "account_alert once");
  eq(analyzeHeuristics("Instant loan available for everyone").score, 0.3, "loan_offer once");
});
