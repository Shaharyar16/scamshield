import {
  CATEGORY_LABEL, COMMUNITY_LABEL, DEFAULT_NEXT_STEP, LANGUAGE_LABEL, NEXT_STEP_BY_CATEGORY, PLACEHOLDER_ARIA, SCREENSHOT_AREA_LABEL,
  SIGNAL_LABEL, SITE_LABEL, VERDICT_STAMP, confidenceLabel, formatLatency, nextStepFor, placeholderLabel, screenshotStamp, signalLabel,
  splitMasked, stampFor,
} from "../src/labels.ts";
import type { ReportSite } from "../src/labels.ts";
import { CATEGORY_PHRASE, alertHeadline } from "../src/family.ts";
import type { AlertAction } from "../src/family.ts";
import { CORE_STRINGS, UI_LANG_META, UR_NOTES, isUiLang, labelsFor } from "../src/i18n.ts";
import { CATEGORIES } from "../src/schema.ts";
import { analyzeHeuristics } from "../src/heuristics.ts";
import type { Language, ScamCategory, ScreenshotArea, Verdict } from "../src/types.ts";
import { assert, eq, fixtures, test } from "./harness.ts";

const VERDICTS: Verdict[] = ["scam", "suspicious", "safe"];
const CONFIDENCES = [0, 0.3, 0.59, 0.6, 0.7, 0.84, 0.85, 0.9, 1];
const LATENCIES = [-1, NaN, Infinity, 0, 40, 99, 100, 1234, 2100, 17000, 99_949, 99_950, 123_000];
const SITES = Object.keys(SITE_LABEL) as ReportSite[];
const LANGS = Object.keys(LANGUAGE_LABEL) as Language[];
const AREAS = Object.keys(SCREENSHOT_AREA_LABEL) as ScreenshotArea[];
const EDIT_SIGNALS = ["looks_edited", "cant_confirm", "no_edits_found", "none", undefined] as const;
const ACTIONS: AlertAction[] = ["blocked", "flagged"];
const TOKENS = ["[PERSON_1]", "[PHONE_2]", "[ACCOUNT_3]", "[CNIC_1]", "[CARD_1]", "[EMAIL_1]", "[IBAN_1]", "[HIDDEN_1]", "[link: x.top/…]", "[link: a-b.top]", "[FOO_1]", "hello"];

/** Flatten a strings group to "key" / "key.sub" → value. */
function flat(o: Record<string, unknown>, prefix = ""): [string, string][] {
  const out: [string, string][] = [];
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === "string") out.push([prefix + k, v]);
    else if (v && typeof v === "object") out.push(...flat(v as Record<string, unknown>, `${prefix}${k}.`));
  }
  return out;
}

const URDU_SCRIPT = /[؀-ۿ]/;
// Values that are brand or official names, written in Latin script on purpose.
const LATIN_OK = new Set(["WhatsApp", "SMS", "CNIC", "IBAN"]);

test("i18n: every English key has a non-empty Urdu value, and no extra keys", () => {
  const en = CORE_STRINGS.en as unknown as Record<string, Record<string, unknown>>;
  const ur = CORE_STRINGS.ur as unknown as Record<string, Record<string, unknown>>;
  eq(Object.keys(ur).sort().join(","), Object.keys(en).sort().join(","), "same groups");
  let n = 0;
  for (const g of Object.keys(en)) {
    const e = new Map(flat(en[g]));
    const u = new Map(flat(ur[g]));
    eq([...u.keys()].sort().join(","), [...e.keys()].sort().join(","), `same keys in ${g}`);
    for (const [k, v] of e) {
      assert(v.trim().length > 0, `empty English ${g}.${k}`);
      assert((u.get(k) ?? "").trim().length > 0, `empty Urdu ${g}.${k}`);
      n++;
    }
  }
  assert(n >= 130, `expected the full table, got ${n}`);
});

