package com.scamshield.core

// Port of packages/core/src/i18n.ts (Phase 9.1): the fixed texts in the UI language, English or Urdu.
//
// English stays the default and is NOT copied: `labelsFor(UiLang.EN)` uses the existing Labels.kt / Family.kt /
// Community.kt / Screenshot.kt functions unchanged. Urdu mirrors every fixed text, byte for byte the same as the
// TypeScript table (I18nParityTest replays tools/i18n-golden.ts). Edit Urdu in packages/core/src/i18n.ts, then
// regenerate the golden and copy the changed lines into UR_STRINGS below.
// Model prompts and model outputs are never translated. Mask tokens like [PERSON_1] never change; only their
// display labels ("Person 1" / "شخص 1") do.

enum class UiLang(val wire: String, val rtl: Boolean, val nativeName: String) {
    EN("en", false, "English"), UR("ur", true, "اردو");
    val dir: String get() = if (rtl) "rtl" else "ltr"
    companion object {
        val DEFAULT = EN
        fun of(s: String?): UiLang? = entries.firstOrNull { it.wire == s }
    }
}

/** English names of the screenshot areas (labels.ts SCREENSHOT_AREA_LABEL). */
val SCREENSHOT_AREA_LABEL: Map<ScreenshotArea, String> = mapOf(
    ScreenshotArea.AMOUNT to "Amount", ScreenshotArea.TIME to "Time", ScreenshotArea.DATE to "Date", ScreenshotArea.NAME to "Name",
    ScreenshotArea.REFERENCE to "Reference", ScreenshotArea.STATUS_BAR to "Phone clock", ScreenshotArea.LOGO to "Logo",
    ScreenshotArea.LAYOUT to "Layout", ScreenshotArea.OTHER to "Other",
)

/**
 * Every fixed text as data: group -> key -> text, keyed exactly like CORE_STRINGS in i18n.ts (COMMUNITY_LABEL keys
 * are "<category>.title" / "<category>.subtitle"). Groups named after a function (STAMP_SMALL, CONFIDENCE, LATENCY,
 * SIGNAL_TEMPLATE, PLACEHOLDER_KIND, ALERT_VERB, ALERT_TEMPLATE) hold the words those functions put together;
 * `{x}` marks a slot.
 */
typealias CoreStringTable = Map<String, Map<String, String>>

private fun <K> wire(m: Map<K, String>, w: (K) -> String): Map<String, String> = m.entries.associate { w(it.key) to it.value }

private val EN_STRINGS: CoreStringTable = linkedMapOf(
    "CATEGORY_LABEL" to wire(CATEGORY_LABEL) { it.wire },
    "VERDICT_STAMP" to wire(VERDICT_STAMP) { it.wire },
    "STAMP_SMALL" to linkedMapOf("scam_very_likely" to "Very likely", "scam_likely" to "Likely", "suspicious" to "Some warning signs", "safe" to "No warning signs"),
    "CONFIDENCE" to linkedMapOf("very_sure" to "Very sure", "fairly_sure" to "Fairly sure", "not_sure" to "Not sure"),
    "DEFAULT_NEXT_STEP" to wire(DEFAULT_NEXT_STEP) { it.wire },
    "NEXT_STEP_BY_CATEGORY" to wire(NEXT_STEP_BY_CATEGORY) { it.wire },
    "SIGNAL_LABEL" to SIGNAL_LABEL,
    "SIGNAL_TEMPLATE" to linkedMapOf("keyword" to "Contains “{word}”, a word seen in recent scams.", "fallback" to "Has a warning sign."),
    "LANGUAGE_LABEL" to wire(LANGUAGE_LABEL) { it.wire },
    "SITE_LABEL" to wire(SITE_LABEL) { it.wire },
    "COMMUNITY_LABEL" to COMMUNITY_LABEL.entries.flatMap { (c, l) -> listOf("${c.wire}.title" to l.title, "${c.wire}.subtitle" to l.subtitle) }.toMap(),
    "SCREENSHOT_AREA_LABEL" to wire(SCREENSHOT_AREA_LABEL) { it.wire },
    "SCREENSHOT_STAMP" to linkedMapOf("big" to "Check first", "looks_edited" to "Looks edited", "cant_confirm" to "Can’t confirm", "no_edits" to "No edits found"),
    "LATENCY" to linkedMapOf("under" to "under 0.1 s", "seconds" to "{s} s", "in" to "in {t}"),
    "PLACEHOLDER_KIND" to linkedMapOf(
        "PERSON" to "Person", "PHONE" to "Phone", "ACCOUNT" to "Account", "CNIC" to "CNIC", "CARD" to "Card", "EMAIL" to "Email", "IBAN" to "IBAN",
        "HIDDEN" to "Hidden word", "LINK" to "Link",
    ),
    "PLACEHOLDER_ARIA" to PLACEHOLDER_ARIA + ("fallback" to "hidden detail"),
    "CATEGORY_PHRASE" to wire(CATEGORY_PHRASE) { it.wire },
    "ALERT_VERB" to linkedMapOf("blocked" to "blocked", "flagged" to "flagged", "blocked_f" to "blocked", "flagged_f" to "flagged"),
    "ALERT_TEMPLATE" to linkedMapOf("headline" to "{label} {action} {phrase} {time}"),
)

