package com.scamshield.core

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull

// Port of packages/core/src/screenshot.ts. ON-DEVICE ONLY: a picture can't be masked, so this never calls
// runHybrid, runCloud or redact, and there is no cloud fallback. Parity: ScreenshotParityTest replays
// tools/screenshot-golden.ts (the TS output) for the prompt, the time/date checks, boxes and normalisation.

enum class ScreenshotArea(val wire: String) {
    AMOUNT("amount"), TIME("time"), DATE("date"), NAME("name"), REFERENCE("reference"), STATUS_BAR("status_bar"),
    LOGO("logo"), LAYOUT("layout"), OTHER("other");
    companion object { fun of(s: String?): ScreenshotArea? = entries.firstOrNull { it.wire == s } }
}

data class ScreenshotFinding(
    val finding: String,
    val why: String,
    val area: ScreenshotArea,
    /** x, y, w, h in percent of the image (0..100). Null when the model gave none or an invalid one. */
    val box: List<Double>? = null,
)

/** looks_edited (scam), cant_confirm (suspicious), no_edits_found (safe). */
enum class EditSignal(val wire: String) { LOOKS_EDITED("looks_edited"), CANT_CONFIRM("cant_confirm"), NO_EDITS_FOUND("no_edits_found") }

/**
 * Screenshot verdicts use "check first" semantics: the UI ALWAYS shows the amber "Check first" stamp, even for
 * SAFE ("No edits found"), because a screenshot is never proof of payment. [stamp] is always "check_first".
 */
data class ScreenshotResult(
    val verdict: Verdict,
    val editSignal: EditSignal,
    val confidence: Double,
    val findings: List<ScreenshotFinding>,
    val advice: String,
    val latencyMs: Long,
    val source: Source = Source.ON_DEVICE,
    val stage: Int = 1,
) {
    val stamp: String get() = "check_first"
}

/** This device can't check images privately right now (or Nano didn't answer in time). Nothing was sent. */
class ScreenshotUnavailable(val reason: Reason = Reason.ON_DEVICE_UNAVAILABLE) : Exception(
    if (reason == Reason.TIMEOUT) "Gemini Nano took too long to check this screenshot." else "This phone can’t check screenshots privately.",
) {
    enum class Reason(val wire: String) { ON_DEVICE_UNAVAILABLE("on_device_unavailable"), TIMEOUT("timeout") }
}

/**
 * The on-device image adapter (TS ModelAdapters.runOnDeviceImage / isOnDeviceImageAvailable). [I] is the app's
 * image type (an android.graphics.Bitmap on the phone); core never looks inside it. There is deliberately no
 * hybrid or cloud counterpart: no cloud-capable adapter takes an image at all.
 */
interface OnDeviceImageAdapter<I> {
    /** True when Nano can take image input right now (and the app is in the foreground). */
    suspend fun isOnDeviceImageAvailable(): Boolean

    /** ONLY_ON_DEVICE with one image plus text. Re-checks availability right before the call; reports where it ran. */
    suspend fun runOnDeviceImage(prompt: String, image: I): OnDeviceText
}

val SCREENSHOT_AREAS: List<ScreenshotArea> = ScreenshotArea.entries
const val SCREENSHOT_FALLBACK_ADVICE = "Don’t hand anything over until the money shows in your own account."

/** At most 3 findings (each one costs Nano seconds, and three is all a worried parent needs). */
const val MAX_SCREENSHOT_FINDINGS = 3

private fun round1(n: Double): Double = kotlin.math.floor(n * 10 + 0.5) / 10

/**
 * Valid box -> [x, y, w, h] in percent. Accepts an array or {x,y,w,h}; boxes given in 0..1 are scaled to percent.
 * Null unless all numbers are finite, inside 0..100 (x+w and y+h too) and w, h >= 2.
 */
