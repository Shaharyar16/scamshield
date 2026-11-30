// UI language support for ScamShield's fixed texts (Phase 9.1). Pure: no DOM, no runtime deps.
//
// English stays the default and is NOT copied here: `labelsFor("en")` delegates to the existing functions in
// labels.ts / family.ts unchanged (the Android parity goldens depend on them). Urdu mirrors every fixed text.
// Model prompts and model outputs are never translated. Mask tokens like [PERSON_1] never change; only their
// display labels ("Person 1" / "شخص 1") do.
//
// Urdu style: everyday Pakistani Urdu in Urdu script, plain words for an older relative. Brand and official
// names stay in Latin script as Pakistanis write them: ScamShield, Gemini, Gemini Nano, WhatsApp, Gmail, BISP,
// CNIC, PTA, PIN, SMS, IBAN. Digits stay Western (0-9). No invented facts (no helpline numbers).
//
// Review: `node --experimental-strip-types scripts/urdu-review.mjs` writes docs/URDU_REVIEW.md from
// CORE_STRINGS + UR_NOTES. Edit Urdu here, in CORE_STRINGS.ur.

import type { Language, ScamCategory, ScreenshotArea, ScreenshotResult, Verdict } from "./types.ts";
import type { AlertAction } from "./family.ts";
import { CATEGORY_PHRASE, alertHeadline } from "./family.ts";
import {
  CATEGORY_LABEL,
  COMMUNITY_LABEL,
  DEFAULT_NEXT_STEP,
  LANGUAGE_LABEL,
  NEXT_STEP_BY_CATEGORY,
  PLACEHOLDER_ARIA,
  SCREENSHOT_AREA_LABEL,
  SIGNAL_LABEL,
  SITE_LABEL,
  VERDICT_STAMP,
  confidenceLabel,
  formatLatency,
  nextStepFor,
  placeholderLabel,
  screenshotStamp,
  signalLabel,
  splitMasked,
  stampFor,
} from "./labels.ts";
import type { MaskedPart, ReportSite, Tone } from "./labels.ts";

export type UiLang = "en" | "ur";
export const UI_LANGS: readonly UiLang[] = ["en", "ur"];
export const DEFAULT_UI_LANG: UiLang = "en";
/** For <html lang dir> and the language switch. The switch shows each language in its own script. */
export const UI_LANG_META: Record<UiLang, { lang: string; dir: "ltr" | "rtl"; nativeName: string }> = {
  en: { lang: "en", dir: "ltr", nativeName: "English" },
  ur: { lang: "ur", dir: "rtl", nativeName: "اردو" },
};

export function isUiLang(x: unknown): x is UiLang {
  return x === "en" || x === "ur";
}

type CommunityCategory = Exclude<ScamCategory, "none">;

/**
 * Every fixed text, as data (so the review script and other surfaces can read it).
 * Groups ending in a function's name (STAMP_SMALL, CONFIDENCE, LATENCY, SIGNAL_TEMPLATE, PLACEHOLDER_KIND,
 * ALERT_VERB, ALERT_TEMPLATE) hold the words those functions put together; `{x}` marks a slot.
 */
export interface CoreStrings {
  CATEGORY_LABEL: Record<ScamCategory, string>;
  VERDICT_STAMP: Record<Verdict, string>;
  STAMP_SMALL: Record<"scam_very_likely" | "scam_likely" | "suspicious" | "safe", string>;
  CONFIDENCE: Record<"very_sure" | "fairly_sure" | "not_sure", string>;
  DEFAULT_NEXT_STEP: Record<"scam" | "suspicious", string>;
  NEXT_STEP_BY_CATEGORY: Record<NextStepCategory, string>;
  SIGNAL_LABEL: Record<string, string>;
  SIGNAL_TEMPLATE: Record<"keyword" | "fallback", string>;
  LANGUAGE_LABEL: Record<Language, string>;
  SITE_LABEL: Record<ReportSite, string>;
  COMMUNITY_LABEL: Record<CommunityCategory, { title: string; subtitle: string }>;
  SCREENSHOT_AREA_LABEL: Record<ScreenshotArea, string>;
  SCREENSHOT_STAMP: Record<"big" | "looks_edited" | "cant_confirm" | "no_edits", string>;
  LATENCY: Record<"under" | "seconds" | "in", string>;
  PLACEHOLDER_KIND: Record<"PERSON" | "PHONE" | "ACCOUNT" | "CNIC" | "CARD" | "EMAIL" | "IBAN" | "HIDDEN" | "LINK", string>;
  PLACEHOLDER_ARIA: Record<string, string>;
  CATEGORY_PHRASE: Record<ScamCategory, string>;
  ALERT_VERB: Record<"blocked" | "flagged" | "blocked_f" | "flagged_f", string>;
  ALERT_TEMPLATE: Record<"headline", string>;
}

