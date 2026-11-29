// RT1 (real budget phone, no Gemini Nano): "you just won 10000rs! ... tell us the code that has been sent to your
// whatsapp" got "No obvious warning signs" from the rules. Red-team set + the whatsapp_code signal + wider prize/AMOUNT.
import { analyzeHeuristics, findCodeAsk, stage0Verdict, HARD_EVIDENCE, STRONG_SIGNALS } from "../src/heuristics.ts";
import { calibrateVerdict, checkMessage, hasRuleFloor, rulesOnlyVerdict, MUST_SHOW_SIGNALS, FLOOR_SECRET_SIGNALS } from "../src/router.ts";
import { SIGNAL_LABEL, signalLabel } from "../src/labels.ts";
import { CORE_STRINGS, UR_NOTES, labelsFor } from "../src/i18n.ts";
import { evaluateMasking, evaluateStage0, pct } from "./eval.ts";
import { assert, eq, leaks, messageBlock, recorder, redteam, test } from "./harness.ts";

const REAL_PHONE = "you just won 10000rs!\nto collect them tell us the code that has been sent to your whatsapp";

test("RT1 regression: the real-phone prize + WhatsApp-code message is a scam from the rules alone", () => {
  const h = analyzeHeuristics(REAL_PHONE);
  for (const s of ["prize", "whatsapp_code"]) assert(h.signals.includes(s), `missing ${s}: ${h.signals.join(",")}`);
  assert(h.needsModel, "needs a model");
  eq(stage0Verdict(REAL_PHONE), "scam", "stage 0 verdict");
  // The amount is part of the prize underline; the code ask is its own underline.
  const quotes = h.matches.map((m) => m.quote);
  assert(quotes.includes("you just won 10000rs"), `prize + amount underlined: ${JSON.stringify(h.matches)}`);
  assert(quotes.includes("tell us the code"), `code ask underlined: ${JSON.stringify(h.matches)}`);
  const r = rulesOnlyVerdict(h, 1);
  eq(r.verdict, "scam", "rules-only verdict");
  eq(r.category, "fake_prize", "category");
  assert(r.advice !== "No obvious warning signs.", "a real next step");
  assert(r.redFlags.some((f) => f.reason === SIGNAL_LABEL.whatsapp_code), JSON.stringify(r.redFlags));
});

test("RT1 red-team fixtures: hygiene (invented numbers, ids, categories, sizes)", () => {
  const scams = redteam.filter((f) => f.label === "scam");
  const safes = redteam.filter((f) => f.label === "safe");
  assert(scams.length >= 150, `only ${scams.length} red-team scams`);
  assert(safes.length >= 100, `only ${safes.length} red-team safes`);
  assert(new Set(redteam.map((f) => f.id)).size === redteam.length, "duplicate ids");
  for (const f of redteam) {
    assert(/^rt-[sn]\d{3}$/.test(f.id) && (f.id[3] === "s") === (f.label === "scam"), `${f.id}: id/label`);
    for (const p of f.pii ?? []) assert(f.text.includes(p), `${f.id}: pii "${p}" not in text`);
    const digits = f.text.replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0)).match(/\d(?:[\s-]?\d){6,}/g) ?? [];
    for (const d of digits) assert(d.replace(/\D/g, "").includes("0000"), `${f.id}: number "${d}" lacks a 0000 block`);
    if (f.label !== "safe") assert(!!f.category && f.category !== "none", `${f.id}: scam needs a category`);
  }
  for (const lang of ["en", "roman_urdu", "urdu"] as const) assert(scams.filter((f) => f.lang === lang).length >= 25, `few ${lang} scams`);
});

test("RT1 gate: every red-team scam is at least 'Check first' from the rules alone; no safe is a scam", () => {
  const e = evaluateStage0(redteam);
  const tricky = redteam.filter((f) => f.label === "safe" && stage0Verdict(f.text) === "suspicious").map((f) => f.id);
  console.log(`red team stage 0: scam->scam ${e.matrix.scam.scam}, scam->check first ${e.matrix.scam.suspicious}, scam->safe ${e.matrix.scam.safe}; safe->safe ${e.matrix.safe.safe}, safe->check first ${e.matrix.safe.suspicious} (${tricky.join(" ")}), safe->scam ${e.matrix.safe.scam}; right direction ${pct(e.directionCorrect / e.total)}`);
  eq(e.matrix.scam.safe, 0, `scams the rules call safe: ${e.misses.filter((m) => m.label === "scam").map((m) => m.id).join(" ")}`);
  eq(e.matrix.safe.scam, 0, `safe messages the rules call scams: ${e.misses.filter((m) => m.label === "safe").map((m) => m.id).join(" ")}`);
  // A few tricky safes may be "Check first" (an OTP for the rider, a family member asking for a code); keep it few.
  assert(tricky.length <= 12, `too many tricky safes at check first: ${tricky.join(" ")}`);
});

