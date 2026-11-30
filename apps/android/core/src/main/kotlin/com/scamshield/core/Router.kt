package com.scamshield.core

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull

// Port of packages/core/src/router.ts. The hybrid pipeline: core decides WHAT runs WHERE; the app provides
// the Firebase adapters. PRIVACY INVARIANT: raw text only ever goes to runOnDevice (ONLY_ON_DEVICE);
// runHybrid (PREFER_ON_DEVICE) and runCloud (ONLY_IN_CLOUD) only ever get maskText() output that passed
// the containsPii guard.

/** Masking guard failed. Never retry unmasked. */
class PrivacyViolation(message: String) : Exception(message)

/** runOnDevice answered, but the SDK said it did not run on the device (Android guard). Never retried. */
class OnDeviceSourceMismatch(val source: InferenceSourceTag) : Exception("On-device call reported source $source")

/** Thrown by secondOpinion when the cloud may not be used. */
class CloudDisabled(val reason: Gate) : Exception(
    if (reason == Gate.DISABLED) "Cloud checks are switched off." else "The user must confirm before a cloud check.",
)

enum class Gate(val wire: String) { OK("ok"), DISABLED("disabled"), NEEDS_CONFIRMATION("needs_confirmation") }

private val lenientJson = Json { ignoreUnknownKeys = true }

private val FENCE_START = jsRegex("""^```(?:json)?\s*""", "i")
private val FENCE_END = jsRegex("""```$""")

/** Tolerant JSON parse: small models sometimes wrap JSON in code fences or add text. */
fun parseJson(text: String): JsonElement {
    val trimmed = text.jsTrim().jsReplaceFirst(FENCE_START, "").jsReplaceFirst(FENCE_END, "")
    try { return lenientJson.parseToJsonElement(trimmed) } catch (_: Exception) { /* fall through */ }
    val start = trimmed.indexOf('{')
    val end = trimmed.lastIndexOf('}')
    if (start >= 0 && end > start) return lenientJson.parseToJsonElement(trimmed.substring(start, end + 1))
    throw IllegalArgumentException("Model did not return JSON")
}

