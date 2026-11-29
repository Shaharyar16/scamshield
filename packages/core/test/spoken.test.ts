import { CORE_STRINGS, labelsFor, type UiLang } from "../src/i18n.ts";
import { SPOKEN_STRINGS, pickVoice, speakableText, spokenSummary, spokenUrduReview, type VoiceLike } from "../src/spoken.ts";
import { CATEGORIES } from "../src/schema.ts";
import type { ScamCategory, Verdict } from "../src/types.ts";
import { assert, eq, fixtures, test } from "./harness.ts";

const LANGS: UiLang[] = ["en", "ur"];
const VERDICTS: Verdict[] = ["scam", "suspicious", "safe"];
const URDU = /[؀-ۿ]/;

const flags = [{ reason: CORE_STRINGS.en.SIGNAL_LABEL.credential_ask }, { reason: CORE_STRINGS.en.SIGNAL_LABEL.urgency }];

test("spoken: exact English sentences for a scam", () => {
  const s = spokenSummary({ verdict: "scam", confidence: 0.92, category: "fake_prize", redFlags: flags }, "en");
  eq(
    JSON.stringify(s.sentences),
    JSON.stringify([
      "This looks like a scam.",
      "Very likely.",
      "Fake prize message.",
      CORE_STRINGS.en.NEXT_STEP_BY_CATEGORY.fake_prize,
      "Warning signs:",
      "One: Asks for a code, PIN or password.",
      "Two: Rushes you to act right now.",
    ]),
    "sentences",
  );
  eq(s.text, s.sentences.join(" "), "text is the sentences joined");
  eq(s.lang, "en", "lang");
});

test("spoken: exact Urdu sentences for a scam (reasons as shown)", () => {
  const L = labelsFor("ur");
  const reasons = [L.signalLabel("credential_ask"), L.signalLabel("urgency")];
  const s = spokenSummary({ verdict: "scam", confidence: 0.7, category: "family_emergency", reasons }, "ur");
  eq(
    JSON.stringify(s.sentences),
    JSON.stringify([
      "یہ فراڈ لگتا ہے۔",
      "امکان ہے۔",
      `${CORE_STRINGS.ur.CATEGORY_LABEL.family_emergency}۔`,
      CORE_STRINGS.ur.NEXT_STEP_BY_CATEGORY.family_emergency,
      "خطرے کی نشانیاں:",
      `ایک: ${reasons[0]}`,
      `دو: ${reasons[1]}`,
    ]),
    "sentences",
  );
});