test("i18n: every SIGNAL_LABEL id (and every fixture signal) has its own Urdu sentence", () => {
  const ur = labelsFor("ur");
  for (const id of Object.keys(SIGNAL_LABEL)) assert(CORE_STRINGS.ur.SIGNAL_LABEL[id], `no Urdu for ${id}`);
  eq(Object.keys(CORE_STRINGS.ur.SIGNAL_LABEL).length, Object.keys(SIGNAL_LABEL).length, "same count");
  for (const x of fixtures)
    for (const s of analyzeHeuristics(x.text).signals)
      if (!s.startsWith("keyword:")) assert(ur.signalLabel(s) !== CORE_STRINGS.ur.SIGNAL_TEMPLATE.fallback, `fallback for ${s}`);
  eq(ur.signalLabel("nope"), CORE_STRINGS.ur.SIGNAL_TEMPLATE.fallback, "unknown id");
  eq(ur.signalLabel("toString"), CORE_STRINGS.ur.SIGNAL_TEMPLATE.fallback, "prototype keys are not labels");
  const kw = ur.signalLabel("keyword:inaam");
  assert(kw.includes("“inaam”") && URDU_SCRIPT.test(kw), kw);
  eq(Object.keys(CORE_STRINGS.ur.NEXT_STEP_BY_CATEGORY).sort().join(","), Object.keys(NEXT_STEP_BY_CATEGORY).sort().join(","), "next-step categories");
});

test("i18n: Urdu strings are in Urdu script, with no arrows or emoji", () => {
  for (const [group, values] of Object.entries(CORE_STRINGS.ur)) {
    for (const [k, v] of flat(values as Record<string, unknown>)) {
      assert(!v.includes("→"), `arrow in ${group}.${k}`);
      assert(!/\p{Extended_Pictographic}/u.test(v), `emoji in ${group}.${k}`);
      assert(URDU_SCRIPT.test(v) || LATIN_OK.has(v) || /^\{\w+\}[: ]/.test(v), `not Urdu script: ${group}.${k} = ${v}`);
      assert(!/\s{2,}/.test(v) && v === v.trim(), `stray spaces in ${group}.${k}`);
    }
  }
  for (const v of Object.values(CORE_STRINGS.en.SIGNAL_LABEL)) assert(!URDU_SCRIPT.test(v), "English stays English");
  // Every note points at a real key.
  for (const key of Object.keys(UR_NOTES)) {
    const [g, ...rest] = key.split(".");
    const group = (CORE_STRINGS.ur as unknown as Record<string, Record<string, unknown>>)[g];
    assert(group && new Map(flat(group)).has(rest.join(".")), `note for unknown key ${key}`);
  }
});

test("i18n: labelsFor('en') is exactly the existing English functions (no behaviour change)", () => {
  const en = labelsFor("en");
  eq(en.lang, "en", "lang"); eq(en.dir, "ltr", "dir");
  for (const c of CATEGORIES) {
    eq(en.categoryLabel(c), CATEGORY_LABEL[c], `category ${c}`);
    eq(en.categoryPhrase(c), CATEGORY_PHRASE[c], `phrase ${c}`);
    if (c !== "none") eq(en.communityLabel(c), COMMUNITY_LABEL[c], `community ${c}`);
    for (const v of VERDICTS) eq(en.nextStepFor({ verdict: v, category: c }), nextStepFor({ verdict: v, category: c }), `next ${v}/${c}`);
    for (const a of ACTIONS) for (const t of ["at 10:42", "", "yesterday at 09:05"])
      eq(en.alertHeadline(" Ammi’s  laptop", c, a, t), alertHeadline(" Ammi’s  laptop", c, a, t), `headline ${c}/${a}/${t}`);
  }
  for (const v of VERDICTS) {
    eq(en.verdictStamp(v), VERDICT_STAMP[v], `stamp ${v}`);
    eq(en.defaultNextStep(v), DEFAULT_NEXT_STEP[v], `default ${v}`);
    for (const c of CONFIDENCES) eq(JSON.stringify(en.stampFor(v, c)), JSON.stringify(stampFor(v, c)), `stampFor ${v} ${c}`);
  }
  for (const c of CONFIDENCES) eq(en.confidenceLabel(c), confidenceLabel(c), `confidence ${c}`);
  for (const ms of LATENCIES) {
    eq(en.formatLatency(ms), formatLatency(ms), `latency ${ms}`);
    eq(en.formatLatencyIn(ms), formatLatency(ms) ? `in ${formatLatency(ms)}` : "", `latency in ${ms}`);
  }
  for (const id of [...Object.keys(SIGNAL_LABEL), "keyword:inaam", "nope"]) eq(en.signalLabel(id), signalLabel(id), `signal ${id}`);
  for (const l of LANGS) eq(en.languageLabel(l), LANGUAGE_LABEL[l], `language ${l}`);
  for (const s of SITES) eq(en.siteLabel(s), SITE_LABEL[s], `site ${s}`);
  for (const a of AREAS) eq(en.screenshotAreaLabel(a), SCREENSHOT_AREA_LABEL[a], `area ${a}`);
  for (const e of EDIT_SIGNALS) eq(JSON.stringify(en.screenshotStamp({ editSignal: e as never })), JSON.stringify(screenshotStamp({ editSignal: e as never })), `shot ${e}`);
  for (const t of TOKENS) eq(en.placeholderLabel(t), placeholderLabel(t), `token ${t}`);
  for (const k of Object.keys(PLACEHOLDER_ARIA)) eq(en.placeholderAria(k), PLACEHOLDER_ARIA[k], `aria ${k}`);
  eq(en.placeholderAria("ZZZ"), "hidden detail", "aria fallback");
  const m = "Hi [PERSON_1], send to [PHONE_2] at [link: a-b.top/…] now";
  eq(JSON.stringify(en.splitMasked(m)), JSON.stringify(splitMasked(m)), "splitMasked");
  // The English words written out for reviewers match what the functions say.
  eq(CORE_STRINGS.en.STAMP_SMALL.scam_very_likely, stampFor("scam", 0.9).small, "stamp small");
  eq(CORE_STRINGS.en.STAMP_SMALL.safe, stampFor("safe", 0.9).small, "stamp small safe");
  eq(CORE_STRINGS.en.LATENCY.under, formatLatency(10), "latency under");
  eq(CORE_STRINGS.en.SIGNAL_TEMPLATE.fallback, signalLabel("nope"), "signal fallback");
  eq(CORE_STRINGS.en.SIGNAL_TEMPLATE.keyword.replace("{word}", "x"), signalLabel("keyword:x"), "keyword template");
  eq(CORE_STRINGS.en.CATEGORY_LABEL, CATEGORY_LABEL, "English records are the same objects");
});