fun normalizeBox(raw: JsonElement?): List<Double>? {
    val v: List<JsonElement?> = when (raw) {
        is JsonArray -> raw
        is JsonObject -> listOf(raw["x"], raw["y"], raw["w"] ?: raw["width"], raw["h"] ?: raw["height"])
        else -> return null
    }
    if (v.size != 4) return null
    val nums = v.map { e -> (e as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull?.takeIf { it.isFinite() } ?: return null }
    var (x, y, w, h) = nums
    if (maxOf(maxOf(x, y), maxOf(w, h)) <= 1 && w > 0 && h > 0) { x *= 100; y *= 100; w *= 100; h *= 100 }
    if (x < 0 || y < 0 || w < 2 || h < 2 || x + w > 100.001 || y + h > 100.001) return null
    return listOf(round1(x), round1(y), round1(w), round1(h))
}

private val MONTHS: Map<String, Int> = mapOf(
    "jan" to 31, "feb" to 29, "mar" to 31, "apr" to 30, "may" to 31, "jun" to 30,
    "jul" to 31, "aug" to 31, "sep" to 30, "oct" to 31, "nov" to 30, "dec" to 31,
)

private val HHMM = jsRegex("""(?<![\d:])(\d{1,2}):(\d{2})(?![\d:])""", "g")
private const val MON = """(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?"""
private val DAY_MONTH = jsRegex("""\b(\d{1,2})(?:st|nd|rd|th)?\s+$MON|\b$MON\s+(\d{1,2})\b""", "gi")

/** An HH:MM that no clock shows (minutes >= 60 or hours >= 24), e.g. "14:72". */
fun hasImpossibleTime(text: String): Boolean = impossibleTimeMatch(text) != null

/** The first impossible HH:MM in [text] (exact substring), or null. */
fun impossibleTimeMatch(text: String): MatchResult? =
    HHMM.findAll(text).firstOrNull { m -> m.groupValues[2].toInt() >= 60 || m.groupValues[1].toInt() >= 24 }

/** A day that no calendar has: "31 Feb", "Feb 30", "32 Mar", "0 Jan". */
fun hasImpossibleDate(text: String): Boolean = impossibleDateMatch(text) != null

/** The first impossible day-and-month in [text] (exact substring), or null. */
fun impossibleDateMatch(text: String): MatchResult? = DAY_MONTH.findAll(text).firstOrNull { m ->
    val day = (m.group(1) ?: m.group(4))!!.toInt()
    val month = (m.group(2) ?: m.group(3))!!.take(3).lowercase()
    day < 1 || day > MONTHS.getValue(month)
}

private val FUTURE = jsRegex("""\bfuture\b|not (happened|occurred) yet|hasn['’]t happened""", "i")
private val CLAIMS_IMPOSSIBLE = jsRegex("""\b(impossible|invalid|doesn['’]t exist|does not exist|can['’]?not exist|not a real|not real|no such)\b""", "i")
private val CLOCK = jsRegex("""\b(status[- ]?bar|phone['’]?s? (clock|time)|clock at the top|top clock)\b""", "i")
private val TIME_WORDS = jsRegex("""\b(time|minute|hour|clock)s?\b|\d:\d\d""", "i")
private val DATE_WORDS = jsRegex("""\b(date|day|month|calendar)s?\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b""", "i")

/**
 * Drop findings a small model invents (echoed examples, "the future", times that weren't there). Deterministic
 * checks on the model's own words; see the TS doc comment for the rules.
 */
fun plausibleFinding(finding: String, why: String, area: ScreenshotArea): Boolean {
    val text = "$finding $why"
    if (FUTURE.test(text)) return false
    val claimsImpossible = CLAIMS_IMPOSSIBLE.test(text)
    val clock = CLOCK.test(text)
    val timeWords = TIME_WORDS.test(text)
    val dateWords = DATE_WORDS.test(text)
    if (area == ScreenshotArea.TIME && !hasImpossibleTime(text) && !clock) return false
    if (area == ScreenshotArea.DATE && !hasImpossibleDate(text)) return false
    if (claimsImpossible && timeWords && !dateWords && !hasImpossibleTime(text) && !clock) return false
    if (claimsImpossible && dateWords && !timeWords && !hasImpossibleDate(text)) return false
    return true
}

private val WS = jsRegex("""\s+""")
private val CLIP_TAIL = jsRegex("""[,;:\-–—]+$""", "u")

/** At most [max] words, cut at a word boundary with no dangling comma. */
internal fun clipWords(text: String, max: Int = 20): String {
    val t = text.jsTrim()
    val words = t.split(WS)
    return if (words.size <= max) t else "${words.take(max).joinToString(" ").jsReplaceFirst(CLIP_TAIL, "")}…"
}

/** The model's raw JSON object -> a clean result (latencyMs 0; checkScreenshot fills it in). */
fun normalizeScreenshot(raw: JsonObject): ScreenshotResult {
    var verdict = Verdict.of((raw["verdict"] as? JsonPrimitive)?.takeIf { it.isString }?.content) ?: Verdict.SUSPICIOUS
    val c = (raw["confidence"] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull?.takeIf { it.isFinite() } ?: 0.5
    val confidence = maxOf(0.0, minOf(1.0, if (c > 1) c / 100 else c))
    val findings = ((raw["findings"] as? JsonArray) ?: JsonArray(emptyList()))
        .mapNotNull { it as? JsonObject }
        .filter { f -> (f["finding"] as? JsonPrimitive)?.takeIf { it.isString }?.content?.jsTrim()?.isNotEmpty() == true }
        .map { f ->
            val areaRaw = (f["area"] as? JsonPrimitive)?.takeIf { it.isString }?.content
            val area = ScreenshotArea.of(areaRaw) ?: ScreenshotArea.OTHER
            val why = (f["why"] as? JsonPrimitive)?.takeIf { it.isString }?.content
            ScreenshotFinding(
                finding = clipWords((f["finding"] as JsonPrimitive).content),
                why = if (why != null) clipWords(why) else "",
                area = area,
                box = normalizeBox(f["box"]),
            )
        }
        .filter { plausibleFinding(it.finding, it.why, it.area) }
        .take(MAX_SCREENSHOT_FINDINGS)
    // A "looks edited" with nothing believable left to show is only "can't confirm".
    if (verdict == Verdict.SCAM && findings.isEmpty()) verdict = Verdict.SUSPICIOUS
    val adviceRaw = (raw["advice"] as? JsonPrimitive)?.takeIf { it.isString }?.content
    val advice = if (adviceRaw != null && adviceRaw.jsTrim().isNotEmpty()) adviceRaw.jsTrim() else SCREENSHOT_FALLBACK_ADVICE
    val edit = when (verdict) { Verdict.SCAM -> EditSignal.LOOKS_EDITED; Verdict.SUSPICIOUS -> EditSignal.CANT_CONFIRM; Verdict.SAFE -> EditSignal.NO_EDITS_FOUND }
    return ScreenshotResult(verdict, edit, confidence, findings, advice, latencyMs = 0)
}

/** The stamp for a screenshot result: always amber "Check first" (labels.ts screenshotStamp). */
fun screenshotStamp(editSignal: EditSignal): Stamp = Stamp(
    Tone.AMBER, "Check first",
    when (editSignal) { EditSignal.LOOKS_EDITED -> "Looks edited"; EditSignal.CANT_CONFIRM -> "Can’t confirm"; EditSignal.NO_EDITS_FOUND -> "No edits found" },
)

/**
 * Check a payment screenshot on this device. Throws [ScreenshotUnavailable] if images can't run on-device (or Nano
 * timed out), [OnDeviceSourceMismatch] if the SDK says the call did not run on the device (never used), and a
 * parse error if the model's JSON is unusable. Never touches the cloud: [models] has no cloud method.
 */
suspend fun <I> checkScreenshot(image: I, models: OnDeviceImageAdapter<I>, opts: CheckOptions = CheckOptions()): ScreenshotResult {
    val now = opts.now ?: { System.nanoTime() / 1e6 }
    val t0 = now()
    if (!models.isOnDeviceImageAvailable()) throw ScreenshotUnavailable()
    val res = try {
        if (opts.onDeviceTimeoutMs > 0) withTimeoutOrNull(opts.onDeviceTimeoutMs) { models.runOnDeviceImage(screenshotPrompt(), image) }
        else models.runOnDeviceImage(screenshotPrompt(), image)
    } catch (e: CancellationException) {
        throw e
    } ?: throw ScreenshotUnavailable(ScreenshotUnavailable.Reason.TIMEOUT)
    if (res.source != InferenceSourceTag.ON_DEVICE) throw OnDeviceSourceMismatch(res.source)
    val raw = parseJson(res.text) as? JsonObject ?: throw IllegalArgumentException("Model did not return a JSON object")
    return normalizeScreenshot(raw).copy(latencyMs = jsRound(now() - t0))
}
