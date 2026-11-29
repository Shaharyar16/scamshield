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
  // money_request is folded into money_to_number when both fire (QA4-P2-03)
  for (const s of ["prize", "cnic_ask", "money_to_number"]) assert(h.signals.includes(s), `s16 missing ${s}: ${h.signals.join(",")}`);
  // RT1: "کوڈ اس نمبر پر بھیج" is a code hand-over, so credential_ask is folded into the more specific whatsapp_code.
  assert(h.signals.includes("whatsapp_code") && !h.signals.includes("credential_ask"), `s16 code ask: ${h.signals.join(",")}`);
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

// ---- stage-0 matches: rules-only results can underline their warning signs ----
import { rulesOnlyVerdict } from "../src/router.ts";
import { SIGNAL_LABEL } from "../src/labels.ts";

test("matches: every quote is an exact substring of the message, ordered, non-overlapping, max 4 (all fixtures)", () => {
  let withMatches = 0;
  for (const f of fixtures) {
    const h = analyzeHeuristics(f.text, ["lucky"]);
    assert(h.matches.length <= 4, `${f.id}: ${h.matches.length} matches`);
    let last = -1;
    for (const m of h.matches) {
      assert(m.quote.length > 0 && f.text.includes(m.quote), `${f.id}: "${m.quote}" not in the message`);
      const at = f.text.indexOf(m.quote, Math.max(0, last));
      assert(at >= last, `${f.id}: matches out of order at "${m.quote}"`);
      last = at + m.quote.length;
      assert(h.signals.includes(m.signal), `${f.id}: match for a signal that didn't fire (${m.signal})`);
      assert(m.signal !== "safety_notice" && m.signal !== "reassurance", `${f.id}: ${m.signal} is not a warning sign`);
    }
    if (h.matches.length) withMatches++;
  }
  assert(withMatches >= 60, `only ${withMatches} fixtures have matches`);
});

test("matches: quotes point at the actual warning words", () => {
  const h = analyzeHeuristics(fixture("s04").text);
  const q = Object.fromEntries(h.matches.map((m) => [m.signal, m.quote]));
  eq(q.new_number, "new number", "the most specific phrase wins over 'phone fell'");
  assert(/urgently/.test(q.urgency ?? ""), `urgency quote: ${q.urgency}`);
  const link = analyzeHeuristics("Update now: wallet-verify-pk.top/update and enter your PIN");
  assert(link.matches.some((m) => m.signal === "suspicious_domain" && m.quote === "wallet-verify-pk.top/update"), JSON.stringify(link.matches));
  const kw = analyzeHeuristics("You are a LUCKY winner", ["lucky"]);
  assert(kw.matches.some((m) => m.signal === "keyword:lucky" && m.quote === "LUCKY"), "keyword quote keeps the original casing");
  const urdu = analyzeHeuristics(fixture("s18").text);
  for (const m of urdu.matches) assert(fixture("s18").text.includes(m.quote), `Urdu quote ${m.quote}`);
  assert(urdu.matches.length >= 2, "Urdu matches found");
});

test("rulesOnlyVerdict fills redFlags from matches with plain reasons; safe stays empty; scoring unchanged", () => {
  const h = analyzeHeuristics(fixture("s01").text);
  const r = rulesOnlyVerdict(h, 1);
  assert(r.redFlags.length >= 2 && r.redFlags.length <= 4, `${r.redFlags.length} flags`);
  for (const f of r.redFlags) {
    assert(fixture("s01").text.includes(f.quote), `quote ${f.quote}`);
    assert(Object.values(SIGNAL_LABEL).includes(f.reason), `reason is a SIGNAL_LABEL: ${f.reason}`);
  }
  eq(rulesOnlyVerdict(analyzeHeuristics(fixture("n13").text), 1).redFlags.length, 0, "safe verdict has no flags");
  eq(h.score, 1, "s01 score unchanged (capped at 1)");
});