/** The categories that have their own next step (keeps the Urdu table complete at compile time). */
type NextStepCategory =
  | "family_emergency" | "fake_prize" | "account_blocked" | "courier_fee" | "fake_job" | "fake_payment" | "investment" | "phishing_link";

/** English: the existing records, plus the words inside the English functions written out for reviewers. */
const EN: CoreStrings = {
  CATEGORY_LABEL,
  VERDICT_STAMP,
  STAMP_SMALL: { scam_very_likely: "Very likely", scam_likely: "Likely", suspicious: "Some warning signs", safe: "No warning signs" },
  CONFIDENCE: { very_sure: "Very sure", fairly_sure: "Fairly sure", not_sure: "Not sure" },
  DEFAULT_NEXT_STEP: { scam: DEFAULT_NEXT_STEP.scam as string, suspicious: DEFAULT_NEXT_STEP.suspicious as string },
  NEXT_STEP_BY_CATEGORY: NEXT_STEP_BY_CATEGORY as CoreStrings["NEXT_STEP_BY_CATEGORY"],
  SIGNAL_LABEL,
  SIGNAL_TEMPLATE: { keyword: "Contains “{word}”, a word seen in recent scams.", fallback: "Has a warning sign." },
  LANGUAGE_LABEL,
  SITE_LABEL,
  COMMUNITY_LABEL,
  SCREENSHOT_AREA_LABEL,
  SCREENSHOT_STAMP: { big: "Check first", looks_edited: "Looks edited", cant_confirm: "Can’t confirm", no_edits: "No edits found" },
  LATENCY: { under: "under 0.1 s", seconds: "{s} s", in: "in {t}" },
  PLACEHOLDER_KIND: {
    PERSON: "Person", PHONE: "Phone", ACCOUNT: "Account", CNIC: "CNIC", CARD: "Card", EMAIL: "Email", IBAN: "IBAN", HIDDEN: "Hidden word", LINK: "Link",
  },
  PLACEHOLDER_ARIA: { ...PLACEHOLDER_ARIA, fallback: "hidden detail" },
  CATEGORY_PHRASE,
  ALERT_VERB: { blocked: "blocked", flagged: "flagged", blocked_f: "blocked", flagged_f: "flagged" },
  ALERT_TEMPLATE: { headline: "{label} {action} {phrase} {time}" },
};

