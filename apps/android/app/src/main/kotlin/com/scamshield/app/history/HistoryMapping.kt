package com.scamshield.app.history

import com.scamshield.app.i18n.tr
import com.scamshield.app.check.CallTrace
import com.scamshield.app.check.ModeTag
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.check.QuickReason
import com.scamshield.app.i18n.AppLang
import com.scamshield.app.i18n.L
import com.scamshield.app.i18n.trIn
import com.scamshield.core.UiLang
import com.scamshield.core.CheckResult
import com.scamshield.core.InferenceSourceTag
import com.scamshield.core.Language
import com.scamshield.core.RedFlag
import com.scamshield.core.Redaction
import com.scamshield.core.ScamCategory
import com.scamshield.core.ScreenshotResult
import com.scamshield.core.SecondOpinion
import com.scamshield.core.Source
import com.scamshield.core.Verdict
import com.scamshield.core.PROMPT_VERSION
import com.scamshield.core.analyzeHeuristics
import com.scamshield.core.containsPii
import com.scamshield.core.detectNames
import com.scamshield.core.rulesOnlyVerdict
import com.scamshield.core.maskText
import com.scamshield.core.truncateMasked
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

// Pure Kotlin (no android.*): how a finished check becomes a History row, and how the list is filtered.

/** Where a check came from. */
enum class CheckOrigin(val wire: String, private val key: String) {
    TYPED("typed", "origin.typed"),
    SHARED("shared", "origin.shared"),
    SMS("sms", "origin.sms"),
    NOTIFICATION("notification", "origin.notification"),
    SCREENSHOT("screenshot", "origin.screenshot"),
    /** "Try it with a sample scam" (7g2): an invented message, never a family alert or a community report. */
    SAMPLE("sample", "origin.sample");

    val label: String get() = tr(key)

    companion object { fun of(s: String?): CheckOrigin = entries.firstOrNull { it.wire == s } ?: TYPED }
}

@Serializable
data class StoredFlag(val quote: String, val reason: String)

private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
private val FLAGS = ListSerializer(StoredFlag.serializer())
private val CALLS = ListSerializer(CallTrace.serializer())

const val SNIPPET_CHARS = 120

/** Shown instead of the message when it could not be masked safely: then nothing of the message is kept. */
/** Stored in History rows (English, a marker); shown through Copy.NOT_KEPT in the UI language. */
const val NOT_KEPT = "The message itself was not kept, because we could not hide every personal detail in it."

/** The stored snippet of a screenshot row (a marker, like [NOT_KEPT]). */
const val SCREENSHOT_SNIPPET = "Payment screenshot"

/** A stored stamp line ("Looks edited", written in English when the check ran) in the UI language. */
fun stampSmallInUiLang(stored: String): String =
    com.scamshield.core.EditSignal.entries.firstOrNull { com.scamshield.core.screenshotStamp(it).small == stored }?.let { L.screenshotStamp(it).small } ?: stored

/** Everything [buildRecord] needs. The raw [text] is used only to mask it here, on the phone; it is never stored. */
data class HistoryInput(
    val id: String,
    val createdAt: Long,
    val origin: CheckOrigin,
    val text: String,
    val result: CheckResult,
    /** Names found on the phone (core CheckOutput.names merged with hidden words). */
    val names: List<String>,
    val hidden: List<String>,
    val quickReason: QuickReason?,
    val calls: List<CallTrace>,
    val opinion: SecondOpinion?,
    val nano: NanoStatus,
    val cloudModel: String,
    val promptVersion: String,
    val stampSmall: String? = null,
)

// Any run of 7 or more digits, allowing spaces, dots and dashes between them (the tripwire's rule).
private val LONG_DIGITS = Regex("""(?:[0-9۰-۹٠-٩][\s.\-]*){6,}[0-9۰-۹٠-٩]""")

/** Last line of defence: a long number that masking did not catch is replaced, never stored. */
fun scrubLongDigits(s: String): String = s.replace(LONG_DIGITS, "[number hidden]")

