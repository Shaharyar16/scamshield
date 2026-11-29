package com.scamshield.core

// Port of packages/core/src/scamWave.ts (Phase 9.4, docs/features/scam-wave.md). Pure: no android.*, no Firebase.
// A calm banner, "Going around this week: Courier fee", picked from the masked community reports the
// "Scams this week" board already reads (aggregateReports). Remote Config decides whether it shows and how:
//   scam_wave_enabled      (bool)   master switch
//   scam_wave_min_reports  (number) reports this week needed before a category counts as a wave
//   scam_wave_category     (string) "auto" (or "") = pick from the reports; a category id = always show that one
// No new data: only categories and counts from reports people chose to share, already masked.
// Parity golden: apps/android/tools/scamwave-golden.ts -> ScamWaveParityTest.

data class ScamWaveConfig(
    val enabled: Boolean,
    val minReports: Int,
    /** "" = computed from the reports. */
    val category: String,
)

val SCAM_WAVE_DEFAULTS = ScamWaveConfig(enabled = true, minReports = 3, category = "")

enum class ScamWaveReason(val wire: String) { COMPUTED("computed"), CONFIG("config") }

data class ScamWave(
    val category: ScamCategory,
    /** Reports in the last 7 local days (0 when forced by Remote Config with no reports yet). */
    val thisWeek: Int,
    val lastWeek: Int,
    val reason: ScamWaveReason,
)

data class ScamWaveStrings(
    /** "{title}" = the board's category title. */
    val TITLE: String,
    /** With a count from reports. "{n}" = this week's reports. */
    val BODY_COUNT: String,
    val BODY_COUNT_ONE: String,
    /** Forced by Remote Config with no reports this week. */
    val BODY_CONFIG: String,
    /** Link to the board. */
    val SEE_BOARD: String,
    /** Close button's accessible name. */
    val DISMISS: String,
)

val SCAM_WAVE_STRINGS: Map<UiLang, ScamWaveStrings> = mapOf(
    UiLang.EN to ScamWaveStrings(
        TITLE = "Going around this week: {title}",
        BODY_COUNT = "{n} masked reports in the last 7 days.",
        BODY_COUNT_ONE = "1 masked report in the last 7 days.",
        BODY_CONFIG = "Many people are getting this kind of message right now.",
        SEE_BOARD = "See scams this week",
        DISMISS = "Hide this for a week",
    ),
    UiLang.UR to ScamWaveStrings(
        TITLE = "اس ہفتے یہ فراڈ عام ہے: {title}",
        BODY_COUNT = "پچھلے 7 دنوں میں {n} رپورٹس (نام اور نمبر چھپا کر)۔",
        BODY_COUNT_ONE = "پچھلے 7 دنوں میں 1 رپورٹ (نام اور نمبر چھپا کر)۔",
        BODY_CONFIG = "آج کل بہت سے لوگوں کو اس طرح کے میسج آ رہے ہیں۔",
        SEE_BOARD = "اس ہفتے کے فراڈ دیکھیں",
        DISMISS = "اسے ایک ہفتے کے لیے چھپائیں",
    ),
)

val SCAM_WAVE_UR_NOTES: Map<String, String> = linkedMapOf(
    "TITLE" to "A small banner at the top of the Check screen, the extension popup and the Android home screen. {title} is the board's category title, e.g. “کوریئر فیس”.",
    "BODY_COUNT" to "{n} is a number of reports people shared (names and numbers hidden).",
)

private fun isReportCategory(c: String): Boolean = c != "none" && c in CATEGORIES

private val TRUTHY = jsRegex("""^(1|true|yes|on)$""", "i")
private val JS_FLOAT_PREFIX = Regex("""^[+-]?(?:Infinity|(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)""")

/** JS Number.parseFloat: leading JS whitespace skipped, longest numeric prefix, NaN when there is none. */
internal fun jsParseFloat(s: String): Double {
    val m = JS_FLOAT_PREFIX.find(s.jsTrimStart()) ?: return Double.NaN
    val v = m.value
    return when (v.trimStart('+', '-')) {
        "Infinity" -> if (v.startsWith("-")) Double.NEGATIVE_INFINITY else Double.POSITIVE_INFINITY
        else -> v.toDouble()
    }
}