/** Urdu, copied from CORE_STRINGS.ur in packages/core/src/i18n.ts (I18nParityTest fails on any difference). */
private val UR_STRINGS: CoreStringTable = linkedMapOf(
    "CATEGORY_LABEL" to linkedMapOf(
        "fake_prize" to "جعلی انعام کا پیغام",
        "account_blocked" to "اکاؤنٹ بند ہونے کا جعلی پیغام",
        "family_emergency" to "گھر کی ایمرجنسی کے نام پر پیسوں کا تقاضا",
        "courier_fee" to "جعلی کوریئر یا کسٹم فیس",
        "fake_job" to "نوکری کی جعلی پیشکش",
        "fake_payment" to "ادائیگی کا جعلی ثبوت",
        "investment" to "ناقابلِ یقین منافع والی سرمایہ کاری",
        "phishing_link" to "جعلی ویب سائٹ کا لنک",
        "other" to "خطرے کی نشانیاں ملی ہیں",
        "none" to "عام پیغام",
    ),
    "VERDICT_STAMP" to linkedMapOf(
        "scam" to "فراڈ",
        "suspicious" to "پہلے تصدیق کریں",
        "safe" to "محفوظ لگتا ہے",
    ),
    "STAMP_SMALL" to linkedMapOf(
        "scam_very_likely" to "قوی امکان",
        "scam_likely" to "امکان ہے",
        "suspicious" to "کچھ خطرے کی نشانیاں",
        "safe" to "خطرے کی کوئی نشانی نہیں",
    ),
    "CONFIDENCE" to linkedMapOf(
        "very_sure" to "پورا یقین",
        "fairly_sure" to "کافی حد تک یقین",
        "not_sure" to "یقین نہیں",
    ),
    "DEFAULT_NEXT_STEP" to linkedMapOf(
        "scam" to "اسے ڈیلیٹ کر دیں اور جواب نہ دیں۔ اگر فکر ہو تو اُس کمپنی یا شخص سے خود اُس نمبر پر رابطہ کریں جس پر آپ کو پہلے سے بھروسا ہے۔",
        "suspicious" to "ابھی نہ پیسے بھیجیں، نہ کوئی کوڈ بتائیں۔ پہلے اُس شخص یا کمپنی سے خود اُس نمبر پر بات کریں جس پر آپ کو پہلے سے بھروسا ہے۔",
    ),
    "NEXT_STEP_BY_CATEGORY" to linkedMapOf(
        "family_emergency" to "انہیں اُس نمبر پر فون کریں جو آپ کے پاس پہلے سے ہے۔ کوئی ایسی بات پوچھیں جو صرف وہی جانتے ہوں۔",
        "fake_prize" to "اسے ڈیلیٹ کر دیں۔ اصلی انعام یا رقم کے لیے کبھی میسج پر فیس، کوڈ یا آپ کا CNIC نہیں مانگا جاتا۔",
        "account_blocked" to "اسے ڈیلیٹ کر دیں۔ اگر فکر ہو تو اپنی موبائل والٹ یا بینک ایپ خود کھولیں، یا اپنے کارڈ پر لکھی ہیلپ لائن پر فون کریں۔",
        "courier_fee" to "اسے ڈیلیٹ کر دیں۔ پارسل کا پتا خود کوریئر کی اپنی ایپ یا ویب سائٹ پر کریں۔",
        "fake_job" to "کوئی فیس نہ دیں۔ اصلی نوکری دینے والے کام شروع کروانے کے پیسے نہیں لیتے۔",
        "fake_payment" to "اپنی موبائل والٹ یا بینک ایپ کھول کر اپنا بیلنس دیکھیں۔ اسکرین شاٹ کبھی بھی ادائیگی کا ثبوت نہیں ہوتا۔",
        "investment" to "پیسے نہ بھیجیں۔ پکے منافع کا وعدہ فراڈ کی پرانی نشانی ہے۔",
        "phishing_link" to "لنک نہ کھولیں۔ اگر وہ ویب سائٹ چاہیے تو اس کا پتا خود ٹائپ کریں۔",
    ),
    "SIGNAL_LABEL" to linkedMapOf(
        "credential_ask" to "کوڈ، PIN یا پاس ورڈ مانگتا ہے۔",
        "whatsapp_code" to "واٹس ایپ یا SMS پر آیا کوڈ مانگتا ہے۔",
        "cnic_ask" to "آپ کا CNIC یا شناختی کارڈ نمبر مانگتا ہے۔",
        "details_ask" to "آپ کے بینک، کارڈ یا اکاؤنٹ کی تفصیلات مانگتا ہے۔",
        "prize" to "کہتا ہے کہ آپ نے انعام جیتا ہے یا آپ کے لیے رقم منظور ہوئی ہے۔",
        "threat_block" to "آپ کا اکاؤنٹ بند کرنے کی دھمکی دیتا ہے۔",
        "urgency" to "فوراً کچھ کرنے کی جلدی ڈالتا ہے۔",
        "money_request" to "آپ سے پیسے بھیجنے کو کہتا ہے۔",
        "money_to_number" to "کسی نمبر یا اکاؤنٹ پر پیسے بھیجنے کو کہتا ہے۔",
        "money_need" to "کہتا ہے کہ اسے فوراً پیسوں کی ضرورت ہے۔",
        "new_number" to "کہتا ہے کہ یہ نیا نمبر ہے یا کسی دوست کا فون ہے۔",
        "dont_call" to "کہتا ہے کہ فون نہ کریں۔",
        "fee_to_release" to "پارسل چھڑوانے کے لیے فیس مانگتا ہے۔",
        "job_easy_money" to "آسان کام کے بدلے آسانی سے پیسے کمانے کی پیشکش کرتا ہے۔",
        "upfront_fee" to "کچھ ملنے سے پہلے ہی فیس مانگتا ہے۔",
        "fake_payment" to "ادائیگی کے ثبوت کے طور پر اسکرین شاٹ دکھاتا ہے۔",
        "payment_claim" to "کہتا ہے کہ اس نے آپ کو پیسے بھیج دیے ہیں۔",
        "loan_offer" to "کہتا ہے کہ قرض منظور ہو گیا ہے، اور اکثر اس کے بعد فیس مانگتا ہے۔",
        "stranger_friendly" to "کوئی اجنبی ضرورت سے زیادہ میٹھی باتیں کر رہا ہے۔",
        "account_alert" to "آپ کے اکاؤنٹ پر کسی غیر معمولی سرگرمی کی خبر دیتا ہے۔",
        "reassurance" to "بتاتا ہے کہ رقم پہلے ہی منتقل ہو چکی ہے، اور آپ سے کچھ نہیں مانگتا۔",
        "too_good" to "اتنا اچھا ہے کہ سچ نہیں لگتا۔",
        "investment" to "پکے یا بہت زیادہ منافع کا وعدہ کرتا ہے۔",
        "scarcity" to "کہتا ہے کہ بس چند جگہیں باقی ہیں۔",
        "impersonate_official" to "کسی سرکاری ادارے، بینک یا ہیلپ لائن کا نام استعمال کرتا ہے۔",
        "verify_update" to "آپ سے اپنی تفصیلات کی تصدیق یا اپڈیٹ کرنے کو کہتا ہے۔",
        "unknown_contact" to "کسی ایسے شخص کی طرف سے ہے جسے آپ نہیں جانتے۔",
        "contact_number" to "آپ سے کسی نمبر پر رابطہ کرنے کو کہتا ہے۔",
        "has_link" to "اس میں ایک لنک ہے۔",
        "short_link" to "چھوٹا لنک ہے جو یہ چھپاتا ہے کہ وہ کہاں لے جاتا ہے۔",
        "suspicious_domain" to "لنک کا پتا ایسے آخری حصے پر ختم ہوتا ہے جو اکثر فراڈ ویب سائٹس استعمال کرتی ہیں۔",
        "lookalike_domain" to "لنک کسی اصلی نام کی نقل ہے، ساتھ میں فالتو الفاظ یا نمبر لگے ہیں۔",
        "safety_notice" to "یہ ایک اصلی “اپنا کوڈ کسی کو نہ بتائیں” والی ہدایت جیسا لگتا ہے۔",
    ),
    "SIGNAL_TEMPLATE" to linkedMapOf(
        "keyword" to "اس میں “{word}” لکھا ہے، یہ لفظ حال ہی کے فراڈ پیغامات میں دیکھا گیا ہے۔",
        "fallback" to "اس میں خطرے کی ایک نشانی ہے۔",
    ),
    "LANGUAGE_LABEL" to linkedMapOf(
        "en" to "انگریزی",
        "roman_urdu" to "رومن اردو",
        "urdu" to "اردو",
        "other" to "کوئی اور زبان",
    ),
    "SITE_LABEL" to linkedMapOf(
        "whatsapp" to "WhatsApp",
        "sms" to "SMS",
        "gmail" to "ای میل",
        "web" to "ویب سائٹس",
        "other" to "دیگر",
    ),
    "COMMUNITY_LABEL" to linkedMapOf(
        "fake_prize.title" to "جعلی انعامی قرعہ اندازی",
        "fake_prize.subtitle" to "CNIC اور کوڈ مانگتے ہیں",
        "account_blocked.title" to "اکاؤنٹ بند",
        "account_blocked.subtitle" to "جعلی لنک، PIN مانگتے ہیں",
        "family_emergency.title" to "گھر کی ایمرجنسی",
        "family_emergency.subtitle" to "نیا نمبر، فوراً پیسے چاہییں",
        "courier_fee.title" to "کوریئر فیس",
        "courier_fee.subtitle" to "پارسل چھڑوانے کے پیسے",
        "fake_job.title" to "جعلی نوکری",
        "fake_job.subtitle" to "جوائننگ فیس مانگتے ہیں",
        "fake_payment.title" to "ادائیگی کا جعلی ثبوت",
        "fake_payment.subtitle" to "پیسوں کی جگہ اسکرین شاٹ",
        "investment.title" to "ناقابلِ یقین سرمایہ کاری",
        "investment.subtitle" to "پکے منافع کا وعدہ",
        "phishing_link.title" to "جعلی لاگ اِن لنک",
        "phishing_link.subtitle" to "پاس ورڈ اور کارڈ کی تفصیلات چراتا ہے",
        "other.title" to "دوسرے فراڈ",
        "other.subtitle" to "کسی جانے پہچانے طریقے جیسا نہیں",
    ),
    "SCREENSHOT_AREA_LABEL" to linkedMapOf(
        "amount" to "رقم",
        "time" to "وقت",
        "date" to "تاریخ",
        "name" to "نام",
        "reference" to "ریفرنس نمبر",
        "status_bar" to "فون کی گھڑی",
        "logo" to "لوگو",
        "layout" to "بناوٹ",
        "other" to "دیگر",
    ),
    "SCREENSHOT_STAMP" to linkedMapOf(
        "big" to "پہلے تصدیق کریں",
        "looks_edited" to "ایڈٹ کیا ہوا لگتا ہے",
        "cant_confirm" to "تصدیق نہیں ہو سکی",
        "no_edits" to "کوئی ایڈٹ نہیں ملا",
    ),
    "LATENCY" to linkedMapOf(
        "under" to "0.1 سیکنڈ سے کم",
        "seconds" to "{s} سیکنڈ",
        "in" to "{t} میں",
    ),
    "PLACEHOLDER_KIND" to linkedMapOf(
        "PERSON" to "شخص",
        "PHONE" to "فون",
        "ACCOUNT" to "اکاؤنٹ",
        "CNIC" to "CNIC",
        "CARD" to "کارڈ",
        "EMAIL" to "ای میل",
        "IBAN" to "IBAN",
        "HIDDEN" to "چھپا لفظ",
        "LINK" to "لنک",
    ),
    "PLACEHOLDER_ARIA" to linkedMapOf(
        "PERSON" to "چھپایا گیا نام",
        "HIDDEN" to "چھپایا گیا لفظ",
        "PHONE" to "چھپایا گیا فون نمبر",
        "ACCOUNT" to "چھپایا گیا اکاؤنٹ نمبر",
        "CNIC" to "چھپایا گیا CNIC نمبر",
        "CARD" to "چھپایا گیا کارڈ نمبر",
        "EMAIL" to "چھپایا گیا ای میل ایڈریس",
        "IBAN" to "چھپایا گیا بینک اکاؤنٹ (IBAN)",
        "LINK" to "لنک، صرف ویب سائٹ کا نام",
        "fallback" to "چھپائی گئی تفصیل",
    ),
    "CATEGORY_PHRASE" to linkedMapOf(
        "fake_prize" to "ایک جعلی انعام کا پیغام",
        "account_blocked" to "اکاؤنٹ بند ہونے کا ایک جعلی پیغام",
        "family_emergency" to "گھر کی ایمرجنسی کا ایک جعلی پیغام",
        "courier_fee" to "کوریئر فیس کا ایک جعلی پیغام",
        "fake_job" to "نوکری کی ایک جعلی پیشکش",
        "fake_payment" to "ادائیگی کا ایک جعلی اسکرین شاٹ",
        "investment" to "سرمایہ کاری کی ایک جعلی پیشکش",
        "phishing_link" to "ایک خطرناک لنک",
        "other" to "ایک فراڈ پیغام",
        "none" to "ایک فراڈ پیغام",
    ),
    "ALERT_VERB" to linkedMapOf(
        "blocked" to "روک دیا گیا",
        "flagged" to "پکڑا گیا",
        "blocked_f" to "روک دی گئی",
        "flagged_f" to "پکڑی گئی",
    ),
    "ALERT_TEMPLATE" to linkedMapOf(
        "headline" to "{label}: {time} {phrase} {action}",
    ),
)

