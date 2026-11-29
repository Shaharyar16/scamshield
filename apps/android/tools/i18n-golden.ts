// Writes the Kotlin parity golden for the UI-language fixed texts (packages/core/src/i18n.ts: CORE_STRINGS and
// labelsFor("en" | "ur")). I18nParityTest.kt replays the same inputs through the Kotlin port (core I18n.kt) and
// requires byte-identical strings, so the Android app shows the same Urdu verdicts, advice and warning signs as
// the web app and the extension.
//
//   node --experimental-strip-types apps/android/tools/i18n-golden.ts           (rewrite)
//   node --experimental-strip-types apps/android/tools/i18n-golden.ts --check   (exit 1 if stale)

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CORE_STRINGS, UR_NOTES, UI_LANGS, UI_LANG_META, labelsFor, CATEGORIES, SIGNAL_LABEL } from "../../../packages/core/src/index.ts";
import type { UiLang } from "../../../packages/core/src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const outPath = resolve(here, "../core/src/test/resources/parity/i18n-golden.json");

/** { a: { b: "x", c: { d: "y" } } } -> { "a.b": "x", "a.c.d": "y" } */
function flatten(o: Record<string, unknown>, prefix = "", out: Record<string, string> = {}): Record<string, string> {
  for (const [k, v] of Object.entries(o)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out[key] = v;
    else flatten(v as Record<string, unknown>, key, out);
  }
  return out;
}

const verdicts = ["safe", "suspicious", "scam"] as const;
const languages = ["en", "roman_urdu", "urdu", "other"] as const;
const sites = ["whatsapp", "sms", "gmail", "web", "other"] as const;
const areas = ["amount", "time", "date", "name", "reference", "status_bar", "logo", "layout", "other"] as const;
const edits = ["looks_edited", "cant_confirm", "no_edits_found"] as const;
const confidences = [0, 0.1, 0.3, 0.5, 0.59, 0.6, 0.61, 0.7, 0.84, 0.849, 0.85, 0.86, 0.9, 0.99, 1];
const latencies = [-1, 0, 1, 50, 99, 99.9, 100, 149, 150, 151, 250, 949, 950, 1000, 2100, 2149, 2150, 4321, 14249, 14250, 59999, 99949, 99950, 99999, 100000, 100499, 100500, 123456, 3600000];
const signalIds = [...Object.keys(SIGNAL_LABEL), "keyword:inaam", "keyword:BISP qurandazi", "keyword:", "low_risk_link", "not_a_signal"];
const tokens = [
  "[PERSON_1]", "[PERSON_12]", "[PHONE_2]", "[ACCOUNT_1]", "[CNIC_1]", "[CARD_3]", "[EMAIL_1]", "[IBAN_1]", "[HIDDEN_4]", "[LINK_1]", "[OTHER_1]",
  "[link: bisp-inaam.site/…]", "[link: x.top]", "[link: a/b]", "PERSON_1", "[person_1]", "plain text", "",
];
const ariaKinds = ["PERSON", "PHONE", "ACCOUNT", "CNIC", "CARD", "EMAIL", "IBAN", "HIDDEN", "LINK", "OTHER", "fallback", ""];
const maskedTexts = [
  "Dear [PERSON_1], send Rs 5,000 to [PHONE_1] or [ACCOUNT_2] now. [link: wallet-verify-pk.top/…]",
  "[CNIC_1][CARD_1] and [EMAIL_1], [IBAN_1], [HIDDEN_1].",
  "Nothing to hide here.",
  "",
  "[link: x.top] only",
  "Odd [OTHER_1] token and [PERSON_1] end",
];
const timePhrase: Record<UiLang, string[]> = { en: ["at 10:42", "", "yesterday at 9:05", "on 3 Nov"], ur: ["10:42 بجے", "", "کل 9:05 بجے"] };
const deviceLabels = [" Ammi’s  phone", "امی کا فون", "  ", "Abbu"];

function cases(lang: UiLang) {
  const L = labelsFor(lang);
  return {
    lang: L.lang,
    dir: L.dir,
    meta: UI_LANG_META[lang],
    categoryLabel: CATEGORIES.map((c) => [c, L.categoryLabel(c)]),
    verdictStamp: verdicts.map((v) => [v, L.verdictStamp(v)]),
    stampFor: verdicts.flatMap((v) => confidences.map((c) => ({ verdict: v, confidence: c, ...L.stampFor(v, c) }))),
    confidenceLabel: confidences.map((c) => [c, L.confidenceLabel(c)]),
    defaultNextStep: verdicts.map((v) => [v, L.defaultNextStep(v) ?? null]),
    nextStepFor: verdicts.flatMap((v) => CATEGORIES.map((c) => ({ verdict: v, category: c, text: L.nextStepFor({ verdict: v, category: c }) ?? null }))),
    signalLabel: signalIds.map((id) => [id, L.signalLabel(id)]),
    languageLabel: languages.map((l) => [l, L.languageLabel(l)]),
    siteLabel: sites.map((s) => [s, L.siteLabel(s)]),
    communityLabel: CATEGORIES.filter((c) => c !== "none").map((c) => [c, L.communityLabel(c as never)]),
    screenshotAreaLabel: areas.map((a) => [a, L.screenshotAreaLabel(a)]),
    screenshotStamp: edits.map((e) => [e, L.screenshotStamp({ editSignal: e })]),
    formatLatency: latencies.map((ms) => [ms, L.formatLatency(ms)]),
    formatLatencyIn: latencies.map((ms) => [ms, L.formatLatencyIn(ms)]),
    placeholderLabel: tokens.map((t) => [t, L.placeholderLabel(t)]),
    placeholderAria: ariaKinds.map((k) => [k, L.placeholderAria(k)]),
    splitMasked: maskedTexts.map((m) => ({ masked: m, parts: L.splitMasked(m).map((p) => (p.placeholder ? { text: p.text, ...p.placeholder } : { text: p.text })) })),
    categoryPhrase: CATEGORIES.map((c) => [c, L.categoryPhrase(c)]),
    alertHeadline: deviceLabels.flatMap((label) => CATEGORIES.flatMap((c) => (["blocked", "flagged"] as const).flatMap((action) =>
      timePhrase[lang].map((time) => ({ label, category: c, action, time, headline: L.alertHeadline(label, c, action, time) }))))),
  };
}

const golden = {
  langs: UI_LANGS,
  coreStrings: Object.fromEntries(UI_LANGS.map((l) => [l, flatten(CORE_STRINGS[l] as unknown as Record<string, unknown>)])),
  notes: UR_NOTES,
  cases: Object.fromEntries(UI_LANGS.map((l) => [l, cases(l)])),
};

const json = `${JSON.stringify(golden, null, 1)}\n`;
if (process.argv.includes("--check")) {
  const same = existsSync(outPath) && readFileSync(outPath, "utf8") === json;
  if (!same) {
    console.error("i18n-golden.json is stale: node --experimental-strip-types apps/android/tools/i18n-golden.ts");
    process.exit(1);
  }
  console.log("i18n-golden.json is up to date");
} else {
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, json);
  console.log(`wrote ${outPath}`);
}
