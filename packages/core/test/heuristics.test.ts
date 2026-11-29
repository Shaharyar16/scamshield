import { analyzeHeuristics, findLinks, guessCategory, rulesVerdict, stage0Verdict } from "../src/heuristics.ts";
import { assert, eq, fixture, fixtures, test } from "./harness.ts";

test("heuristics: ordinary short chat skips the model (Latin and Urdu script)", () => {
  for (const f of fixtures.filter((x) => x.label === "safe" && x.text.length < 40)) {
    assert(!analyzeHeuristics(f.text).needsModel, `${f.id} should skip the model`);
  }
  assert(!analyzeHeuristics("جی ٹھیک ہے، کل ملتے ہیں").needsModel, "short plain Urdu skips the model");
});

test("heuristics: every scam is sent to the model with a meaningful score", () => {
  for (const f of fixtures.filter((x) => x.label === "scam")) {
    const h = analyzeHeuristics(f.text);
    assert(h.needsModel, `${f.id} should need the model`);
    assert(h.score >= 0.3, `${f.id} score too low: ${h.score} ${h.signals.join(",")}`);
  }
});

test("heuristics: scams score higher than safe messages on average", () => {
  const avg = (l: string) => { const xs = fixtures.filter((f) => f.label === l).map((f) => analyzeHeuristics(f.text).score); return xs.reduce((a, b) => a + b, 0) / xs.length; };
  assert(avg("scam") > avg("safe") + 0.3, `scam avg ${avg("scam")} vs safe avg ${avg("safe")}`);
});

test("heuristics: short bare money requests still go to the model", () => {
  for (const t of ["send 5000 to this number", "is number par 3000 bhej do jaldi", "pay 2000 to this account now", "Rs 3000 bhej do", "اس نمبر پر 5000 بھیج دیں"]) {
    const h = analyzeHeuristics(t);
    assert(h.needsModel, `"${t}" should need the model (${h.signals.join(",")})`);
    assert(stage0Verdict(t) !== "safe", `"${t}" should not be safe by rules`);
  }
  assert(!analyzeHeuristics("ok I'll send it tomorrow").needsModel, "no amount, no number: ordinary");
});

test("heuristics: Urdu-script rules fire", () => {
  const h = analyzeHeuristics(fixture("s16").text);
  for (const s of ["prize", "cnic_ask", "credential_ask", "money_request"]) assert(h.signals.includes(s), `s16 missing ${s}: ${h.signals.join(",")}`);
  const fam = analyzeHeuristics(fixture("s18").text);
  for (const s of ["new_number", "dont_call", "urgency"]) assert(fam.signals.includes(s), `s18 missing ${s}: ${fam.signals.join(",")}`);
});

test("heuristics: a genuine 'never share this code' notice is dampened, a scam asking for the code is not", () => {
  const otp = analyzeHeuristics(fixture("n13").text);
  assert(otp.signals.includes("safety_notice"), "n13 should have safety_notice");
  eq(stage0Verdict(fixture("n13").text), "safe", "n13 stage 0");
  const scam = analyzeHeuristics("Share the OTP sent to your number and send Rs 500 fee to claim. Never share with anyone else.");
  assert(!scam.signals.includes("safety_notice"), "money ask disables the dampener");
});

test("heuristics: language guess", () => {
  eq(analyzeHeuristics(fixture("s05").text).language, "roman_urdu", "s05");
  eq(analyzeHeuristics(fixture("s03").text).language, "en", "s03");
  eq(analyzeHeuristics(fixture("s17").text).language, "urdu", "s17 (Urdu with a Latin link)");
});

test("heuristics: rules verdict thresholds and categories", () => {
  eq(rulesVerdict(analyzeHeuristics(fixture("s01").text)).verdict, "scam", "s01");
  eq(rulesVerdict(analyzeHeuristics(fixture("s01").text)).category, "fake_prize", "s01 category");
  eq(rulesVerdict(analyzeHeuristics(fixture("s36").text)).category, "fake_prize", "BISP approved + fee is a prize scam");
  eq(rulesVerdict(analyzeHeuristics(fixture("s04").text)).category, "family_emergency", "s04 category");
  eq(guessCategory(["has_link", "suspicious_domain"]), "phishing_link", "link-only");
  eq(guessCategory([]), "other", "nothing");
});

test("findLinks: ignores emails and amounts", () => {
  eq(findLinks("mail claims.office0000@example.com now").length, 0, "email is not a link");
  eq(findLinks("pay Rs.500 at pk-post.shop").join(","), "pk-post.shop", "amount skipped");
});