/** All fixed texts by UI language. */
val CORE_STRINGS: Map<UiLang, CoreStringTable> = mapOf(UiLang.EN to EN_STRINGS, UiLang.UR to UR_STRINGS)

/** Translator notes (i18n.ts UR_NOTES), keyed "GROUP.key". */
val CORE_UR_NOTES: Map<String, String> = linkedMapOf(
    "VERDICT_STAMP.scam" to "Stamp word. فراڈ is what most people say; دھوکا is the alternative.",
    "VERDICT_STAMP.suspicious" to "Amber stamp. Alternatives: پہلے جانچ لیں / پہلے پرکھ لیں. Must stay short.",
    "VERDICT_STAMP.safe" to "Green stamp, short.",
    "CATEGORY_LABEL.investment" to "English is “Too-good-to-be-true investment”.",
    "CATEGORY_LABEL.other" to "Shown when warning signs fit no known kind of scam.",
    "STAMP_SMALL.scam_very_likely" to "Small line under the stamp, confidence 0.85 and above.",
    "STAMP_SMALL.scam_likely" to "Small line under the stamp, confidence below 0.85.",
    "NEXT_STEP_BY_CATEGORY.account_blocked" to "“wallet” written as موبائل والٹ (JazzCash/Easypaisa type apps). Is والیٹ more usual?",
    "SIGNAL_LABEL.stranger_friendly" to "English: “A stranger being unusually friendly.” Tone check please.",
    "SIGNAL_LABEL.suspicious_domain" to "About endings like .top or .xyz. Hard to say simply.",
    "SIGNAL_LABEL.safety_notice" to "A genuine bank notice that says never share your code.",
    "SIGNAL_LABEL.whatsapp_code" to "English: “Asks for a code that came by WhatsApp or SMS.” The WhatsApp-theft / “OTP bata dein” scam. Is آیا ہوا کوڈ more natural?",
    "SIGNAL_TEMPLATE.keyword" to "{word} is a keyword from Remote Config, shown as-is (often Roman Urdu or English).",
    "COMMUNITY_LABEL.phishing_link.title" to "لاگ اِن is a loanword; سائن اِن is the alternative.",
    "LATENCY.in" to "Used in sentences like “Checked on this laptop in 2.1 s”. Western digits on purpose.",
    "PLACEHOLDER_KIND.PERSON" to "Chip label for a hidden name: “شخص 1”. Alternative: فرد.",
    "ALERT_TEMPLATE.headline" to "Passive on purpose: the device label is typed by the user and may be English, so “X نے …” would often break grammar. Example: “Ammi’s laptop: 10:42 بجے ایک جعلی انعام کا پیغام روک دیا گیا”. {time} is passed in by the app (e.g. “10:42 بجے”).",
    "ALERT_VERB.flagged" to "Used on the web app (flagged, not blocked).",
)

