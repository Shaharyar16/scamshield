// Writes the Kotlin parity golden for "Read this to me" (packages/core/src/spoken.ts): SPOKEN_STRINGS, speakableText,
// spokenSummary and pickVoice. SpokenParityTest.kt replays every input through the Kotlin port (core Spoken.kt) and
// requires byte-identical sentences, so the Android app reads a verdict aloud with the same words as the web app and
// the extension, in English and in Urdu.
//
//   node --experimental-strip-types apps/android/tools/spoken-golden.ts           (rewrite)
//   node --experimental-strip-types apps/android/tools/spoken-golden.ts --check   (exit 1 if stale)

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CATEGORIES, CORE_STRINGS, SPOKEN_STRINGS, SPOKEN_UR_NOTES, labelsFor, pickVoice, speakableText, spokenSummary,
} from "../../../packages/core/src/index.ts";
import type { SpokenInput, SpokenOptions, UiLang, VoiceLike } from "../../../packages/core/src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const outPath = resolve(here, "../core/src/test/resources/parity/spoken-golden.json");
const fixtures = JSON.parse(readFileSync(resolve(here, "../../../packages/core/test/fixtures/messages.json"), "utf8")) as {
  id: string; text: string; pii?: string[];
}[];

const LANGS: UiLang[] = ["en", "ur"];
const VERDICTS = ["scam", "suspicious", "safe"] as const;
const EDITS = ["looks_edited", "cant_confirm", "no_edits_found"] as const;
const CONFIDENCES = [0, 0.3, 0.59, 0.6, 0.7, 0.84, 0.85, 0.9, 1];

type Case = { lang: UiLang; input: SpokenInput; opts?: SpokenOptions; sentences: string[]; text: string };
const summaries: Case[] = [];
const add = (input: SpokenInput, lang: UiLang, opts?: SpokenOptions) => {
  const s = spokenSummary(input, lang, opts);
  summaries.push({ lang, input, ...(opts ? { opts } : {}), sentences: s.sentences, text: s.text });
};

const enFlags = [{ reason: CORE_STRINGS.en.SIGNAL_LABEL.credential_ask }, { reason: CORE_STRINGS.en.SIGNAL_LABEL.urgency }];

// 1. Every verdict, category and confidence step in both languages (flags as model/rule reasons, and Urdu reasons as shown).
for (const lang of LANGS) {
  const L = labelsFor(lang);
  const shownReasons = [L.signalLabel("credential_ask"), L.signalLabel("urgency"), L.signalLabel("money_request")];
  for (const verdict of VERDICTS) {
    for (const confidence of CONFIDENCES) {
      add({ verdict, confidence }, lang);
      for (const category of CATEGORIES) {
        add({ verdict, confidence, category, redFlags: enFlags }, lang);
        if (confidence === 0.9) add({ verdict, confidence, category, reasons: shownReasons }, lang);
      }
    }
  }
}

// 2. Overrides as shown: stamp line, heading, category line, none.
for (const lang of LANGS) {
  add({ verdict: "scam", confidence: 0.9, category: "fake_job", stampSmall: "Quick check", nextStep: "My own heading" }, lang);
  add({ verdict: "scam", confidence: 0.9, category: "fake_job", stampSmall: "فوری جانچ", nextStep: "اپنی سرخی" }, lang);
  add({ verdict: "scam", confidence: 0.9, category: "fake_job", categoryLabel: "Fake job offer!", nextStep: "" }, lang);
  add({ verdict: "scam", confidence: 0.9, category: "fake_job", categoryLabel: "", nextStep: "", stampSmall: "" }, lang);
  add({ verdict: "safe", confidence: 0.9, category: "none", nextStep: "Looks like ordinary chat" }, lang);
  add({ verdict: "safe", confidence: 0.9, category: "none", redFlags: enFlags }, lang);
  add({ verdict: "suspicious", confidence: 0.5, category: "other", nextStep: "   ", detail: "", reasons: ["", "  ", "Real one"] }, lang);
  // Sentence ends: quotes after a full stop, ellipsis, Urdu question mark, a colon, Latin text inside Urdu.
  add({
    verdict: "scam", confidence: 0.9, nextStep: "He said “pay now.”", detail: "Wait…",
    reasons: ["کیا یہ سچ ہے؟", "Note:", "It ends with a bracket (see above)", "یہ پیغام جعلی ہے", "Mixed text اردو", "'quoted.'"],
  }, lang);
  // "$" in a line is kept as is (JS replacement patterns in "{n}: {text}").
  add({ verdict: "scam", confidence: 0.9, reasons: ["Pay $$ and $& and $` and $' now", "Costs $50"], steps: ["Send $1 to {n}", "{text} stays"] }, lang);
}

// 3. Screenshots: always "Check first" with the edit signal line.
for (const lang of LANGS) {
  const L = labelsFor(lang);
  for (const verdict of VERDICTS) {
    for (const editSignal of [undefined, ...EDITS]) {
      add({ kind: "screenshot", verdict, confidence: 0.8, ...(editSignal ? { editSignal } : {}) }, lang);
    }
    add({
      kind: "screenshot", verdict, confidence: 0.8, editSignal: "looks_edited",
      nextStep: verdict === "safe" ? "Nothing looks changed, but still check your own balance" : "Check your balance before you hand anything over",
      reasons: ["The amount font differs. It is bolder than the rest", "The time 14:72 is not a real time"],
      detail: `${lang === "en" ? "Do this instead:" : "اس کے بجائے یہ کریں:"} ${L.defaultNextStep("suspicious")}`,
    }, lang);
  }
}