test("i18n: Urdu follows the same rules as English (tones, thresholds, safe has no step)", () => {
  const ur = labelsFor("ur");
  const en = labelsFor("en");
  eq(ur.dir, "rtl", "rtl"); eq(UI_LANG_META.ur.lang, "ur", "lang attr"); eq(UI_LANG_META.ur.nativeName, "اردو", "switch label");
  assert(isUiLang("ur") && isUiLang("en") && !isUiLang("fr") && !isUiLang(undefined), "isUiLang");
  for (const v of VERDICTS) for (const c of CONFIDENCES) {
    const u = ur.stampFor(v, c);
    eq(u.tone, stampFor(v, c).tone, `tone ${v}`);
    assert(URDU_SCRIPT.test(u.big) && URDU_SCRIPT.test(u.small), `urdu stamp ${v} ${c}`);
  }
  assert(ur.stampFor("scam", 0.9).small !== ur.stampFor("scam", 0.7).small, "0.85 threshold kept");
  eq(ur.stampFor("scam", 0.9).big, "فراڈ", "scam stamp");
  eq(ur.confidenceLabel(0.85), CORE_STRINGS.ur.CONFIDENCE.very_sure, "0.85"); eq(ur.confidenceLabel(0.6), CORE_STRINGS.ur.CONFIDENCE.fairly_sure, "0.6");
  eq(ur.confidenceLabel(0.59), CORE_STRINGS.ur.CONFIDENCE.not_sure, "0.59");
  for (const c of CATEGORIES) {
    eq(ur.nextStepFor({ verdict: "safe", category: c }), undefined, `safe ${c}`);
    for (const v of ["scam", "suspicious"] as Verdict[]) {
      const s = ur.nextStepFor({ verdict: v, category: c });
      assert(s && URDU_SCRIPT.test(s), `urdu step ${v}/${c}`);
      eq(s === CORE_STRINGS.ur.DEFAULT_NEXT_STEP[v as "scam"], nextStepFor({ verdict: v, category: c }) === DEFAULT_NEXT_STEP[v], `same fallback rule ${v}/${c}`);
    }
  }
  eq(ur.defaultNextStep("safe"), undefined, "safe default");
  for (const e of EDIT_SIGNALS) {
    const s = ur.screenshotStamp({ editSignal: e as never });
    assert(s.tone === "amber" && s.big === CORE_STRINGS.ur.VERDICT_STAMP.suspicious && URDU_SCRIPT.test(s.small), `shot ${e}`);
  }
  eq(ur.screenshotStamp({ editSignal: "looks_edited" }).small, CORE_STRINGS.ur.SCREENSHOT_STAMP.looks_edited, "edited");
  for (const l of LANGS) assert(URDU_SCRIPT.test(ur.languageLabel(l)), `language ${l}`);
  for (const a of AREAS) assert(URDU_SCRIPT.test(ur.screenshotAreaLabel(a)), `area ${a}`);
  eq(ur.siteLabel("whatsapp"), "WhatsApp", "brand stays Latin");
  for (const c of CATEGORIES) if (c !== "none") assert(URDU_SCRIPT.test(ur.communityLabel(c).title), `community ${c}`);
  eq(en.categoryLabel("fake_prize"), "Fake prize message", "English default untouched");
});