/** Fixed UI texts for one language (i18n.ts UiLabels). */
interface UiLabels {
    val lang: UiLang
    fun categoryLabel(c: ScamCategory): String
    fun verdictStamp(v: Verdict): String
    fun stampFor(verdict: Verdict, confidence: Double): Stamp
    fun confidenceLabel(c: Double): String
    fun defaultNextStep(v: Verdict): String?
    fun nextStepFor(verdict: Verdict, category: ScamCategory): String?
    fun signalLabel(id: String): String
    fun languageLabel(l: Language): String
    fun siteLabel(s: ReportSite): String
    fun communityLabel(c: ScamCategory): CommunityLabel
    fun screenshotAreaLabel(a: ScreenshotArea): String
    fun screenshotStamp(e: EditSignal): Stamp
    /** Bare duration: "2.1 s" / "2.1 سیکنڈ". "" for invalid input. */
    fun formatLatency(ms: Double): String
    /** Duration as a phrase: "in 2.1 s" / "2.1 سیکنڈ میں" (Urdu puts the postposition after). "" for invalid input. */
    fun formatLatencyIn(ms: Double): String
    /** Display label for a mask token: "[PERSON_1]" -> "Person 1" / "شخص 1". The token itself never changes. */
    fun placeholderLabel(token: String): String
    /** Screen-reader text for a mask chip kind (PERSON, PHONE, …, LINK). */
    fun placeholderAria(kind: String): String
    fun splitMasked(masked: String): List<MaskedPart>
    fun categoryPhrase(c: ScamCategory): String
    /** `time` must already be a phrase in this language ("at 10:42" / "10:42 بجے"), or "". */
    fun alertHeadline(label: String, category: ScamCategory, action: AlertAction, time: String): String
}