/** Replace every original value of [r] in [s] with its placeholder (longest first), so model text matches the masked message. */
internal fun maskWith(s: String, r: Redaction): String {
    var out = s
    for ((ph, v) in r.map.entries.sortedByDescending { it.value.length }) {
        if (v.isBlank()) continue
        out = if (ph.startsWith("[PERSON_") || ph.startsWith("[HIDDEN_")) {
            out.replace(Regex("""(?<![\p{L}\[])${Regex.escape(v)}(?![\p{L}\]])""", RegexOption.IGNORE_CASE), Regex.escapeReplacement(ph))
        } else {
            out.replace(v, ph)
        }
    }
    return out
}

/** [s] masked with [r], or null if a personal detail would still be in it. Then a long-digit scrub. */
internal fun safeMasked(s: String, r: Redaction): String? {
    val m = maskWith(s, r)
    if (containsPii(m, r.map)) return null
    return scrubLongDigits(m)
}

private fun snippetOf(masked: String): String = truncateMasked(masked.replace(Regex("""\s+"""), " "), SNIPPET_CHARS).text

/**
 * The History row for a finished check. PRIVACY: only masked text is returned. The message goes through core
 * maskText with the check's names and hidden words, is re-checked with containsPii, and long digit runs are scrubbed.
 * If any check fails, the message is not kept at all ([NOT_KEPT]). Flag quotes are kept only when they are a part of
 * the masked message (so they can be underlined); reasons, advice and the opinion title are masked with the same map.
 */
fun buildRecord(i: HistoryInput): CheckRecord {
    val r = i.result
    val red = maskText(i.text, i.names, i.hidden)
    val masked = red.masked.takeUnless { containsPii(it, red.map) }?.let(::scrubLongDigits)
    val flags = r.redFlags.mapNotNull { f ->
        val reason = safeMasked(f.reason, red) ?: return@mapNotNull null
        val quote = safeMasked(f.quote, red)?.takeIf { masked != null && it.isNotBlank() && masked.contains(it) } ?: ""
        StoredFlag(quote, reason)
    }
    val calls = i.calls
    val sentPayload = r.sentToCloud?.let { safeMasked(it, red) }
    val opinionPayload = i.opinion?.maskedPayload?.let { safeMasked(it, red) }
    return CheckRecord(
        id = i.id,
        createdAt = i.createdAt,
        origin = i.origin.wire,
        verdict = r.verdict.wire,
        confidence = r.confidence,
        category = r.category.wire,
        source = r.source.wire,
        latencyMs = r.latencyMs,
        stage = if (i.opinion != null) 2 else r.stage,
        maskedText = masked ?: "",
        snippet = masked?.let(::snippetOf) ?: NOT_KEPT,
        flagsJson = json.encodeToString(FLAGS, flags),
        advice = safeMasked(r.advice, red) ?: "",
        signals = r.signals.joinToString(","),
        quickReason = i.quickReason?.name,
        callsJson = json.encodeToString(CALLS, calls),
        bytesSent = calls.sumOf { it.bytesSent.toLong() },
        sentPayload = sentPayload,
        opinionTitle = i.opinion?.title?.let { safeMasked(it, red) },
        opinionPayload = opinionPayload,
        nanoStatus = i.nano.name,
        cloudModel = i.cloudModel,
        promptVersion = i.promptVersion,
        stampSmall = i.stampSmall,
        // 9.2b: the learned check's score only (a number, 4 dp). Its top n-grams come from the raw text: never kept.
        learnedScore = r.learned?.score,
        learnedUsed = r.learned?.used,
    )
}

/**
 * The background quick check behind an SMS or notification warning (stage 0 only, nothing sent). Masked like every
 * row; its id is the warning's store id, so opening the warning updates this row instead of adding a second one.
 * Only warned messages get a row: ordinary texts are never written anywhere.
 */
fun backgroundRecord(id: String, text: String, originWire: String, at: Long): CheckRecord {
    val h = analyzeHeuristics(text)
    return buildRecord(
        HistoryInput(
            id = id, createdAt = at, origin = CheckOrigin.of(originWire), text = text, result = rulesVerdictResult(h),
            names = detectNames(text), hidden = emptyList(), quickReason = null, calls = emptyList(), opinion = null,
            nano = NanoStatus.CHECKING, cloudModel = "", promptVersion = PROMPT_VERSION,
        ),
    )
}

private fun rulesVerdictResult(h: com.scamshield.core.HeuristicResult): CheckResult = rulesOnlyVerdict(h, 0)

