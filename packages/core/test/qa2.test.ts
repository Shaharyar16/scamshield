// QA round 2 (docs/QA-round2-web.md): QA2W-P1-06, QA2W-P1-01 (core part), QA2W-P1-02 (core part).
import { analyzeHeuristics, stage0Verdict } from "../src/heuristics.ts";
import { checkMessage, rulesOnlyVerdict } from "../src/router.ts";
import { NEXT_STEP_BY_CATEGORY, nextStepFor, CATEGORY_LABEL, SIGNAL_LABEL, COMMUNITY_LABEL, SCREENSHOT_AREA_LABEL, screenshotStamp, DEFAULT_NEXT_STEP } from "../src/labels.ts";
import { linkReasonText, LINK_CARD, type LinkReason } from "../src/links.ts";
import { PRACTICE_BANK, summarizeRound } from "../src/practice.ts";
import { SCREENSHOT_FALLBACK_ADVICE } from "../src/screenshot.ts";
import { CATEGORY_PHRASE } from "../src/family.ts";
import { assert, eq, fixture, fixtures, recorder, test } from "./harness.ts";

test("QA2W-P1-06: money_to_number never fires on an amount (courier s06), only on a phone/account-shaped number", () => {
  const s06 = analyzeHeuristics(fixture("s06").text);
  assert(!s06.signals.includes("money_to_number"), `s06: ${s06.signals.join(",")}`);
  for (const t of ["Pay Rs 1,450 within 24 hours", "Send Rs 25,000 today", "pay 2027 dues", "Pay PKR 3500 now"]) {
    assert(!analyzeHeuristics(t).signals.includes("money_to_number"), `amount matched: ${t}`);
  }
  for (const t of ["send 5000 to this number", "JazzCash karein 0312 0000473 par", "transfer to 0000 1234 5678 9012", "send it to +92 300 0000917 now", "bhej do is account mein", "send to 03000000771"]) {
    assert(analyzeHeuristics(t).signals.includes("money_to_number"), `number missed: ${t}`);
  }
});

test("QA2W-P1-01: asking for bank / card / account details or a CNIC copy is a warning sign (en, Roman Urdu, Urdu)", () => {
  const cases = [
    "Hi, I saw your ad for the sofa. Can you send me your bank details so I can pay the advance today?",
    "Please share your card details to receive the refund.",
    "Apna account number bhej do, paise abhi transfer karta hoon.",
    "JazzCash number bata do, main payment kar deta hoon.",
    "Send a picture of your CNIC to confirm the booking.",
    "اپنے بینک اکاؤنٹ کی تفصیل بھیجیں تاکہ رقم بھیج سکیں۔",
  ];
  for (const t of cases) {
    const h = analyzeHeuristics(t);
    assert(h.signals.includes("details_ask"), `details_ask missing: ${t} (${h.signals.join(",")})`);
    assert(h.needsModel, `goes to the model: ${t}`);
    assert(stage0Verdict(t) !== "safe", `rules don't call it safe: ${t}`);
  }
  for (const t of ["Your bank details were updated in the app.", "I sent you the account statement yesterday.", "Card details are in your banking app."]) {
    assert(!analyzeHeuristics(t).signals.includes("details_ask"), `false details_ask: ${t}`);
  }
});

test("QA2W-P1-01: the stage-0 'ordinary' result only happens when no warning signal fired (all fixtures)", async () => {
  for (const f of fixtures) {
    const out = await checkMessage(f.text, recorder({ available: false }).models, { cloudEscalationEnabled: false });
    if (out.result.reason !== "ordinary") continue;
    const warn = analyzeHeuristics(f.text).signals.filter((s) => s !== "safety_notice" && s !== "reassurance");
    eq(warn.length, 0, `${f.id}: 'ordinary' with warning signals ${warn.join(",")}`);
    eq(out.result.verdict, "safe", `${f.id}: ordinary is safe`);
  }
  const bank = await checkMessage("Hi, I saw your ad for the sofa. Can you send me your bank details so I can pay the advance today?", recorder({ available: false }).models, { askBeforeCloud: true });
  assert(bank.result.verdict !== "safe" && bank.result.reason === "cloud_not_allowed", `bank-details ask: ${bank.result.verdict}/${bank.result.reason}`);
});

test("QA2W-P1-02: rules-only advice is the category's one next step (same copy as the web)", () => {
  for (const id of ["s01", "s03", "s04", "s06", "s07", "s08"]) {
    const r = rulesOnlyVerdict(analyzeHeuristics(fixture(id).text), 1);
    eq(r.advice, nextStepFor(r), `${id} (${r.category})`);
    assert(!/Be careful/.test(r.advice), `${id}: generic headline gone`);
  }
  eq(rulesOnlyVerdict(analyzeHeuristics(fixture("s04").text), 1).advice, NEXT_STEP_BY_CATEGORY.family_emergency, "family emergency step");
  eq(nextStepFor({ verdict: "suspicious", category: "other" }), DEFAULT_NEXT_STEP.suspicious, "falls back to the verdict step");
  eq(nextStepFor({ verdict: "safe", category: "none" }), undefined, "none for safe");
});