private val SLOT = Regex("""\{(\w+)\}""")
private fun fill(template: String, slots: Map<String, String>): String = SLOT.replace(template) { slots[it.groupValues[1]] ?: "" }

private val EN_LATENCY_IN = EN_STRINGS.getValue("LATENCY").getValue("in")

private object EnLabels : UiLabels {
    override val lang = UiLang.EN
    override fun categoryLabel(c: ScamCategory) = CATEGORY_LABEL.getValue(c)
    override fun verdictStamp(v: Verdict) = VERDICT_STAMP.getValue(v)
    override fun stampFor(verdict: Verdict, confidence: Double) = com.scamshield.core.stampFor(verdict, confidence)
    override fun confidenceLabel(c: Double) = com.scamshield.core.confidenceLabel(c)
    override fun defaultNextStep(v: Verdict) = DEFAULT_NEXT_STEP[v]
    override fun nextStepFor(verdict: Verdict, category: ScamCategory) = com.scamshield.core.nextStepFor(verdict, category)
    override fun signalLabel(id: String) = com.scamshield.core.signalLabel(id)
    override fun languageLabel(l: Language) = LANGUAGE_LABEL.getValue(l)
    override fun siteLabel(s: ReportSite) = SITE_LABEL.getValue(s)
    override fun communityLabel(c: ScamCategory) = COMMUNITY_LABEL.getValue(c)
    override fun screenshotAreaLabel(a: ScreenshotArea) = SCREENSHOT_AREA_LABEL.getValue(a)
    override fun screenshotStamp(e: EditSignal) = com.scamshield.core.screenshotStamp(e)
    override fun formatLatency(ms: Double) = com.scamshield.core.formatLatency(ms)
    override fun formatLatencyIn(ms: Double): String = formatLatency(ms).let { if (it.isEmpty()) "" else fill(EN_LATENCY_IN, mapOf("t" to it)) }
    override fun placeholderLabel(token: String) = com.scamshield.core.placeholderLabel(token)
    override fun placeholderAria(kind: String) = PLACEHOLDER_ARIA[kind] ?: "hidden detail"
    override fun splitMasked(masked: String) = com.scamshield.core.splitMasked(masked)
    override fun categoryPhrase(c: ScamCategory) = CATEGORY_PHRASE.getValue(c)
    override fun alertHeadline(label: String, category: ScamCategory, action: AlertAction, time: String) =
        com.scamshield.core.alertHeadline(label, category, action, time)
}