/**
 * A Gemini Nano screenshot check (the picture never leaves the phone and is not kept). Only the findings' words are
 * stored, each masked with core maskText and scrubbed; the message line says "Payment screenshot".
 */
fun buildScreenshotRecord(
    id: String, createdAt: Long, result: ScreenshotResult, stampSmall: String, nano: NanoStatus, cloudModel: String, promptVersion: String,
): CheckRecord {
    fun clean(s: String): String? { val m = maskText(s); return if (containsPii(m.masked, m.map)) null else scrubLongDigits(m.masked) }
    val flags = result.findings.mapNotNull { f -> clean(f.why.ifBlank { f.finding })?.let { StoredFlag("", it) } }
    val calls = listOf(CallTrace("runOnDeviceImage", ModeTag.ONLY_ON_DEVICE, InferenceSourceTag.ON_DEVICE, result.latencyMs, 0, ok = true))
    return CheckRecord(
        id = id, createdAt = createdAt, origin = CheckOrigin.SCREENSHOT.wire,
        // Screenshots always show the amber "Check first" stamp, and are filed under it.
        verdict = Verdict.SUSPICIOUS.wire, confidence = result.confidence, category = ScamCategory.FAKE_PAYMENT.wire,
        source = result.source.wire, latencyMs = result.latencyMs, stage = result.stage,
        maskedText = "", snippet = SCREENSHOT_SNIPPET, flagsJson = json.encodeToString(FLAGS, flags),
        advice = clean(result.advice) ?: "", signals = "", quickReason = null, callsJson = json.encodeToString(CALLS, calls),
        bytesSent = 0, sentPayload = null, opinionTitle = null, opinionPayload = null,
        nanoStatus = nano.name, cloudModel = cloudModel, promptVersion = promptVersion, stampSmall = stampSmall,
    )
}

// ---- reading a record back ----

val CheckRecord.verdictValue: Verdict get() = Verdict.of(verdict) ?: Verdict.SUSPICIOUS
val CheckRecord.categoryValue: ScamCategory get() = ScamCategory.of(category) ?: ScamCategory.OTHER
val CheckRecord.sourceValue: Source get() = Source.entries.firstOrNull { it.wire == source } ?: Source.RULES
val CheckRecord.originValue: CheckOrigin get() = CheckOrigin.of(origin)
val CheckRecord.flags: List<StoredFlag> get() = runCatching { json.decodeFromString(FLAGS, flagsJson) }.getOrDefault(emptyList())
val CheckRecord.calls: List<CallTrace> get() = runCatching { json.decodeFromString(CALLS, callsJson) }.getOrDefault(emptyList())
val CheckRecord.quickReasonValue: QuickReason? get() = quickReason?.let { q -> QuickReason.entries.firstOrNull { it.name == q } }
val CheckRecord.categoryLabel: String get() = categoryValue?.let(L::categoryLabel) ?: tr("history.message")

/** A read-only CheckResult for the slip (masked text and masked flags). */
fun CheckRecord.toResult(): CheckResult = CheckResult(
    verdict = verdictValue, confidence = confidence, category = categoryValue,
    redFlags = flags.map { RedFlag(it.quote, it.reason) }, advice = advice, language = Language.OTHER, source = sourceValue,
    latencyMs = latencyMs, signals = signals.split(',').filter { it.isNotBlank() }, stage = stage, sentToCloud = sentPayload,
)

/** How far the check went, in the words of the Under the hood legend. */
enum class Route(private val key: String) {
    RULES("route.rules"),
    ON_DEVICE("route.onDevice"),
    HYBRID_ON_DEVICE("route.hybridOnDevice"),
    HYBRID_CLOUD("route.hybridCloud"),
    CLOUD("route.cloud");

    val label: String get() = tr(key)
}

fun CheckRecord.route(): Route {
    val c = calls
    return when {
        c.any { it.adapter == "runCloud" } -> Route.CLOUD
        c.any { it.adapter == "runHybrid" && it.ok && it.source == InferenceSourceTag.ON_DEVICE } -> Route.HYBRID_ON_DEVICE
        c.any { it.adapter == "runHybrid" } -> Route.HYBRID_CLOUD
        sourceValue == Source.ON_DEVICE -> Route.ON_DEVICE
        else -> Route.RULES
    }
}

// ---- filters and search ----