test("RT1 masking: every red-team phone/account number is masked with no help from the model", () => {
  const m = evaluateMasking(redteam);
  assert(m.items >= 20, `only ${m.items} pii items`);
  assert(m.leaked.length === 0, `leaked: ${m.leaked.map((l) => `${l.id}:${l.pii}`).join(", ")}`);
});

test("RT1 privacy: red-team PII never reaches the hybrid or cloud adapter (Nano unavailable)", async () => {
  for (const f of redteam.filter((x) => x.pii?.length)) {
    const rec = recorder({ available: false, reply: () => ({ verdict: "scam", confidence: 0.9, category: f.category ?? "other", redFlags: [], advice: "x", names: [], language: f.lang ?? "en" }) });
    await checkMessage(f.text, rec.models);
    eq(rec.onDevice.length, 0, `${f.id}: runOnDevice while unavailable`);
    for (const prompt of [...rec.hybrid, ...rec.cloud]) for (const p of f.pii!) assert(!leaks(messageBlock(prompt), p), `${f.id}: "${p}" reached the cloud path`);
  }
});

const CODE_ASKS = [
  // English
  "tell us the code you got", "give me the code that came on your phone", "share the code we sent to your number", "send me the otp plz",
  "forward the otp", "code that has been sent to your whatsapp, tell it to us", "the code was sent to your mobile, send it to me",
  "reply with the code we sent to ur phone", "plz send the 6 digit code u got", "kindly forward me the otp u recieved",
  "i sent u a code by mistake, can u give it back", "send the code to me, it came on your whatsapp",
  // Roman Urdu
  "jo code aya hai wo bata do", "jo code aya hai wo bhej do", "whatsapp pe code bheja hai", "code bata dein",
  "aapke number pe code aya hoga, mujhe bhej dein", "otp bata do jaldi", "mujhe wo code bhej do jo abhi sms me aya",
  // Urdu script
  "جو کوڈ آیا ہے وہ بتا دیں", "واٹس ایپ پر کوڈ آیا ہے", "آپ کے موبائل پر جو او ٹی پی آیا ہے وہ ہمیں بتا دیں",
];
// A plain "code" with no phone / WhatsApp / SMS / "sent" / "got" context is not a code ask ("tell me the code for the gate").
const NOT_CODE_ASKS = [
  "your OTP is 0000, don't share it", "Your OTP is 0000. Do not share it with anyone.", "share the wifi code", "can u share the wifi code",
  "send me the wifi code plz", "Your WhatsApp code: 000-000. Don't share this code with others", "Share this code with the rider: 0000",
  "Share OTP 0000 with the delivery rider to receive your order.", "aapka delivery code 0000 hai, rider ko bata dein",
  "send me the code for lab 3", "send me the code snippet on whatsapp", "location pin bhej do", "send me ur location pin",
  "wifi ka code bata do yaar", "gate ka code 0000 hai, guard ko bata dena", "use promo code EID20", "the dress code is white",
  "We will never ask you to share your OTP or PIN.", "kisi ko bhi apna otp na batayein", "اپنا کوڈ کسی کو نہ بتائیں",
  "آپ کا او ٹی پی 0000 ہے۔ یہ کوڈ کسی کو نہ بتائیں۔", "وائی فائی کا کوڈ کیا ہے؟", "dont share ur otp with anyone, even me",
  "i'll tell u the code when i get home", "send me the code for the gate",
];

test("RT1 whatsapp_code: fires on code hand-over asks (en, Roman Urdu, Urdu script)", () => {
  for (const t of CODE_ASKS) {
    const h = analyzeHeuristics(t);
    assert(h.signals.includes("whatsapp_code"), `no whatsapp_code: "${t}" -> ${h.signals.join(",")}`);
    assert(stage0Verdict(t) !== "safe", `"${t}" is safe`);
    const m = h.candidates?.find((c) => c.signal === "whatsapp_code");
    assert(m && t.slice(m.index, m.index + m.quote.length) === m.quote, `exact quote for "${t}"`);
  }
});

test("RT1 whatsapp_code: never on genuine notices, wifi/door/promo codes, delivery codes for the rider, map pins, programming code", () => {
  for (const t of NOT_CODE_ASKS) {
    assert(findCodeAsk(t) === null, `findCodeAsk fired on "${t}"`);
    assert(!analyzeHeuristics(t).signals.includes("whatsapp_code"), `whatsapp_code on "${t}"`);
  }
  for (const t of ["your OTP is 0000, don't share it", "share the wifi code", "send me the code for lab 3", "location pin bhej do", "وائی فائی کا کوڈ کیا ہے؟", "dont share ur otp with anyone, even me"])
    eq(stage0Verdict(t), "safe", `"${t}"`);
});