private fun <K> invert(m: Map<K, String>): Map<String, K> {
    val out = LinkedHashMap<String, K>()
    for ((k, v) in m) if (v !in out) out[v] = k
    return out
}

private object UrLabels : UiLabels {
    private val T = UR_STRINGS
    private fun g(group: String) = T.getValue(group)
    private val stampSmallKey = invert(EN_STRINGS.getValue("STAMP_SMALL"))
    private val confidenceKey = invert(EN_STRINGS.getValue("CONFIDENCE"))
    private val screenshotKey = invert(EN_STRINGS.getValue("SCREENSHOT_STAMP"))
    /** fake_job / investment: the Urdu phrase is feminine (پیشکش), so the alert verb agrees (i18n.ts UR_FEMININE_PHRASE). */
    private val feminine = setOf(ScamCategory.FAKE_JOB, ScamCategory.INVESTMENT)
    private val phToken = jsRegex("""^\[([A-Z]+)_(\d+)\]$""")
    private val linkToken = jsRegex("""^\[link: ([^\]/]+)(?:\/…)?\]$""")
    private val spaces = jsRegex("""\s+""", "g")

    override val lang = UiLang.UR
    override fun categoryLabel(c: ScamCategory) = g("CATEGORY_LABEL").getValue(c.wire)
    override fun verdictStamp(v: Verdict) = g("VERDICT_STAMP").getValue(v.wire)
    // Thresholds stay single-sourced in Labels.kt: compute the English stamp, then swap the words.
    override fun stampFor(verdict: Verdict, confidence: Double): Stamp {
        val en = com.scamshield.core.stampFor(verdict, confidence)
        return Stamp(en.tone, g("VERDICT_STAMP").getValue(verdict.wire), g("STAMP_SMALL").getValue(stampSmallKey.getValue(en.small)))
    }
    override fun confidenceLabel(c: Double) = g("CONFIDENCE").getValue(confidenceKey.getValue(com.scamshield.core.confidenceLabel(c)))
    override fun defaultNextStep(v: Verdict) = if (v == Verdict.SAFE) null else g("DEFAULT_NEXT_STEP")[v.wire]
    override fun nextStepFor(verdict: Verdict, category: ScamCategory): String? {
        if (verdict == Verdict.SAFE) return null
        return g("NEXT_STEP_BY_CATEGORY")[category.wire] ?: g("DEFAULT_NEXT_STEP")[verdict.wire]
    }
    override fun signalLabel(id: String): String {
        if (id.startsWith("keyword:")) return fill(g("SIGNAL_TEMPLATE").getValue("keyword"), mapOf("word" to id.substring(8)))
        return g("SIGNAL_LABEL")[id] ?: g("SIGNAL_TEMPLATE").getValue("fallback")
    }
    override fun languageLabel(l: Language) = g("LANGUAGE_LABEL").getValue(l.wire)
    override fun siteLabel(s: ReportSite) = g("SITE_LABEL").getValue(s.wire)
    override fun communityLabel(c: ScamCategory) =
        CommunityLabel(g("COMMUNITY_LABEL").getValue("${c.wire}.title"), g("COMMUNITY_LABEL").getValue("${c.wire}.subtitle"))
    override fun screenshotAreaLabel(a: ScreenshotArea) = g("SCREENSHOT_AREA_LABEL").getValue(a.wire)
    override fun screenshotStamp(e: EditSignal): Stamp {
        val en = com.scamshield.core.screenshotStamp(e)
        return Stamp(Tone.AMBER, g("SCREENSHOT_STAMP").getValue("big"), g("SCREENSHOT_STAMP").getValue(screenshotKey.getValue(en.small)))
    }
    override fun formatLatency(ms: Double): String {
        if (!ms.isFinite() || ms < 0) return ""
        if (ms < 100) return g("LATENCY").getValue("under")
        val s = ms / 1000
        val n = if (s < 100) java.math.BigDecimal(s).setScale(1, java.math.RoundingMode.HALF_UP).toPlainString() else jsRound(s).toString()
        return fill(g("LATENCY").getValue("seconds"), mapOf("s" to n))
    }
    override fun formatLatencyIn(ms: Double): String = formatLatency(ms).let { if (it.isEmpty()) "" else fill(g("LATENCY").getValue("in"), mapOf("t" to it)) }
    override fun placeholderLabel(token: String): String {
        phToken.find(token)?.let { m ->
            val kind = m.groupValues[1]
            if (kind != "LINK") g("PLACEHOLDER_KIND")[kind]?.let { return "$it ${m.groupValues[2]}" }
        }
        linkToken.find(token)?.let { return "${g("PLACEHOLDER_KIND").getValue("LINK")}: ${it.groupValues[1]}" }
        return token
    }
    override fun placeholderAria(kind: String) = g("PLACEHOLDER_ARIA")[kind] ?: g("PLACEHOLDER_ARIA").getValue("fallback")
    override fun splitMasked(masked: String) = com.scamshield.core.splitMasked(masked).map { p ->
        val ph = p.placeholder ?: return@map p
        p.copy(placeholder = ph.copy(label = placeholderLabel(p.text), aria = placeholderAria(ph.kind)))
    }
    override fun categoryPhrase(c: ScamCategory) = g("CATEGORY_PHRASE").getValue(c.wire)
    override fun alertHeadline(label: String, category: ScamCategory, action: AlertAction, time: String): String {
        val verb = g("ALERT_VERB").getValue(if (category in feminine) "${action.wire}_f" else action.wire)
        val s = fill(g("ALERT_TEMPLATE").getValue("headline"), mapOf("label" to label.jsTrim(), "time" to time, "phrase" to categoryPhrase(category), "action" to verb))
        return spaces.replace(s, " ").jsTrim()
    }
}

/** Fixed UI texts for a language. */
fun labelsFor(lang: UiLang): UiLabels = if (lang == UiLang.UR) UrLabels else EnLabels