data class HistoryFilter(
    val verdict: Verdict? = null,
    val source: Source? = null,
    val origin: CheckOrigin? = null,
    val query: String = "",
) {
    val active: Int get() = listOfNotNull(verdict, source, origin).size
    val isEmpty: Boolean get() = active == 0 && query.isBlank()
}

/** Case-insensitive search over the masked message, the category label, the reasons and the opinion title. */
fun CheckRecord.matches(query: String): Boolean {
    val q = query.trim().lowercase(Locale.ROOT)
    if (q.isEmpty()) return true
    val hay = buildString {
        append(maskedText); append('\n'); append(snippet); append('\n'); append(categoryLabel); append('\n')
        flags.forEach { append(it.reason); append('\n') }
        opinionTitle?.let { append(it) }
    }.lowercase(Locale.ROOT)
    return hay.contains(q)
}

fun List<CheckRecord>.filtered(f: HistoryFilter): List<CheckRecord> = filter { r ->
    (f.verdict == null || r.verdictValue == f.verdict) &&
        (f.source == null || r.sourceValue == f.source) &&
        (f.origin == null || r.originValue == f.origin) &&
        r.matches(f.query)
}

// ---- time ----

private val TIME = DateTimeFormatter.ofPattern("HH:mm", Locale.ENGLISH)
private val TIME_12 = DateTimeFormatter.ofPattern("h:mm a", Locale.ENGLISH)
private val TIME_12_DIGITS = DateTimeFormatter.ofPattern("h:mm", Locale.ENGLISH)
private val DAY = DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH)
private val DAY_YEAR = DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH)

/**
 * "Today, 10:42", "Yesterday, 18:05", "12 Nov, 09:10" (with the year when it is not this year). [use24Hour] follows the
 * phone's 12/24-hour setting (QA7-P2-05): "Today, 6:24 PM" when it is off.
 */
fun formatWhen(atMs: Long, nowMs: Long, zone: ZoneId = ZoneId.systemDefault(), use24Hour: Boolean = true, lang: UiLang = AppLang.current): String {
    val at = Instant.ofEpochMilli(atMs).atZone(zone)
    val today = Instant.ofEpochMilli(nowMs).atZone(zone).toLocalDate()
    val d: LocalDate = at.toLocalDate()
    val t = when {
        use24Hour -> at.format(TIME)
        lang == UiLang.UR -> "${urduDayPart(at.hour)} ${at.format(TIME_12_DIGITS)}"
        else -> at.format(TIME_12)
    }
    return when {
        d == today -> trIn(lang, "when.today", "time" to t)
        d == today.minusDays(1) -> trIn(lang, "when.yesterday", "time" to t)
        d.year == today.year -> trIn(lang, "when.day", "day" to dayName(at, false, lang), "time" to t)
        else -> trIn(lang, "when.day", "day" to dayName(at, true, lang), "time" to t)
    }
}

/**
 * QA8B-P2-03: the 12-hour clock in Urdu names the part of the day instead of AM/PM ("شام 6:24", "صبح 9:05"), the way
 * people say it: صبح 4–11, دوپہر 12–15, شام 16–18, رات 19–3.
 */
internal fun urduDayPart(hour: Int): String = when (hour) {
    in 4..11 -> "صبح"
    in 12..15 -> "دوپہر"
    in 16..18 -> "شام"
    else -> "رات"
}

/** Urdu month names for dates in History (Western digits, as everywhere in the app). */
private val UR_MONTHS = listOf("جنوری", "فروری", "مارچ", "اپریل", "مئی", "جون", "جولائی", "اگست", "ستمبر", "اکتوبر", "نومبر", "دسمبر")

private fun dayName(at: java.time.ZonedDateTime, withYear: Boolean, lang: UiLang): String =
    if (lang == UiLang.UR) "${at.dayOfMonth} ${UR_MONTHS[at.monthValue - 1]}" + (if (withYear) " ${at.year}" else "")
    else at.format(if (withYear) DAY_YEAR else DAY)

/** "1.2 KB" / "412 bytes". */
fun formatBytes(n: Long): String = when {
    n < 1000 -> if (n == 1L) tr("bytes.one") else tr("bytes.many", "n" to n)
    else -> tr("bytes.kb", "n" to String.format(Locale.ENGLISH, "%.1f", n / 1000.0))
}