const UR: CoreStrings = {
  CATEGORY_LABEL: {
    fake_prize: "جعلی انعام کا پیغام",
    account_blocked: "اکاؤنٹ بند ہونے کا جعلی پیغام",
    family_emergency: "گھر کی ایمرجنسی کے نام پر پیسوں کا تقاضا",
    courier_fee: "جعلی کوریئر یا کسٹم فیس",
    fake_job: "نوکری کی جعلی پیشکش",
    fake_payment: "ادائیگی کا جعلی ثبوت",
    investment: "ناقابلِ یقین منافع والی سرمایہ کاری",
    phishing_link: "جعلی ویب سائٹ کا لنک",
    other: "خطرے کی نشانیاں ملی ہیں",
    none: "عام پیغام",
  },
  VERDICT_STAMP: { scam: "فراڈ", suspicious: "پہلے تصدیق کریں", safe: "محفوظ لگتا ہے" },
  STAMP_SMALL: {
    scam_very_likely: "قوی امکان",
    scam_likely: "امکان ہے",
    suspicious: "کچھ خطرے کی نشانیاں",
    safe: "خطرے کی کوئی نشانی نہیں",
  },
  CONFIDENCE: { very_sure: "پورا یقین", fairly_sure: "کافی حد تک یقین", not_sure: "یقین نہیں" },
  DEFAULT_NEXT_STEP: {
    scam: "اسے ڈیلیٹ کر دیں اور جواب نہ دیں۔ اگر فکر ہو تو اُس کمپنی یا شخص سے خود اُس نمبر پر رابطہ کریں جس پر آپ کو پہلے سے بھروسا ہے۔",
    suspicious: "ابھی نہ پیسے بھیجیں، نہ کوئی کوڈ بتائیں۔ پہلے اُس شخص یا کمپنی سے خود اُس نمبر پر بات کریں جس پر آپ کو پہلے سے بھروسا ہے۔",
  },
  NEXT_STEP_BY_CATEGORY: {
    family_emergency: "انہیں اُس نمبر پر فون کریں جو آپ کے پاس پہلے سے ہے۔ کوئی ایسی بات پوچھیں جو صرف وہی جانتے ہوں۔",
    fake_prize: "اسے ڈیلیٹ کر دیں۔ اصلی انعام یا رقم کے لیے کبھی میسج پر فیس، کوڈ یا آپ کا CNIC نہیں مانگا جاتا۔",
    account_blocked: "اسے ڈیلیٹ کر دیں۔ اگر فکر ہو تو اپنی موبائل والٹ یا بینک ایپ خود کھولیں، یا اپنے کارڈ پر لکھی ہیلپ لائن پر فون کریں۔",
    courier_fee: "اسے ڈیلیٹ کر دیں۔ پارسل کا پتا خود کوریئر کی اپنی ایپ یا ویب سائٹ پر کریں۔",
    fake_job: "کوئی فیس نہ دیں۔ اصلی نوکری دینے والے کام شروع کروانے کے پیسے نہیں لیتے۔",
    fake_payment: "اپنی موبائل والٹ یا بینک ایپ کھول کر اپنا بیلنس دیکھیں۔ اسکرین شاٹ کبھی بھی ادائیگی کا ثبوت نہیں ہوتا۔",
    investment: "پیسے نہ بھیجیں۔ پکے منافع کا وعدہ فراڈ کی پرانی نشانی ہے۔",
    phishing_link: "لنک نہ کھولیں۔ اگر وہ ویب سائٹ چاہیے تو اس کا پتا خود ٹائپ کریں۔",
  },
  SIGNAL_LABEL: {
    credential_ask: "کوڈ، PIN یا پاس ورڈ مانگتا ہے۔",
    whatsapp_code: "واٹس ایپ یا SMS پر آیا کوڈ مانگتا ہے۔",
    cnic_ask: "آپ کا CNIC یا شناختی کارڈ نمبر مانگتا ہے۔",
    details_ask: "آپ کے بینک، کارڈ یا اکاؤنٹ کی تفصیلات مانگتا ہے۔",
    prize: "کہتا ہے کہ آپ نے انعام جیتا ہے یا آپ کے لیے رقم منظور ہوئی ہے۔",
    threat_block: "آپ کا اکاؤنٹ بند کرنے کی دھمکی دیتا ہے۔",
    urgency: "فوراً کچھ کرنے کی جلدی ڈالتا ہے۔",
    money_request: "آپ سے پیسے بھیجنے کو کہتا ہے۔",
    money_to_number: "کسی نمبر یا اکاؤنٹ پر پیسے بھیجنے کو کہتا ہے۔",
    money_need: "کہتا ہے کہ اسے فوراً پیسوں کی ضرورت ہے۔",
    new_number: "کہتا ہے کہ یہ نیا نمبر ہے یا کسی دوست کا فون ہے۔",
    dont_call: "کہتا ہے کہ فون نہ کریں۔",
    fee_to_release: "پارسل چھڑوانے کے لیے فیس مانگتا ہے۔",
    job_easy_money: "آسان کام کے بدلے آسانی سے پیسے کمانے کی پیشکش کرتا ہے۔",
    upfront_fee: "کچھ ملنے سے پہلے ہی فیس مانگتا ہے۔",
    fake_payment: "ادائیگی کے ثبوت کے طور پر اسکرین شاٹ دکھاتا ہے۔",
    payment_claim: "کہتا ہے کہ اس نے آپ کو پیسے بھیج دیے ہیں۔",
    loan_offer: "کہتا ہے کہ قرض منظور ہو گیا ہے، اور اکثر اس کے بعد فیس مانگتا ہے۔",
    stranger_friendly: "کوئی اجنبی ضرورت سے زیادہ میٹھی باتیں کر رہا ہے۔",
    account_alert: "آپ کے اکاؤنٹ پر کسی غیر معمولی سرگرمی کی خبر دیتا ہے۔",
    reassurance: "بتاتا ہے کہ رقم پہلے ہی منتقل ہو چکی ہے، اور آپ سے کچھ نہیں مانگتا۔",
    too_good: "اتنا اچھا ہے کہ سچ نہیں لگتا۔",
    investment: "پکے یا بہت زیادہ منافع کا وعدہ کرتا ہے۔",
    scarcity: "کہتا ہے کہ بس چند جگہیں باقی ہیں۔",
    impersonate_official: "کسی سرکاری ادارے، بینک یا ہیلپ لائن کا نام استعمال کرتا ہے۔",
    verify_update: "آپ سے اپنی تفصیلات کی تصدیق یا اپڈیٹ کرنے کو کہتا ہے۔",
    unknown_contact: "کسی ایسے شخص کی طرف سے ہے جسے آپ نہیں جانتے۔",
    contact_number: "آپ سے کسی نمبر پر رابطہ کرنے کو کہتا ہے۔",
    has_link: "اس میں ایک لنک ہے۔",
    short_link: "چھوٹا لنک ہے جو یہ چھپاتا ہے کہ وہ کہاں لے جاتا ہے۔",
    suspicious_domain: "لنک کا پتا ایسے آخری حصے پر ختم ہوتا ہے جو اکثر فراڈ ویب سائٹس استعمال کرتی ہیں۔",
    lookalike_domain: "لنک کسی اصلی نام کی نقل ہے، ساتھ میں فالتو الفاظ یا نمبر لگے ہیں۔",
    safety_notice: "یہ ایک اصلی “اپنا کوڈ کسی کو نہ بتائیں” والی ہدایت جیسا لگتا ہے۔",
  },
  SIGNAL_TEMPLATE: {
    keyword: "اس میں “{word}” لکھا ہے، یہ لفظ حال ہی کے فراڈ پیغامات میں دیکھا گیا ہے۔",
    fallback: "اس میں خطرے کی ایک نشانی ہے۔",
  },
  LANGUAGE_LABEL: { en: "انگریزی", roman_urdu: "رومن اردو", urdu: "اردو", other: "کوئی اور زبان" },
  SITE_LABEL: { whatsapp: "WhatsApp", sms: "SMS", gmail: "ای میل", web: "ویب سائٹس", other: "دیگر" },
  COMMUNITY_LABEL: {
    fake_prize: { title: "جعلی انعامی قرعہ اندازی", subtitle: "CNIC اور کوڈ مانگتے ہیں" },
    account_blocked: { title: "اکاؤنٹ بند", subtitle: "جعلی لنک، PIN مانگتے ہیں" },
    family_emergency: { title: "گھر کی ایمرجنسی", subtitle: "نیا نمبر، فوراً پیسے چاہییں" },
    courier_fee: { title: "کوریئر فیس", subtitle: "پارسل چھڑوانے کے پیسے" },
    fake_job: { title: "جعلی نوکری", subtitle: "جوائننگ فیس مانگتے ہیں" },
    fake_payment: { title: "ادائیگی کا جعلی ثبوت", subtitle: "پیسوں کی جگہ اسکرین شاٹ" },
    investment: { title: "ناقابلِ یقین سرمایہ کاری", subtitle: "پکے منافع کا وعدہ" },
    phishing_link: { title: "جعلی لاگ اِن لنک", subtitle: "پاس ورڈ اور کارڈ کی تفصیلات چراتا ہے" },
    other: { title: "دوسرے فراڈ", subtitle: "کسی جانے پہچانے طریقے جیسا نہیں" },
  },
  SCREENSHOT_AREA_LABEL: {
    amount: "رقم", time: "وقت", date: "تاریخ", name: "نام", reference: "ریفرنس نمبر",
    status_bar: "فون کی گھڑی", logo: "لوگو", layout: "بناوٹ", other: "دیگر",
  },
  SCREENSHOT_STAMP: { big: "پہلے تصدیق کریں", looks_edited: "ایڈٹ کیا ہوا لگتا ہے", cant_confirm: "تصدیق نہیں ہو سکی", no_edits: "کوئی ایڈٹ نہیں ملا" },
  LATENCY: { under: "0.1 سیکنڈ سے کم", seconds: "{s} سیکنڈ", in: "{t} میں" },
  PLACEHOLDER_KIND: {
    PERSON: "شخص", PHONE: "فون", ACCOUNT: "اکاؤنٹ", CNIC: "CNIC", CARD: "کارڈ", EMAIL: "ای میل", IBAN: "IBAN", HIDDEN: "چھپا لفظ", LINK: "لنک",
  },
  PLACEHOLDER_ARIA: {
    PERSON: "چھپایا گیا نام", HIDDEN: "چھپایا گیا لفظ", PHONE: "چھپایا گیا فون نمبر", ACCOUNT: "چھپایا گیا اکاؤنٹ نمبر",
    CNIC: "چھپایا گیا CNIC نمبر", CARD: "چھپایا گیا کارڈ نمبر", EMAIL: "چھپایا گیا ای میل ایڈریس", IBAN: "چھپایا گیا بینک اکاؤنٹ (IBAN)",
    LINK: "لنک، صرف ویب سائٹ کا نام", fallback: "چھپائی گئی تفصیل",
  },
  CATEGORY_PHRASE: {
    fake_prize: "ایک جعلی انعام کا پیغام",
    account_blocked: "اکاؤنٹ بند ہونے کا ایک جعلی پیغام",
    family_emergency: "گھر کی ایمرجنسی کا ایک جعلی پیغام",
    courier_fee: "کوریئر فیس کا ایک جعلی پیغام",
    fake_job: "نوکری کی ایک جعلی پیشکش",
    fake_payment: "ادائیگی کا ایک جعلی اسکرین شاٹ",
    investment: "سرمایہ کاری کی ایک جعلی پیشکش",
    phishing_link: "ایک خطرناک لنک",
    other: "ایک فراڈ پیغام",
    none: "ایک فراڈ پیغام",
  },
  // Passive voice, so any device label works ("Ammi’s laptop" or "امی کا لیپ ٹاپ") without changing its case.
  // The verb agrees with the phrase's gender: پیغام / لنک / اسکرین شاٹ are masculine, پیشکش is feminine.
  ALERT_VERB: { blocked: "روک دیا گیا", flagged: "پکڑا گیا", blocked_f: "روک دی گئی", flagged_f: "پکڑی گئی" },
  ALERT_TEMPLATE: { headline: "{label}: {time} {phrase} {action}" },
};