// --- tolerant field access (mirrors TS typeof checks) ---
private fun JsonElement?.obj(): JsonObject = this as? JsonObject ?: JsonObject(emptyMap())
private fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content
private fun JsonObject.num(key: String): Double? = (this[key] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull
private fun JsonObject.arr(key: String): List<JsonElement>? = this[key] as? JsonArray
private fun JsonObject.strings(key: String): List<String> = arr(key)?.mapNotNull { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.content } ?: emptyList()

private fun clamp01(n: Double?, fallback: Double = 0.5): Double {
    val v = if (n != null && n.isFinite()) n else fallback
    return maxOf(0.0, minOf(1.0, if (v > 1) v / 100 else v))
}

private val WS_RUN = jsRegex("""\s+""", "g")
private val SEMI = jsRegex("""\s*[;؛]\s*""", "u")
private val TRAILING_JOINERS = jsRegex("""[,:\-–—\s]+$""", "u")
private val ENDS_WITH_STOP = jsRegex("""[.!?۔]["”’)]?$""", "u")

/**
 * One plain sentence from a model's reason or advice: keeps the first clause of a semicolon chain, starts
 * with a capital letter and ends with a full stop. Empty in, empty out.
 */
fun tidySentence(text: String): String {
    var t = text.jsReplaceAll(WS_RUN, " ").jsTrim()
    val semi = t.jsSearch(SEMI)
    if (semi > 0) t = t.substring(0, semi).jsTrim()
    t = t.jsReplaceFirst(TRAILING_JOINERS, "")
    if (t.isEmpty()) return ""
    t = t.substring(0, 1).uppercase() + t.substring(1)
    return if (ENDS_WITH_STOP.test(t)) t else "$t."
}

/** Keep only red flags whose quote really appears in the message. On the masked path, unmask first (client only). */
private fun cleanFlags(flags: List<JsonElement>?, message: String, map: Map<String, String>?): List<RedFlag> {
    val lower = message.lowercase()
    return (flags ?: emptyList())
        .mapNotNull { e ->
            val o = e as? JsonObject ?: return@mapNotNull null
            val q = o.str("quote"); val r = o.str("reason")
            if (q.isNullOrEmpty() || r.isNullOrEmpty()) null else RedFlag(q, r)
        }
        .map { f -> if (map != null) RedFlag(unmask(f.quote, map), unmask(f.reason, map)) else f }
        .map { f -> RedFlag(f.quote, tidySentence(f.reason)) }
        .filter { f -> lower.contains(f.quote.lowercase()) }
        .take(4)
}

/** Strong stage-0 signs a model result must never leave out. */
val MUST_SHOW_SIGNALS: List<String> = listOf("credential_ask", "whatsapp_code", "cnic_ask", "money_to_number",
    "fee_to_release", "upfront_fee", "suspicious_domain", "lookalike_domain", "short_link")

private data class FlagItem(override val signal: String?, override val quote: String, val reason: String, override val index: Int) : Pickable

/**
 * The red flags of a stage-1 result, reconciled with stage 0 (QA4-P1-02). Client-side only (quotes are raw text).
 * A model flag overlapping a rule match becomes that rule's sign; harmless-link flags and absent quotes are
 * dropped; one flag per rule; MUST_SHOW_SIGNALS added; then the quick look's picks fill up; max [max] by priority.
 */
fun reconcileFlags(flags: List<RedFlag>, h: HeuristicResult, message: String, max: Int = 4): List<RedFlag> {
    val lower = message.lowercase()
    val cands = h.candidates
    fun overlaps(a: Int, b: Int, c: Int, d: Int) = a < d && c < b
    val lowLinks = findLinks(message).filter { analyzeLink(it, null) { 0.0 }.risk == LinkRisk.LOW }
        .map { l -> Pair(message.indexOf(l), message.indexOf(l) + l.length) }.filter { it.first >= 0 }
    val items = mutableListOf<FlagItem>()
    fun add(it: FlagItem) {
        if (it.signal != null && items.any { x -> x.signal == it.signal }) return
        if (items.any { x -> x.index == it.index && x.quote.lowercase() == it.quote.lowercase() }) return
        items.add(it)
    }
    fun fromRule(c: Candidate) = FlagItem(c.signal, c.quote, signalLabel(c.signal), c.index)
    val candView: (Candidate) -> Pickable = { c -> FlagItem(c.signal, c.quote, "", c.index) }
    for (f in flags) {
        val i = if (f.quote.isNotEmpty()) lower.indexOf(f.quote.lowercase()) else -1
        if (i < 0) continue
        val end = i + f.quote.length
        val hit = pickByPriority(cands.filter { c ->
            overlaps(i, end, c.index, c.index + c.quote.length) || (c.span != null && overlaps(i, end, c.span.first, c.span.second))
        }, 1, candView).firstOrNull()
        if (hit != null) add(fromRule(hit))
        else if (lowLinks.none { (a, b) -> overlaps(i, end, a, b) }) add(FlagItem(null, f.quote, f.reason, i))
    }
    for (c in cands) if (c.signal in MUST_SHOW_SIGNALS) add(fromRule(c))
    for (m in h.matches) { val c = cands.firstOrNull { it.signal == m.signal }; if (c != null) add(fromRule(c)) }
    return pickByPriority(items, max) { it }.map { RedFlag(it.quote, it.reason) }
}

/** Names that really appear in the message (drops placeholders and anything the model made up). */
private fun namesInMessage(names: List<String>, message: String): List<String> {
    val lower = message.lowercase()
    return mergeNames(names).filter { lower.contains(it.lowercase()) }
}

data class NormalizedVerdict(
    val verdict: Verdict,
    val confidence: Double,
    val category: ScamCategory,
    val redFlags: List<RedFlag>,
    val advice: String,
    val names: List<String>,
    val language: Language,
    val calibrated: Calibration? = null,
)

/** @param map redaction map when the model saw masked text; used to unmask quotes/advice on the client. */
fun normalizeVerdict(raw: JsonObject, message: String, map: Map<String, String>? = null): NormalizedVerdict {
    val verdict = Verdict.of(raw.str("verdict")) ?: Verdict.SUSPICIOUS
    val category = ScamCategory.of(raw.str("category")) ?: if (verdict == Verdict.SAFE) ScamCategory.NONE else ScamCategory.OTHER
    val language = Language.of(raw.str("language"))?.takeIf { it != Language.OTHER } ?: Language.OTHER
    val adviceRaw = raw.str("advice") ?: ""
    val advice = tidySentence(stripUnverifiedContacts(if (map != null) unmask(adviceRaw, map) else adviceRaw, message))
        .ifEmpty { if (verdict == Verdict.SAFE) "No action needed." else "Don’t reply or share any codes until you’ve checked another way." }
    return NormalizedVerdict(
        verdict = verdict,
        confidence = clamp01(raw.num("confidence")),
        category = category,
        redFlags = cleanFlags(raw.arr("redFlags"), message, map),
        advice = advice,
        names = raw.strings("names"),
        language = language,
    )
}

data class CheckOutput(
    val result: CheckResult,
    /** Names to mask later (second opinion, reports). Kept on the phone. Never sent anywhere. */
    val names: List<String>,
)

/** Default stage-1 budget. Nano on CPU took up to ~50 s on long emails. */
const val DEFAULT_ON_DEVICE_TIMEOUT_MS: Long = 90_000

private fun clock(opts: CheckOptions): () -> Double = opts.now ?: { System.nanoTime() / 1e6 }

/**
 * Stage 0 + Stage 1. Never sends unmasked text to the cloud.
 * Every result carries `learned` (task 9.2b): the learned first check, computed on this phone from the raw text and
 * never sent anywhere. It may change a verdict only through applyLearned (ship gate; off by default).
 */
suspend fun checkMessage(message: String, models: ModelAdapters, opts: CheckOptions = CheckOptions()): CheckOutput {
    val out = checkMessageStages(message, models, opts)
    return out.copy(result = applyLearned(out.result, learnedCheck(message), opts.learnedBlend ?: LEARNED_SHIPS))
}

/**
 * Attaches the learned first check to a result and, only when [blend] is on (the ship gate passed), lets it raise a
 * stage-0 "safe" (source RULES) to "suspicious" ("Check first"). Never makes "scam", never lowers a verdict, never
 * touches a model verdict. `reason` keeps the rules' own value; `learned.used` says it was lifted.
 */
fun applyLearned(result: CheckResult, l: LearnedResult, blend: Boolean, threshold: Double = LEARNED_THRESHOLD): CheckResult {
    fun r4(x: Double) = jsRound(x * 10000) / 10000.0
    val flagged = l.score >= threshold
    val lift = blend && result.source == Source.RULES && blendLearned(result.verdict, l.score, true, threshold).used
    val learned = LearnedInfo(r4(l.score), threshold, flagged, lift, l.top.map { it.copy(weight = r4(it.weight)) })
    if (!lift) return result.copy(learned = learned)
    return result.copy(
        verdict = Verdict.SUSPICIOUS, category = ScamCategory.OTHER, confidence = 0.5, redFlags = emptyList(),
        advice = nextStepFor(Verdict.SUSPICIOUS, ScamCategory.OTHER) ?: "Check with the sender another way before you reply.",
        learned = learned,
    )
}

private suspend fun checkMessageStages(message: String, models: ModelAdapters, opts: CheckOptions): CheckOutput {
    val now = clock(opts)
    val t0 = now()
    val h = analyzeHeuristics(message, opts.extraKeywords)

    // Plain chat, or only reassuring signs ("paid you back", a google.com/maps link) that calibration turns into
    // "safe" whatever any model says: no model call (TS Phase 8; same verdict, no wait, nothing sent).
    if (!h.needsModel || !modelCanChangeVerdict(h)) {
        return CheckOutput(
            names = emptyList(),
            result = CheckResult(
                verdict = Verdict.SAFE, confidence = 0.9, category = ScamCategory.NONE, redFlags = emptyList(),
                advice = "Looks like a normal message.", language = h.language, source = Source.RULES,
                latencyMs = jsRound(now() - t0), signals = h.signals, stage = 0, reason = RulesReason.ORDINARY,
            ),
        )
    }

    var text: String? = null
    var ranOnDevice = false
    var sentToCloud: String? = null
    var map: Map<String, String>? = null
    val extra = opts.extraNames.filter { it.jsTrim().length >= 2 }.map { it.jsTrim() }
    val detected = detectNames(message)
    val available = models.isOnDeviceAvailable()
    fun rulesOnly(reason: RulesReason) = CheckOutput(names = detected, result = rulesOnlyVerdict(h, jsRound(now() - t0)).copy(reason = reason))

    var timedOut = false
    if (available) {
        // Raw text only ever goes to the ONLY_ON_DEVICE adapter. One retry after a short pause; never more.
        val prompt = verdictPrompt(message, h.signals)
        var attempt = 0
        var untrusted = false
        while (attempt < 2 && text == null && !timedOut && !untrusted) {
            if (attempt > 0) delay(maxOf(0L, opts.onDeviceRetryDelayMs))
            try {
                val res = if (opts.onDeviceTimeoutMs > 0) withTimeoutOrNull(opts.onDeviceTimeoutMs) { models.runOnDevice(prompt, SchemaRef.VERDICT) }
                else models.runOnDevice(prompt, SchemaRef.VERDICT)
                if (res == null) {
                    timedOut = true
                } else if (res.source != InferenceSourceTag.ON_DEVICE) {
                    // Android guard: the answer did not come from the device. Never use it, never retry raw text.
                    untrusted = true
                } else {
                    text = res.text
                    ranOnDevice = true
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                text = null // failed twice: fall through to the masked hybrid path
            }
            attempt++
        }
        // After a timeout we don't silently go to the cloud: rules-only, unless the app opted in.
        if (timedOut && !opts.cloudAfterTimeout) return rulesOnly(RulesReason.MODEL_TIMEOUT)
    }

    if (text == null) {
        val gate = cloudGate(opts)
        if (gate != Gate.OK) {
            // Can't check privately and the cloud isn't allowed: rules-only verdict.
            return rulesOnly(
                if (available) (if (timedOut) RulesReason.MODEL_TIMEOUT else RulesReason.MODEL_ERROR)
                else if (gate == Gate.DISABLED) RulesReason.ON_DEVICE_UNAVAILABLE else RulesReason.CLOUD_NOT_ALLOWED,
            )
        }
        // PREFER_ON_DEVICE may run in the cloud: mask first (privacy invariant).
        val r = maskText(message, detected, extra)
        if (containsPii(r.masked, r.map)) throw PrivacyViolation("Masking failed; refusing to send to the cloud.")
        sentToCloud = r.masked
        map = r.map
        try {
            val res = models.runHybrid(verdictPrompt(r.masked, h.signals), SchemaRef.VERDICT)
            text = res.text
            ranOnDevice = res.ranOnDevice
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            return rulesOnly(RulesReason.MODEL_ERROR)
        }
    }

    val raw = try { parseJson(text).obj() } catch (_: Exception) { return rulesOnly(RulesReason.MODEL_ERROR) }
    val c = calibrateVerdict(normalizeVerdict(raw, message, map), h)
    val v = if (c.verdict == Verdict.SAFE) c else c.copy(redFlags = reconcileFlags(c.redFlags, h, message))
    // On the masked path the model never saw real names (only placeholders), so don't trust its list.
    val names = if (map != null) detected else mergeNames(namesInMessage(v.names, message), detected)

    return CheckOutput(
        names = names,
        result = CheckResult(
            verdict = v.verdict, confidence = v.confidence, category = v.category, redFlags = v.redFlags, advice = v.advice,
            language = reconcileLanguage(v.language, h), source = if (ranOnDevice) Source.ON_DEVICE else Source.CLOUD,
            latencyMs = jsRound(now() - t0), signals = h.signals, stage = 1,
            sentToCloud = if (ranOnDevice) null else sentToCloud, calibrated = v.calibrated,
        ),
    )
}

/**
 * False when no model answer can change the verdict, so stage 1 is skipped: stage 0 found no warning sign and no
 * Remote Config keyword, only reassurance and/or harmless links (calibrateVerdict would turn any model verdict into
 * "safe"). Urdu-script text always goes to the model (its language escalation needs an on-device result).
 */
fun modelCanChangeVerdict(h: HeuristicResult): Boolean {
    if (h.language == Language.URDU) return true
    if (h.signals.any { it.startsWith("keyword:") || it !in NOT_WARNING_SIGNALS }) return true
    return !("low_risk_link" in h.signals || "reassurance" in h.signals)
}

/** May this call use a model that can run in the cloud? */
fun cloudGate(opts: CheckOptions = CheckOptions()): Gate {
    if (opts.cloudEscalationEnabled == false) return Gate.DISABLED
    if (opts.askBeforeCloud && !opts.userConfirmed) return Gate.NEEDS_CONFIRMATION
    return Gate.OK
}

/** Should we automatically ask the cloud for a second opinion? */
fun shouldEscalate(r: CheckResult, opts: CheckOptions = CheckOptions()): Boolean {
    // Automatic escalation never happens when the user wants to be asked.
    if (opts.cloudEscalationEnabled == false || opts.askBeforeCloud) return false
    if (r.source != Source.ON_DEVICE) return false
    // Language escalation only for Urdu script (stage 0 decides).
    if (r.language == Language.URDU) return true
    return r.verdict != Verdict.SAFE && r.confidence < (opts.escalationThreshold ?: 0.6)
}

/** Stage 2: cloud second opinion. Masks on the phone, sends only placeholders, unmasks the answer locally. */
suspend fun secondOpinion(message: String, first: CheckResult, names: List<String>, models: ModelAdapters, opts: CheckOptions = CheckOptions()): SecondOpinion {
    val gate = cloudGate(opts)
    if (gate != Gate.OK) throw CloudDisabled(gate)
    val now = clock(opts)
    val t0 = now()
    val r = maskText(message, names, opts.extraNames)
    if (containsPii(r.masked, r.map)) throw PrivacyViolation("Masking failed; refusing to send to the cloud.")
    val res = models.runCloud(secondOpinionPrompt(r.masked, first.verdict.wire, first.category.wire, opts.replyLang), SchemaRef.SECOND_OPINION)
    val raw = parseJson(res.text).obj()
    val v = normalizeVerdict(JsonObject(raw.filterKeys { it == "verdict" || it == "confidence" || it == "category" }), message)
    val steps = raw.strings("steps")
    val reportTo = raw.strings("reportTo")
    // Unmask on the phone, then drop contact details the model added that weren't in the user's message.
    var text = UrduReplyFields(
        title = stripUnverifiedContacts(unmask(raw.str("title") ?: "", r.map), message).ifEmpty { "Here’s what we found." },
        explanation = stripUnverifiedContacts(unmask(raw.str("explanation") ?: "", r.map), message),
        steps = stripUnverifiedList(steps.map { unmask(it, r.map) }, message).take(5),
        reportTo = reportToOrGeneric(stripUnverifiedList(reportTo.map { unmask(it, r.map) }, message).take(3), reportTo.size),
    )
    // Urdu reader: never Roman Urdu, English or an internal id (real-world QA 2026-11-30, UrduReply.kt).
    if (opts.replyLang == UiLang.UR) text = guardUrduReply(text, v.verdict, v.category, r.map.values.toList())
    return SecondOpinion(
        verdict = v.verdict,
        confidence = v.confidence,
        category = v.category,
        title = text.title,
        explanation = text.explanation,
        steps = text.steps,
        reportTo = text.reportTo,
        maskedPayload = r.masked,
        stage = 2,
        latencyMs = jsRound(now() - t0),
    )
}

/** Below this model confidence, a verdict without any rule evidence is calibrated down one step (inclusive). */
const val CALIBRATION_MAX_CONFIDENCE = 0.8

/** Stage-0 money demands that, together with a scam-looking link, make a "scam" whatever the model says. */
val FLOOR_MONEY_SIGNALS: List<String> = listOf("upfront_fee", "fee_to_release", "money_request", "money_to_number")
/** Link signs that count for the floor (a plain link doesn't). */
val FLOOR_LINK_SIGNALS: List<String> = listOf("suspicious_domain", "lookalike_domain")
/** Asks for a secret (PIN, code, password, CNIC). */
val FLOOR_SECRET_SIGNALS: List<String> = listOf("credential_ask", "whatsapp_code", "cnic_ask")
/** What makes a secret ask a scam for the floor. */
val FLOOR_SECRET_PARTNERS: List<String> = listOf("suspicious_domain", "lookalike_domain", "threat_block")
/** A step down from calibration is at most this sure ("Fairly sure"). */
const val CALIBRATED_MAX_CONFIDENCE = 0.7

/** Signals a genuine code notice always carries (asks nothing of you). */
private val NOTICE_WORDS = listOf("credential_ask", "verify_update", "urgency", "impersonate_official")

/** True when stage 0 alone has enough hard evidence that a model "suspicious" stays "scam". */
fun hasRuleFloor(signals: List<String>): Boolean {
    fun has(list: List<String>) = signals.any { it in list }
    if (has(FLOOR_MONEY_SIGNALS) && has(FLOOR_LINK_SIGNALS)) return true
    return has(FLOOR_SECRET_SIGNALS) && has(FLOOR_SECRET_PARTNERS) && "safety_notice" !in signals
}

/** Combine the model's verdict with stage-0 evidence (small models over-flag ordinary chat). See core.md. */
fun calibrateVerdict(v: NormalizedVerdict, h: HeuristicResult): NormalizedVerdict {
    if (v.verdict == Verdict.SAFE) return v // never upgrade a "safe"
    val lowered = minOf(v.confidence, CALIBRATED_MAX_CONFIDENCE)
    fun toSafe(reason: CalibrationReason) = v.copy(verdict = Verdict.SAFE, category = ScamCategory.NONE, redFlags = emptyList(), confidence = lowered,
        advice = "Looks like a normal message.", calibrated = Calibration(v.verdict, Verdict.SAFE, reason))
    fun toSuspicious(reason: CalibrationReason) = v.copy(verdict = Verdict.SUSPICIOUS, confidence = lowered, calibrated = Calibration(v.verdict, Verdict.SUSPICIOUS, reason))
    // Weak signs only (urgency, a bank or app word, a bare "OTP" mention...) or none at all: never a warning, whatever
    // the model says. Real WhatsApp false alarm 2026-11-30: "Sir ka abhi reply aya come at 2" got "Check first".
    if (!h.risk && h.signals.none { it.startsWith("keyword:") }) {
        // Keep the more specific reason when there is one (a harmless link, money that already moved, a code notice).
        val reason = if ("low_risk_link" in h.signals) CalibrationReason.LOW_RISK_LINK else if ("reassurance" in h.signals) CalibrationReason.REASSURANCE
            else if ("safety_notice" in h.signals) CalibrationReason.SAFETY_NOTICE else CalibrationReason.WEAK_ONLY
        return toSafe(reason)
    }
    val risky = h.signals.filter { it !in NOT_WARNING_SIGNALS }
    val keyword = h.signals.any { it.startsWith("keyword:") }

    // Floor: a fee / money demand AND a scam-looking link; or a secret ask with a scam-looking link or a block threat.
    if (v.verdict == Verdict.SUSPICIOUS && hasRuleFloor(h.signals)) {
        val category = if (v.category == ScamCategory.NONE || v.category == ScamCategory.OTHER) guessCategory(h.signals) else v.category
        val confidence = maxOf(v.confidence, minOf(0.85, 0.4 + h.score / 2)) // rulesVerdict's confidence
        return v.copy(verdict = Verdict.SCAM, category = category, confidence = confidence, calibrated = Calibration(Verdict.SUSPICIOUS, Verdict.SCAM, CalibrationReason.RULE_FLOOR))
    }

    // Harmless links only and no other warning sign.
    if ("low_risk_link" in h.signals && risky.isEmpty() && !keyword) return toSafe(CalibrationReason.LOW_RISK_LINK)

    // A. Reassurance: money already moved and nothing is asked.
    if ("reassurance" in h.signals) {
        if (risky.isEmpty() && !keyword) return toSafe(CalibrationReason.REASSURANCE)
        if (v.verdict == Verdict.SCAM) return toSuspicious(CalibrationReason.REASSURANCE)
    }

    // B. A genuine "never share this code" notice is never a "scam".
    if ("safety_notice" in h.signals) {
        val other = risky.filter { it !in NOTICE_WORDS }
        if (v.verdict == Verdict.SUSPICIOUS && other.isEmpty() && !keyword) return toSafe(CalibrationReason.SAFETY_NOTICE)
        if (v.verdict == Verdict.SCAM) return toSuspicious(CalibrationReason.SAFETY_NOTICE)
    }

    // C. A "scam" needs hard evidence.
    if (v.verdict == Verdict.SCAM && risky.none { it in HARD_EVIDENCE } && !keyword) return toSuspicious(CalibrationReason.WEAK_EVIDENCE)

    // D. No rule evidence at all and the model isn't very sure: one step down.
    if (v.confidence > CALIBRATION_MAX_CONFIDENCE) return v
    if (h.script != "latin" && h.signals.isNotEmpty()) return v
    if (h.score >= RuleThresholds.SUSPICIOUS || risky.any { it in STRONG_SIGNALS } || keyword) return v
    return if (v.verdict == Verdict.SUSPICIOUS) toSafe(CalibrationReason.NO_RULE_EVIDENCE) else toSuspicious(CalibrationReason.NO_RULE_EVIDENCE)
}

/** If the model suggested places to report but all had to be removed, fall back to generic wording. */
private fun reportToOrGeneric(clean: List<String>, rawCount: Int): List<String> =
    if (clean.isNotEmpty() || rawCount == 0) clean else GENERIC_REPORT_TO

/** Final language: stage 0 is the authority on the script. */
fun reconcileLanguage(model: Language, h: HeuristicResult): Language {
    if (h.language == Language.URDU) return Language.URDU
    if (model == Language.EN || model == Language.ROMAN_URDU) return model
    return h.language
}

/** Rules-only result, used when no model may run privately and the cloud is not allowed. */
fun rulesOnlyVerdict(h: HeuristicResult, latencyMs: Long): CheckResult {
    val rv = rulesVerdict(h)
    // Underline the rules' own warning signs (exact substrings of the message) with plain reasons.
    val redFlags = if (rv.verdict == Verdict.SAFE) emptyList() else h.matches.map { RedFlag(it.quote, signalLabel(it.signal)) }
    return CheckResult(
        verdict = rv.verdict, confidence = rv.confidence, category = rv.category, redFlags = redFlags,
        // One plain next step that matches the kind of scam.
        advice = nextStepFor(rv.verdict, rv.category) ?: "No obvious warning signs.",
        language = h.language, source = Source.RULES, latencyMs = latencyMs, signals = h.signals, stage = 0,
    )
}