test("i18n: Urdu latency uses Western digits and puts میں after the number", () => {
  const ur = labelsFor("ur");
  eq(ur.formatLatency(2100), "2.1 سیکنڈ", "2.1"); eq(ur.formatLatencyIn(2100), "2.1 سیکنڈ میں", "in 2.1");
  eq(ur.formatLatency(40), "0.1 سیکنڈ سے کم", "under"); eq(ur.formatLatency(123_000), "123 سیکنڈ", "123");
  for (const ms of LATENCIES) {
    eq(ur.formatLatency(ms) === "", formatLatency(ms) === "", `empty iff English empty ${ms}`);
    eq(ur.formatLatency(ms).replace(/[^0-9.]/g, ""), formatLatency(ms).replace(/[^0-9.]/g, ""), `same number ${ms}`);
    assert(!/[٠-٩۰-۹]/.test(ur.formatLatencyIn(ms)), `Western digits ${ms}`);
  }
  eq(ur.formatLatencyIn(-1), "", "invalid");
});

test("i18n: Urdu placeholder labels change only the display text, never the [TOKEN]", () => {
  const ur = labelsFor("ur");
  eq(ur.placeholderLabel("[PERSON_1]"), "شخص 1", "person"); eq(ur.placeholderLabel("[CNIC_2]"), "CNIC 2", "cnic");
  eq(ur.placeholderLabel("[link: x.top/…]"), "لنک: x.top", "link"); eq(ur.placeholderLabel("hello"), "hello", "plain");
  eq(ur.placeholderLabel("[FOO_1]"), "[FOO_1]", "unknown kind"); eq(ur.placeholderLabel("[LINK_1]"), "[LINK_1]", "LINK is not a numbered kind");
  for (const t of TOKENS) eq(ur.placeholderLabel(t) === t, placeholderLabel(t) === t, `same tokens recognised ${t}`);
  const m = "Hi [PERSON_1], send to [PHONE_2] at [link: a-b.top/…] now";
  const parts = ur.splitMasked(m);
  eq(parts.map((p) => p.text).join(""), m, "tokens and text unchanged");
  eq(JSON.stringify(parts.map((p) => p.placeholder?.kind)), JSON.stringify(splitMasked(m).map((p) => p.placeholder?.kind)), "same chips");
  eq(parts[1].placeholder?.label, "شخص 1", "chip label"); eq(parts[1].placeholder?.aria, "چھپایا گیا نام", "chip aria");
  eq(parts[5].placeholder?.label, "لنک: a-b.top", "link chip"); eq(ur.placeholderAria("ZZZ"), "چھپائی گئی تفصیل", "aria fallback");
  for (const k of Object.keys(PLACEHOLDER_ARIA)) assert(URDU_SCRIPT.test(ur.placeholderAria(k)), `aria ${k}`);
});

test("i18n: Urdu alert headline (passive, verb agrees with the phrase)", () => {
  const ur = labelsFor("ur");
  eq(ur.alertHeadline(" Ammi’s  laptop ", "fake_prize", "blocked", "10:42 بجے"), "Ammi’s laptop: 10:42 بجے ایک جعلی انعام کا پیغام روک دیا گیا", "masc blocked");
  eq(ur.alertHeadline("امی کا فون", "fake_job", "flagged", "10:42 بجے"), "امی کا فون: 10:42 بجے نوکری کی ایک جعلی پیشکش پکڑی گئی", "fem flagged");
  eq(ur.alertHeadline("Abu", "investment", "blocked", ""), "Abu: سرمایہ کاری کی ایک جعلی پیشکش روک دی گئی", "fem, no time");
  eq(ur.alertHeadline("Abu", "phishing_link", "flagged", ""), "Abu: ایک خطرناک لنک پکڑا گیا", "masc flagged");
  for (const c of CATEGORIES as readonly ScamCategory[]) for (const a of ACTIONS) {
    const h = ur.alertHeadline("Abu", c, a, "10:42 بجے");
    assert(h.startsWith("Abu: 10:42 بجے ") && h.includes(CORE_STRINGS.ur.CATEGORY_PHRASE[c]) && !/\s{2,}/.test(h), h);
  }
});