/** All fixed texts by UI language. English values are the existing records (same objects). */
export const CORE_STRINGS: Record<UiLang, CoreStrings> = { en: EN, ur: UR };

/** Categories whose Urdu CATEGORY_PHRASE is grammatically feminine (verb agreement in the alert headline). */
const UR_FEMININE_PHRASE: ReadonlySet<ScamCategory> = new Set<ScamCategory>(["fake_job", "investment"]);

/** Translator notes shown in docs/URDU_REVIEW.md, keyed "GROUP.key". */
export const UR_NOTES: Record<string, string> = {
  "VERDICT_STAMP.scam": "Stamp word. فراڈ is what most people say; دھوکا is the alternative.",
  "VERDICT_STAMP.suspicious": "Amber stamp. Alternatives: پہلے جانچ لیں / پہلے پرکھ لیں. Must stay short.",
  "VERDICT_STAMP.safe": "Green stamp, short.",
  "CATEGORY_LABEL.investment": "English is “Too-good-to-be-true investment”.",
  "CATEGORY_LABEL.other": "Shown when warning signs fit no known kind of scam.",
  "STAMP_SMALL.scam_very_likely": "Small line under the stamp, confidence 0.85 and above.",
  "STAMP_SMALL.scam_likely": "Small line under the stamp, confidence below 0.85.",
  "NEXT_STEP_BY_CATEGORY.account_blocked": "“wallet” written as موبائل والٹ (JazzCash/Easypaisa type apps). Is والیٹ more usual?",
  "SIGNAL_LABEL.stranger_friendly": "English: “A stranger being unusually friendly.” Tone check please.",
  "SIGNAL_LABEL.suspicious_domain": "About endings like .top or .xyz. Hard to say simply.",
  "SIGNAL_LABEL.safety_notice": "A genuine bank notice that says never share your code.",
  "SIGNAL_LABEL.whatsapp_code": "English: “Asks for a code that came by WhatsApp or SMS.” The WhatsApp-theft / “OTP bata dein” scam. Is آیا ہوا کوڈ more natural?",
  "SIGNAL_TEMPLATE.keyword": "{word} is a keyword from Remote Config, shown as-is (often Roman Urdu or English).",
  "COMMUNITY_LABEL.phishing_link.title": "لاگ اِن is a loanword; سائن اِن is the alternative.",
  "LATENCY.in": "Used in sentences like “Checked on this laptop in 2.1 s”. Western digits on purpose.",
  "PLACEHOLDER_KIND.PERSON": "Chip label for a hidden name: “شخص 1”. Alternative: فرد.",
  "ALERT_TEMPLATE.headline": "Passive on purpose: the device label is typed by the user and may be English, so “X نے …” would often break grammar. Example: “Ammi’s laptop: 10:42 بجے ایک جعلی انعام کا پیغام روک دیا گیا”. {time} is passed in by the app (e.g. “10:42 بجے”).",
  "ALERT_VERB.flagged": "Used on the web app (flagged, not blocked).",
};