test("spoken: every verdict, both languages, every category", () => {
  for (const lang of LANGS) {
    const S = SPOKEN_STRINGS[lang];
    const L = labelsFor(lang);
    for (const verdict of VERDICTS) {
      for (const category of CATEGORIES as readonly ScamCategory[]) {
        for (const confidence of [0.3, 0.7, 0.9]) {
          const s = spokenSummary({ verdict, confidence, category, redFlags: flags }, lang);
          eq(s.sentences[0], S.STAMP[verdict], `${lang} ${verdict} stamp sentence`);
          assert(s.sentences[1]!.startsWith(L.stampFor(verdict, confidence).small), `${lang} ${verdict} small stamp line`);
          if (category !== "none") assert(s.sentences.some((x) => x.startsWith(L.categoryLabel(category))), `${lang} ${category} category`);
          else assert(!s.sentences.some((x) => x.startsWith(L.categoryLabel("none"))), "no 'Ordinary message' line");
          const step = L.nextStepFor({ verdict, category });
          if (step) assert(s.sentences.includes(step), `${lang} ${verdict} ${category} next step`);
          if (verdict === "safe") {
            assert(!s.sentences.includes(S.WARNING_SIGNS), `${lang} safe: no warning signs heading`);
            assert(!step, "safe: no next step");
          } else {
            assert(s.sentences.includes(S.WARNING_SIGNS), `${lang} ${verdict}: warning signs heading`);
            assert(s.sentences.some((x) => x.startsWith(`${S.NUMBER[1]}: `)), `${lang} numbered two`);
          }
          for (const x of s.sentences) {
            assert(!/[[\]]/.test(x), `${lang}: no brackets read aloud: ${x}`);
            assert(/[.!?۔؟:…]["'”’)]*$/u.test(x), `${lang}: each sentence ends: ${x}`);
          }
          if (lang === "ur") assert(URDU.test(s.sentences[0]!) && URDU.test(s.sentences[1]!), "Urdu stamp words");
        }
      }
    }
  }
});

test("spoken: check first and safe wording", () => {
  eq(spokenSummary({ verdict: "suspicious", confidence: 0.5, category: "other" }, "en").sentences.slice(0, 2).join(" "), "Check first. Some warning signs.", "en check first");
  eq(spokenSummary({ verdict: "safe", confidence: 0.9, category: "none" }, "en").text, "This looks safe. No warning signs.", "en safe");
  eq(spokenSummary({ verdict: "safe", confidence: 0.9, category: "none" }, "ur").text, "یہ محفوظ لگتا ہے۔ خطرے کی کوئی نشانی نہیں۔", "ur safe");
  eq(spokenSummary({ verdict: "suspicious", confidence: 0.5, category: "other" }, "ur").sentences.slice(0, 2).join(" "), "پہلے تصدیق کریں۔ کچھ خطرے کی نشانیاں۔", "ur check first");
  // A safe result's model "flags" (it sometimes explains safety as a flag) are not read as warning signs.
  assert(!spokenSummary({ verdict: "safe", confidence: 0.9, category: "none", redFlags: flags }, "en").text.includes("Warning signs"), "safe ignores flags");
  // The safe slip's own heading, as shown.
  eq(spokenSummary({ verdict: "safe", confidence: 0.9, category: "none", nextStep: "Looks like ordinary chat" }, "en").sentences[2], "Looks like ordinary chat.", "safe heading");
});

test("spoken: overrides as shown (Quick check line, heading, no next step)", () => {
  const s = spokenSummary({ verdict: "scam", confidence: 0.9, category: "fake_job", stampSmall: "Quick check", nextStep: "My own heading" }, "en");
  eq(s.sentences.slice(0, 4).join(" "), "This looks like a scam. Quick check. Fake job offer. My own heading.", "overrides");
  eq(spokenSummary({ verdict: "scam", confidence: 0.9, category: "fake_job", categoryLabel: "Fake job offer!", nextStep: "" }, "en").text, "This looks like a scam. Very likely. Fake job offer!", "categoryLabel override");
  eq(spokenSummary({ verdict: "scam", confidence: 0.9, category: "fake_job", categoryLabel: "", nextStep: "" }, "en").text, "This looks like a scam. Very likely.", "categoryLabel ''");
  const none = spokenSummary({ verdict: "scam", confidence: 0.9, category: "fake_job", nextStep: "" }, "en");
  assert(!none.text.includes(CORE_STRINGS.en.NEXT_STEP_BY_CATEGORY.fake_job), "'' = no next step");
});

test("spoken: screenshot is always 'Check first' with the edit signal", () => {
  eq(spokenSummary({ kind: "screenshot", verdict: "scam", confidence: 0.9, editSignal: "looks_edited" }, "en").sentences.slice(0, 2).join(" "), "Check first. Looks edited.", "en edited");
  eq(spokenSummary({ kind: "screenshot", verdict: "safe", confidence: 0.9 }, "en").sentences.slice(0, 2).join(" "), "Check first. No edits found.", "en no edits");
  eq(spokenSummary({ kind: "screenshot", verdict: "suspicious", confidence: 0.5 }, "ur").sentences.slice(0, 2).join(" "), "پہلے تصدیق کریں۔ تصدیق نہیں ہو سکی۔", "ur cant confirm");
  const s = spokenSummary({ kind: "screenshot", verdict: "scam", confidence: 0.9, editSignal: "looks_edited", nextStep: "Check your balance", reasons: ["The amount font differs"] }, "en");
  assert(s.sentences.includes("Check your balance.") && s.sentences.includes("One: The amount font differs."), "screenshot findings");
});

test("spoken: second opinion detail and numbered steps", () => {
  const s = spokenSummary({ verdict: "scam", confidence: 0.95, category: "fake_prize", nextStep: "This is a fake prize scam", detail: "No real draw asks for a fee", steps: ["Delete it", "Block the number"] }, "en");
  eq(
    s.sentences.slice(3).join(" | "),
    "This is a fake prize scam. | No real draw asks for a fee. | What to do: | One: Delete it. | Two: Block the number.",
    "detail and steps",
  );
  const u = spokenSummary({ verdict: "scam", confidence: 0.95, category: "fake_prize", steps: ["اسے ڈیلیٹ کریں"] }, "ur");
  assert(u.sentences.includes("کیا کریں:") && u.sentences.includes("ایک: اسے ڈیلیٹ کریں۔"), "ur steps");
  const many = spokenSummary({ verdict: "scam", confidence: 0.9, reasons: Array.from({ length: 12 }, (_, i) => `R${i}`) }, "en");
  assert(many.sentences.includes("Ten: R9.") && many.sentences.includes("12: R11."), "numbers past ten are digits");
});

test("spoken: mask tokens are read as plain words, never brackets", () => {
  eq(speakableText("Send to [PHONE_1] for [PERSON_2], see [link: x.top/…] or [EMAIL_1] [HIDDEN_1] [CNIC_1] [FOO_3]", "en"),
    "Send to a number for a name, see a link or an email address a hidden word a number a hidden detail", "en words");
  eq(speakableText("[PERSON_1] کو [ACCOUNT_1] پر", "ur"), "ایک نام کو ایک نمبر پر", "ur words");
  // An English model reason inside the Urdu UI keeps English placeholder words.
  const s = spokenSummary({ verdict: "scam", confidence: 0.9, reasons: ["Asks you to pay [PERSON_1]"] }, "ur");
  assert(s.sentences.includes("ایک: Asks you to pay a name."), `mixed: ${s.text}`);
});

test("spoken: online voice gets masked caller text, fixed texts untouched", () => {
  const withPii = fixtures.filter((f) => f.pii && f.pii.length);
  assert(withPii.length > 5, "fixtures with PII");
  for (const lang of LANGS) {
    for (const f of withPii) {
      const s = spokenSummary({ verdict: "scam", confidence: 0.9, category: "other", nextStep: f.text, detail: f.text, reasons: [f.text], steps: [f.text] }, lang, { online: true, names: f.pii });
      for (const p of f.pii!) assert(!s.text.includes(p), `${lang} ${f.id}: '${p}' would reach an online voice`);
    }
    // Every fixed next step and warning sign reads the same when masked (no false positives in our own copy).
    const fixed = [...Object.values(CORE_STRINGS[lang].NEXT_STEP_BY_CATEGORY), ...Object.values(CORE_STRINGS[lang].SIGNAL_LABEL), ...Object.values(CORE_STRINGS[lang].DEFAULT_NEXT_STEP)];
    for (const x of fixed) eq(spokenSummary({ verdict: "scam", confidence: 0.9, nextStep: x }, lang, { online: true }).sentences[2], x, `${lang} fixed text unchanged`);
  }
});

test("spoken: Urdu strings complete for review", () => {
  const r = spokenUrduReview();
  eq(r.ur.NUMBER.length, r.en.NUMBER.length, "numbers");
  for (const k of Object.keys(r.en.PLACEHOLDER)) assert(URDU.test(r.ur.PLACEHOLDER[k as keyof typeof r.ur.PLACEHOLDER]), `ur placeholder ${k}`);
  for (const v of VERDICTS) assert(URDU.test(r.ur.STAMP[v]), `ur stamp ${v}`);
  for (const k of Object.keys(r.notes)) assert(/^[A-Z_]+\.\w+$/.test(k), `note key ${k}`);
});

const v = (lang: string, localService: boolean, name = lang, def = false): VoiceLike => ({ lang, localService, name, default: def });

test("pickVoice: local first, then region, then default", () => {
  eq(pickVoice([v("en-US", false, "Google US"), v("en-US", true, "David")], "en")?.voice.name, "David", "local beats online");
  eq(pickVoice([v("en-US", true), v("en-GB", true), v("en-IN", true)], "en")?.voice.lang, "en-IN", "en-IN before en-GB/US");
  eq(pickVoice([v("en_GB", true), v("en-PK", true)], "en")?.voice.lang, "en-PK", "en-PK first; underscores ok");
  eq(pickVoice([v("en-AU", true, "a"), v("en-AU", true, "b", true)], "en")?.voice.name, "b", "default breaks a tie");
  eq(pickVoice([v("ur-IN", true), v("ur-PK", true)], "ur")?.voice.lang, "ur-PK", "ur-PK first");
  eq(pickVoice([v("UR", true)], "ur")?.voice.lang, "UR", "bare ur");
  eq(pickVoice([v("en-US", true), v("hi-IN", true), v("uz-UZ", true)], "ur"), null, "no Urdu voice (uz is not ur)");
  eq(pickVoice([], "en"), null, "no voices");
  const online = pickVoice([v("en-US", false)], "en");
  assert(online?.online === true, "online flagged");
  assert(pickVoice([v("en-US", true)], "en")?.online === false, "local not online");
});