/**
 * Read the three Remote Config values, falling back to the defaults. Same inputs as TS: [enabled] is a Boolean or a
 * String (getValue().asString()), [minReports] a Number or a String, [category] a String; null = not set.
 */
fun scamWaveConfigFrom(enabled: Any?, minReports: Any?, category: String?): ScamWaveConfig {
    val en = when (enabled) {
        is Boolean -> enabled
        is String -> if (enabled.jsTrim() != "") TRUTHY.test(enabled.jsTrim()) else SCAM_WAVE_DEFAULTS.enabled
        else -> SCAM_WAVE_DEFAULTS.enabled
    }
    val n = when (minReports) {
        is Number -> minReports.toDouble()
        null -> Double.NaN
        else -> jsParseFloat(minReports.toString())
    }
    val min = if (n.isFinite() && n >= 1) Math.floor(n).toInt() else SCAM_WAVE_DEFAULTS.minReports
    val cat = category?.jsTrim() ?: ""
    return ScamWaveConfig(en, min, if (isReportCategory(cat)) cat else "")
}

/**
 * The wave to show, or null. Forced category first (scam_wave_category). Otherwise the most-reported category this
 * week ("other" never counts) with at least minReports reports that is new or rising (thisWeek > lastWeek).
 * Ties keep aggregateReports' order (most this week, then most last week, then category order).
 */
fun pickScamWave(rows: List<CommunityRow>, cfg: ScamWaveConfig): ScamWave? {
    if (!cfg.enabled) return null
    if (cfg.category.isNotEmpty() && isReportCategory(cfg.category)) {
        val cat = ScamCategory.of(cfg.category)!!
        val row = rows.firstOrNull { it.category == cat }
        return ScamWave(cat, row?.thisWeek ?: 0, row?.lastWeek ?: 0, ScamWaveReason.CONFIG)
    }
    val row = rows.firstOrNull { it.category != ScamCategory.OTHER && it.thisWeek >= cfg.minReports && it.thisWeek > it.lastWeek }
    return row?.let { ScamWave(it.category, it.thisWeek, it.lastWeek, ScamWaveReason.COMPUTED) }
}

fun pickScamWave(summary: CommunitySummary, cfg: ScamWaveConfig): ScamWave? = pickScamWave(summary.rows, cfg)

data class ScamWaveText(val title: String, val body: String, val nextStep: String)

private fun String.replaceFirstText(find: String, with: String): String {
    val i = indexOf(find)
    return if (i < 0) this else substring(0, i) + with + substring(i + find.length)
}

/** Banner text in the UI language: the board's title for the category and one plain line. */
fun scamWaveText(wave: ScamWave, lang: UiLang): ScamWaveText {
    val s = SCAM_WAVE_STRINGS.getValue(lang)
    val l = labelsFor(lang)
    val title = s.TITLE.replaceFirstText("{title}", l.communityLabel(wave.category).title)
    val body = when {
        wave.thisWeek <= 0 -> s.BODY_CONFIG
        wave.thisWeek == 1 -> s.BODY_COUNT_ONE
        else -> s.BODY_COUNT.replaceFirstText("{n}", wave.thisWeek.toString())
    }
    val nextStep = l.nextStepFor(Verdict.SCAM, wave.category) ?: ""
    return ScamWaveText(title, body, nextStep)
}

/** Key for "Hide this for a week": the category plus the local ISO week it was hidden in (weeks start on Monday). */
fun scamWaveDismissKey(category: ScamCategory, nowMs: Long, tzOffsetMinutes: Int = 0): String {
    val day = Math.floorDiv(nowMs + tzOffsetMinutes * 60_000L, 86_400_000L)
    // 1970-01-01 was a Thursday.
    return "${category.wire}:${Math.floorDiv(day + 3, 7L)}"
}