// ---------------------------------------------------------------------------------------------
// labelsFor

export interface UiLabels {
  lang: UiLang;
  dir: "ltr" | "rtl";
  categoryLabel(c: ScamCategory): string;
  verdictStamp(v: Verdict): string;
  stampFor(verdict: Verdict, confidence: number): { tone: Tone; big: string; small: string };
  confidenceLabel(c: number): string;
  defaultNextStep(v: Verdict): string | undefined;
  nextStepFor(r: { verdict: Verdict; category: ScamCategory }): string | undefined;
  signalLabel(id: string): string;
  languageLabel(l: Language): string;
  siteLabel(s: ReportSite): string;
  communityLabel(c: CommunityCategory): { title: string; subtitle: string };
  screenshotAreaLabel(a: ScreenshotArea): string;
  screenshotStamp(r: Pick<ScreenshotResult, "editSignal">): { tone: "amber"; big: string; small: string };
  /** Bare duration: "2.1 s" / "2.1 سیکنڈ". "" for invalid input. */
  formatLatency(ms: number): string;
  /** Duration as a phrase: "in 2.1 s" / "2.1 سیکنڈ میں" (Urdu puts the postposition after). "" for invalid input. */
  formatLatencyIn(ms: number): string;
  /** Display label for a mask token: "[PERSON_1]" → "Person 1" / "شخص 1". The token itself never changes. */
  placeholderLabel(token: string): string;
  /** Screen-reader text for a mask chip kind (PERSON, PHONE, …, LINK). */
  placeholderAria(kind: string): string;
  splitMasked(masked: string): MaskedPart[];
  categoryPhrase(c: ScamCategory): string;
  /** `time` must already be a phrase in this language ("at 10:42" / "10:42 بجے"), or "". */
  alertHeadline(label: string, category: ScamCategory, action: AlertAction, time: string): string;
}