test("RT1 whatsapp_code: folds credential_ask (one sign, the pair weighs 0.35); a hand-over ask beats a 'don't share' line", () => {
  const h = analyzeHeuristics("send me the otp plz");
  assert(h.signals.includes("whatsapp_code") && !h.signals.includes("credential_ask"), h.signals.join(","));
  eq(h.score, 0.35, "credential_ask weight, not 0.65");
  eq(stage0Verdict("send me the otp plz"), "suspicious", "a bare code ask is Check first");
  const sneaky = analyzeHeuristics("tell us the code that came on ur whatsapp, don't share it with anyone else");
  assert(sneaky.signals.includes("whatsapp_code") && !sneaky.signals.includes("safety_notice"), sneaky.signals.join(","));
});

test("RT1 whatsapp_code: hard evidence, strong, must-show, rule floor (with a blocking threat or a scam link)", () => {
  for (const list of [HARD_EVIDENCE, STRONG_SIGNALS, MUST_SHOW_SIGNALS, FLOOR_SECRET_SIGNALS]) assert(list.includes("whatsapp_code"), "listed");
  assert(hasRuleFloor(["whatsapp_code", "threat_block"]), "floor with threat_block");
  assert(hasRuleFloor(["whatsapp_code", "suspicious_domain"]), "floor with a scam link");
  assert(!hasRuleFloor(["whatsapp_code"]), "no floor alone");
  const msg = "aap ka jazzcash account band ho jayega, jo code aya hai wo bata dein";
  const h = analyzeHeuristics(msg);
  assert(h.signals.includes("threat_block") && h.signals.includes("whatsapp_code"), h.signals.join(","));
  const up = calibrateVerdict({ verdict: "suspicious", confidence: 0.6, category: "account_blocked", redFlags: [], advice: "x" }, h);
  eq(up.verdict, "scam", "model suspicious lifted by the floor");
  eq(up.calibrated?.reason, "rule_floor", "reason");
  // A model "scam" backed only by the code ask keeps "scam" (hard evidence, calibration C).
  const only = analyzeHeuristics("plz tell me the 6 digit code u just got");
  eq(calibrateVerdict({ verdict: "scam", confidence: 0.9, category: "other", redFlags: [], advice: "x" }, only).verdict, "scam", "hard evidence");
});

test("RT1 whatsapp_code: English and Urdu labels; the next step is the credential-style default", () => {
  eq(signalLabel("whatsapp_code"), "Asks for a code that came by WhatsApp or SMS.", "English label");
  eq(CORE_STRINGS.ur.SIGNAL_LABEL.whatsapp_code, "واٹس ایپ یا SMS پر آیا کوڈ مانگتا ہے۔", "Urdu label");
  eq(labelsFor("ur").signalLabel("whatsapp_code"), CORE_STRINGS.ur.SIGNAL_LABEL.whatsapp_code, "labelsFor");
  assert(UR_NOTES["SIGNAL_LABEL.whatsapp_code"], "translator note");
  // No category of its own (like credential_ask): a bare code ask gets the generic "Don't send money or codes yet" step.
  const r = rulesOnlyVerdict(analyzeHeuristics("otp bata do jaldi"), 1);
  eq(r.verdict, "suspicious", "verdict");
  eq(r.advice, "Don’t send money or codes yet. Check with the person or company yourself, on a number you already trust.", "next step");
});

test("RT1 prize: 'you/u (just/have/'ve) won', 'won' + an amount, 'aap ne ... jeete'; not 'I won the match'", () => {
  for (const t of ["you just won 10000rs", "u won 10k!!", "you've won Rs.10000", "u have won 50k cash prize", "youve won 1,00,000 rupees",
    "your number won 20k", "won 10 hazar", "aap ne das hazar jeete hain", "you are the lucky winner", "آپ نے 10 ہزار جیتے ہیں"])
    assert(analyzeHeuristics(t).signals.includes("prize") && stage0Verdict(t) !== "safe", `prize: "${t}"`);
  for (const t of ["I won the match today!", "we won the match yaar", "you won the bet, i owe you a pizza", "u won the toss", "you won! rematch?",
    "bro u won the game gg", "you won 2nd place in the race, well done beta", "i won 5000 in the office quiz lol", "we won 10k in the hackathon!!",
    "kal ka match hum jeet gaye!!", "bhai mubarak ho beta hua hai", "Eid mubarak to u and ur family", "office lucky draw tomorrow",
    "congratulations on the baby! mashallah", "میں نے میچ جیت لیا"])
    eq(stage0Verdict(t), "safe", `"${t}"`);
});

test("RT1 AMOUNT: 10000rs, 10,000 rs, rs10000, Rs.10000, 10k, 10 hazar / hzr, das hazar count as money", () => {
  for (const t of ["bhej do 10000rs", "send 10,000 rs now", "send rs10000", "send Rs.10000", "send 10k", "10 hazar bhej do", "10 hzr bhej do",
    "das hazar bhej do", "700 rs easypaisa kar do"])
    assert(analyzeHeuristics(t).signals.includes("money_request"), `money_request: "${t}" -> ${analyzeHeuristics(t).signals.join(",")}`);
});