// 4. Second opinion: title, explanation, numbered steps; placeholders and names inside.
for (const lang of LANGS) {
  add({
    verdict: "scam", confidence: 0.95, category: "fake_prize", nextStep: "This is a fake prize scam",
    detail: "No real draw asks [PERSON_1] for a fee at [PHONE_1].", steps: ["Delete it", "Block [PHONE_1]", "Tell [PERSON_2]"],
  }, lang);
  add({ verdict: "suspicious", confidence: 0.6, category: "family_emergency", nextStep: "یہ مشکوک ہے", detail: "[PERSON_1] کو فون کریں", steps: ["اسے ڈیلیٹ کریں", "[ACCOUNT_1] پر پیسے نہ بھیجیں"] }, lang);
  add({ verdict: "safe", confidence: 0.9, category: "none", nextStep: "Looks fine", steps: ["Nothing to do"] }, lang);
}

// 5. Numbers past ten are digits.
for (const lang of LANGS) {
  add({ verdict: "scam", confidence: 0.9, reasons: Array.from({ length: 12 }, (_, i) => `R${i}`), steps: Array.from({ length: 11 }, (_, i) => `S${i}`) }, lang);
}

// 6. An online voice: every caller-provided line masked on the device first (all fixtures, with and without known names).
for (const lang of LANGS) {
  for (const f of fixtures) {
    const input: SpokenInput = { verdict: "scam", confidence: 0.9, category: "other", nextStep: f.text, detail: f.text, reasons: [f.text], steps: [f.text] };
    add(input, lang, { online: true, names: f.pii ?? [] });
    if (f.pii?.length) add(input, lang, { online: true });
  }
  for (const f of fixtures.slice(0, 15)) add({ verdict: "suspicious", confidence: 0.5, nextStep: f.text, reasons: [f.text] }, lang, { online: false, names: f.pii ?? [] });
  const fixed = [...Object.values(CORE_STRINGS[lang].NEXT_STEP_BY_CATEGORY), ...Object.values(CORE_STRINGS[lang].SIGNAL_LABEL), ...Object.values(CORE_STRINGS[lang].DEFAULT_NEXT_STEP)];
  add({ verdict: "scam", confidence: 0.9, reasons: fixed }, lang, { online: true, names: ["Ayesha"] });
}

// speakableText
const tokenTexts = [
  "Send to [PHONE_1] for [PERSON_2], see [link: x.top/…] or [EMAIL_1] [HIDDEN_1] [CNIC_1] [FOO_3]",
  "[ACCOUNT_12] [CARD_1] [IBAN_2] [LINK_1] [OTHER_1] [person_1] PERSON_1 [PERSON_] [link:] [link: a]b]",
  "[PERSON_1] کو [ACCOUNT_1] پر",
  "  many   spaces\n\tand nbsp　 ",
  "",
];
const speakable = LANGS.flatMap((lang) => tokenTexts.map((t) => [t, lang, speakableText(t, lang)]));

// pickVoice
const v = (lang: string, localService: boolean, name = lang, def = false): VoiceLike => ({ lang, localService, name, default: def });
const voiceSets: VoiceLike[][] = [
  [v("en-US", false, "Google US"), v("en-US", true, "David")],
  [v("en-US", true), v("en-GB", true), v("en-IN", true)],
  [v("en_GB", true), v("en-PK", true)],
  [v("en-AU", true, "a"), v("en-AU", true, "b", true)],
  [v("ur-IN", true), v("ur-PK", true)],
  [v("UR", true)],
  [v("en-US", true), v("hi-IN", true), v("uz-UZ", true)],
  [],
  [v("en-US", false)],
  [v("ur-PK", false, "ur-pk-x-cfn-network"), v("ur-IN", true, "ur-in-x-urb-local")],
  [v("ur-PK", false, "net"), v("en-US", true, "local")],
  [v(" en-us ", true, "spaced"), v("english", true, "not-a-tag"), v("en-", true, "dash")],
  [v("en-US", true, "x", true), v("en-PK", true, "y")],
];
const voices = LANGS.flatMap((lang) => voiceSets.map((set) => {
  const p = pickVoice(set, lang);
  return { lang, voices: set, pick: p ? set.indexOf(p.voice) : null, online: p ? p.online : null };
}));

const golden = { strings: SPOKEN_STRINGS, notes: SPOKEN_UR_NOTES, speakable, summaries, voices };
const json = `${JSON.stringify(golden, null, 1)}\n`;
if (process.argv.includes("--check")) {
  const same = existsSync(outPath) && readFileSync(outPath, "utf8") === json;
  if (!same) {
    console.error("spoken-golden.json is stale: node --experimental-strip-types apps/android/tools/spoken-golden.ts");
    process.exit(1);
  }
  console.log(`spoken-golden.json is up to date (${summaries.length} summaries)`);
} else {
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, json);
  console.log(`wrote ${outPath} (${summaries.length} summaries, ${(json.length / 1024).toFixed(0)} KB)`);
}