const STAMP_SMALL_KEY: Record<string, keyof CoreStrings["STAMP_SMALL"]> = invert(EN.STAMP_SMALL);
const CONFIDENCE_KEY: Record<string, keyof CoreStrings["CONFIDENCE"]> = invert(EN.CONFIDENCE);
const SCREENSHOT_KEY: Record<string, keyof CoreStrings["SCREENSHOT_STAMP"]> = invert(EN.SCREENSHOT_STAMP);

function invert<K extends string>(o: Record<K, string>): Record<string, K> {
  const out: Record<string, K> = {};
  for (const k of Object.keys(o) as K[]) if (!(o[k] in out)) out[o[k]] = k;
  return out;
}

function fill(template: string, slots: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => slots[k] ?? "");
}

const EN_LABELS: UiLabels = {
  lang: "en",
  dir: "ltr",
  categoryLabel: (c) => CATEGORY_LABEL[c],
  verdictStamp: (v) => VERDICT_STAMP[v],
  stampFor,
  confidenceLabel,
  defaultNextStep: (v) => DEFAULT_NEXT_STEP[v],
  nextStepFor,
  signalLabel,
  languageLabel: (l) => LANGUAGE_LABEL[l],
  siteLabel: (s) => SITE_LABEL[s],
  communityLabel: (c) => COMMUNITY_LABEL[c],
  screenshotAreaLabel: (a) => SCREENSHOT_AREA_LABEL[a],
  screenshotStamp,
  formatLatency,
  formatLatencyIn: (ms) => {
    const t = formatLatency(ms);
    return t ? fill(EN.LATENCY.in, { t }) : "";
  },
  placeholderLabel,
  placeholderAria: (kind) => PLACEHOLDER_ARIA[kind] ?? EN.PLACEHOLDER_ARIA.fallback,
  splitMasked,
  categoryPhrase: (c) => CATEGORY_PHRASE[c],
  alertHeadline,
};