test("QA2W-P1-02: user-facing core strings use curly apostrophes", () => {
  const straight = /\p{L}'\p{L}/u;
  const strings: string[] = [
    ...Object.values(CATEGORY_LABEL), ...Object.values(SIGNAL_LABEL), ...Object.values(NEXT_STEP_BY_CATEGORY) as string[],
    ...Object.values(DEFAULT_NEXT_STEP).filter((x): x is string => !!x), ...Object.values(COMMUNITY_LABEL).flatMap((c) => [c.title, c.subtitle]),
    ...Object.values(SCREENSHOT_AREA_LABEL), ...Object.values(CATEGORY_PHRASE), SCREENSHOT_FALLBACK_ADVICE,
    ...(["looks_edited", "cant_confirm", "no_edits_found"] as const).map((e) => screenshotStamp({ editSignal: e }).small),
    ...Object.values(LINK_CARD).flatMap((c) => [c.title, c.next]),
    ...(["shortener", "odd_tld", "ip_host", "punycode", "mixed_script", "lookalike_brand", "digit_swap", "scam_words", "text_mismatch", "at_sign", "app_download", "many_subdomains", "odd_port", "no_https", "bad_url"] as LinkReason[]).map((id) => linkReasonText({ id, detail: "x" })),
    ...PRACTICE_BANK.flatMap((i) => [i.tip, ...i.whySafe, ...i.redFlags.map((f) => f.reason)]),
    summarizeRound([]).encouragement, summarizeRound([]).sentence,
  ];
  for (const s of strings) assert(!straight.test(s), `straight apostrophe in: ${s}`);
  for (const i of PRACTICE_BANK) for (const f of i.redFlags) assert(i.text.includes(f.quote), `${i.id}: quote still in text after the apostrophe change`);
});

// ---- follow-ups: details category, specific quotes, neutral placeholder for hidden words ----
import { guessCategory } from "../src/heuristics.ts";
import { maskText, unmask, containsPii, looksMaskedForUpload } from "../src/redact.ts";
import { placeholderLabel, splitMasked } from "../src/labels.ts";
import { buildReport } from "../src/report.ts";
import { secondOpinion } from "../src/router.ts";

test("category: a bank-details request without a link is 'other', phishing_link only with a link", () => {
  const noLink = analyzeHeuristics("Hi, I saw your ad for the sofa. Can you send me your bank details so I can pay the advance today?");
  assert(noLink.signals.includes("details_ask"), "details_ask");
  eq(guessCategory(noLink.signals), "other", "no link → other");
  const withLink = analyzeHeuristics("Send your bank details at refund-verify.top to get the money");
  eq(guessCategory(withLink.signals), "phishing_link", "link → phishing_link");
});

test("quotes: the most specific phrase is underlined ('new number', not 'phone fell')", () => {
  const h = analyzeHeuristics(fixture("s04").text);
  eq(h.matches.find((m) => m.signal === "new_number")?.quote, "new number", "s04");
  eq(analyzeHeuristics("My phone fell in the river, call me later").matches.find((m) => m.signal === "new_number")?.quote, "phone fell", "falls back to the first match");
});

test("hidden words: [HIDDEN_n] placeholder, 'Hidden word n' label, unmasked locally, accepted for upload", () => {
  const r = maskText("Send YES to Pindi Bakery and tell Bilal", [], ["YES", "Pindi Bakery"]);
  eq(r.masked, "Send [HIDDEN_2] to [HIDDEN_1] and tell [PERSON_1]", "longest hidden first; names still PERSON");
  eq(unmask(r.masked, r.map), "Send YES to Pindi Bakery and tell Bilal", "round-trip");
  assert(!containsPii(r.masked, r.map) && containsPii("send yes now", r.map), "containsPii checks hidden words as words");
  assert(looksMaskedForUpload(r.masked), "upload rule accepts the placeholder");
  eq(placeholderLabel("[HIDDEN_2]"), "Hidden word 2", "label");
  const chip = splitMasked(r.masked).find((p) => p.placeholder?.kind === "HIDDEN");
  assert(chip?.placeholder?.label === "Hidden word 2" && chip.placeholder.aria === "hidden word", JSON.stringify(chip));
  const d = buildReport(fixture("s07").text, [], { category: "fake_job", language: "en" }, ["YES"]);
  assert(d.maskedText.includes("[HIDDEN_1]") && !/\bYES\b/.test(d.maskedText), `report: ${d.maskedText}`);
});

test("hidden words: second opinion masks them as [HIDDEN_n] and unmasks the answer locally", async () => {
  const text = "Please pay shopkeeper Xyloquent tonight";
  const rec = recorder({ available: true, cloudReply: () => ({ verdict: "suspicious", confidence: 0.6, category: "other", title: "Check [HIDDEN_1] first.", explanation: "", steps: [], reportTo: [] }) });
  const first = (await checkMessage(text, rec.models)).result;
  const op = await secondOpinion(text, first, [], rec.models, { extraNames: ["Xyloquent"] });
  assert(rec.cloud[0].includes("[HIDDEN_1]") && !rec.cloud[0].includes("Xyloquent"), "cloud saw the placeholder only");
  eq(op.title, "Check Xyloquent first.", "unmasked on the client");
});