function urFormatLatency(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "";
  if (ms < 100) return UR.LATENCY.under;
  const s = ms / 1000;
  return fill(UR.LATENCY.seconds, { s: s < 100 ? s.toFixed(1) : String(Math.round(s)) });
}

function urPlaceholderLabel(token: string): string {
  const m = token.match(/^\[([A-Z]+)_(\d+)\]$/);
  if (m && m[1] !== "LINK" && m[1] in UR.PLACEHOLDER_KIND) return `${UR.PLACEHOLDER_KIND[m[1] as keyof CoreStrings["PLACEHOLDER_KIND"]]} ${m[2]}`;
  const l = token.match(/^\[link: ([^\]/]+)(?:\/…)?\]$/);
  if (l) return `${UR.PLACEHOLDER_KIND.LINK}: ${l[1]}`;
  return token;
}

const urAria = (kind: string): string => UR.PLACEHOLDER_ARIA[kind] ?? UR.PLACEHOLDER_ARIA.fallback;

const UR_LABELS: UiLabels = {
  lang: "ur",
  dir: "rtl",
  categoryLabel: (c) => UR.CATEGORY_LABEL[c],
  verdictStamp: (v) => UR.VERDICT_STAMP[v],
  // Thresholds stay single-sourced in labels.ts: compute the English stamp, then swap the words.
  stampFor: (verdict, confidence) => {
    const en = stampFor(verdict, confidence);
    return { tone: en.tone, big: UR.VERDICT_STAMP[verdict], small: UR.STAMP_SMALL[STAMP_SMALL_KEY[en.small]] };
  },
  confidenceLabel: (c) => UR.CONFIDENCE[CONFIDENCE_KEY[confidenceLabel(c)]],
  defaultNextStep: (v) => (v === "safe" ? undefined : UR.DEFAULT_NEXT_STEP[v]),
  nextStepFor: (r) => {
    if (r.verdict === "safe") return undefined;
    const byCat = (UR.NEXT_STEP_BY_CATEGORY as Partial<Record<ScamCategory, string>>)[r.category];
    return byCat ?? UR.DEFAULT_NEXT_STEP[r.verdict];
  },
  signalLabel: (id) => {
    if (id.startsWith("keyword:")) return fill(UR.SIGNAL_TEMPLATE.keyword, { word: id.slice(8) });
    return Object.prototype.hasOwnProperty.call(UR.SIGNAL_LABEL, id) ? UR.SIGNAL_LABEL[id] : UR.SIGNAL_TEMPLATE.fallback;
  },
  languageLabel: (l) => UR.LANGUAGE_LABEL[l],
  siteLabel: (s) => UR.SITE_LABEL[s],
  communityLabel: (c) => UR.COMMUNITY_LABEL[c],
  screenshotAreaLabel: (a) => UR.SCREENSHOT_AREA_LABEL[a],
  screenshotStamp: (r) => {
    const en = screenshotStamp(r);
    return { tone: "amber", big: UR.SCREENSHOT_STAMP.big, small: UR.SCREENSHOT_STAMP[SCREENSHOT_KEY[en.small]] };
  },
  formatLatency: urFormatLatency,
  formatLatencyIn: (ms) => {
    const t = urFormatLatency(ms);
    return t ? fill(UR.LATENCY.in, { t }) : "";
  },
  placeholderLabel: urPlaceholderLabel,
  placeholderAria: urAria,
  splitMasked: (masked) =>
    splitMasked(masked).map((p) =>
      p.placeholder ? { ...p, placeholder: { ...p.placeholder, label: urPlaceholderLabel(p.text), aria: urAria(p.placeholder.kind) } } : p,
    ),
  categoryPhrase: (c) => UR.CATEGORY_PHRASE[c],
  alertHeadline: (label, category, action, time) => {
    const verb = UR.ALERT_VERB[UR_FEMININE_PHRASE.has(category) ? (`${action}_f` as const) : action];
    return fill(UR.ALERT_TEMPLATE.headline, { label: label.trim(), time, phrase: UR.CATEGORY_PHRASE[category], action: verb })
      .replace(/\s+/g, " ")
      .trim();
  },
};

/** Fixed UI texts for a language. Unknown values fall back to English. */
export function labelsFor(lang: UiLang): UiLabels {
  return lang === "ur" ? UR_LABELS : EN_LABELS;
}
