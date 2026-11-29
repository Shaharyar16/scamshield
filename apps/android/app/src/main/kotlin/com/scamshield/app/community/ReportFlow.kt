package com.scamshield.app.community

import com.scamshield.app.check.ErrorLog
import com.scamshield.app.history.CheckOrigin
import com.scamshield.core.Language
import com.scamshield.core.PrivacyViolation
import com.scamshield.core.REPORT_MAX
import com.scamshield.core.ReportFieldsResult
import com.scamshield.core.ReportFields
import com.scamshield.core.ReportSite
import com.scamshield.core.ScamCategory
import com.scamshield.core.analyzeHeuristics
import com.scamshield.core.buildReport
import com.scamshield.core.containsPii
import com.scamshield.core.looksMaskedForUpload
import com.scamshield.core.redact
import com.scamshield.core.residualNameRisk
import com.scamshield.core.toReportFields
import com.scamshield.core.truncateMasked
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.security.MessageDigest

// Report flow (docs/features/report-flow.md), pure part. The user sees exactly what will be written, masked on the
// phone by core buildReport; "Share this report" is the only thing that writes, and only after the same checks as the
// Firestore rules (core toReportFields / looksMaskedForUpload) plus containsPii pass.

enum class ReportWriteError { OFFLINE, DENIED, NOT_SIGNED_IN, ERROR }

sealed interface ReportWriteResult {
    data class Ok(val id: String) : ReportWriteResult
    data class Failed(val error: ReportWriteError) : ReportWriteResult
}

interface ReportWriter {
    suspend fun write(fields: ReportFields): ReportWriteResult
}

interface ReportedHashes {
    fun contains(hash: String): Boolean
    fun add(hash: String)
}

/** What is being reported. [Live] holds the raw text in memory (masked here); [Past] is a History row (already masked). */
sealed interface ReportSource {
    val origin: CheckOrigin
    data class Live(val text: String, val names: List<String>, val hidden: List<String>, val category: ScamCategory, val language: Language, override val origin: CheckOrigin) : ReportSource
    data class Past(val recordId: String, val maskedText: String, val category: ScamCategory, override val origin: CheckOrigin) : ReportSource
}

enum class ReportStage { CLOSED, SHARING_OFF, PREVIEW, REFUSED, SUCCESS, ALREADY }

data class ReportUi(
    val stage: ReportStage = ReportStage.CLOSED,
    /** Byte-for-byte what will be written. */
    val masked: String = "",
    val truncated: Boolean = false,
    /** It would fail the rules (7+ digits or an email): "Share" stays disabled. */
    val hasLongNumber: Boolean = false,
    val residual: List<String> = emptyList(),
    val category: ScamCategory = ScamCategory.OTHER,
    val language: Language = Language.OTHER,
    val site: ReportSite? = null,
    /** SMS: "Where you got it" is set automatically (no chips). */
    val siteFixed: Boolean = false,
    val hideField: String = "",
    val sending: Boolean = false,
    val error: ReportWriteError? = null,
    val online: Boolean = true,
) {
    val open: Boolean get() = stage != ReportStage.CLOSED
    val canShare: Boolean get() = stage == ReportStage.PREVIEW && !sending && !hasLongNumber && site != null && online && masked.isNotEmpty()
}

object ReportCopy {
    const val BUTTON = "Report this scam"
    const val BUTTON_MESSAGE = "Report this message"
    /** As on the web (reportLabel): "Report this scam" for a scam only; a "check first" message is "Report this message". */
    fun buttonFor(verdict: com.scamshield.core.Verdict) = if (verdict == com.scamshield.core.Verdict.SCAM) BUTTON else BUTTON_MESSAGE
    const val OFF_TITLE = "Sharing reports is turned off."
    const val OFF_BODY = "To share it, open Privacy and turn on “Share masked scam reports with the community”. You’ll still see the masked copy before anything is shared. Nothing has been shared."
    const val OPEN_PRIVACY = "Open privacy settings"
    const val CLOSE = "Close"
    const val TITLE = "Check what will be shared"
    const val CAPTION = "This is all that will be shared"
    const val LEGEND = "Blue boxes hide names, numbers and accounts. Links keep only the website name."
    const val KIND = "Kind of scam"
    const val WHERE = "Where you got it"
    const val LANGUAGE = "Language"
    const val NEVER = "Your name, number and account are never included. Nobody can see who reported it."
    const val HIDE_LABEL = "Anything else to hide?"
    const val HIDE_PLACEHOLDER = "Type a name or word"
    const val HIDE_BUTTON = "Hide it"
    const val TOO_LONG = "Long messages are shortened to the first part."
    const val LONG_NUMBER = "This still has a long number in it. Type it into “Anything else to hide?” first."
    const val SHARE = "Share this report"
    const val SHARING = "Sharing…"
    const val DONT = "Don’t share"
    const val SUCCESS_TITLE = "Thank you. Your report is shared."
    const val SUCCESS_BODY = "It will appear on Scams this week with the details hidden."
    const val SEE_BOARD = "See scams this week"
    const val DONE = "Done"
    const val ALREADY = "You’ve already shared this one. Thank you."
    const val OFFLINE = "You’re offline. Connect to the internet to share this report."
    const val DENIED = "We couldn’t share this because it may still contain private details. Hide any names or numbers and try again."
    const val NOT_SIGNED_IN = "We couldn’t connect to ScamShield right now. Try again in a minute."
    const val ERROR = "Something went wrong while sharing. Nothing was shared. Try again."
    const val TRY_AGAIN = "Try again"
    const val REFUSED = "We couldn’t prepare a safe copy of this message, so it can’t be shared. Nothing has been shared."
    const val PICK_WHERE = "Choose where you got it to share the report."

    fun error(e: ReportWriteError) = when (e) {
        ReportWriteError.OFFLINE -> OFFLINE
        ReportWriteError.DENIED -> DENIED
        ReportWriteError.NOT_SIGNED_IN -> NOT_SIGNED_IN
        ReportWriteError.ERROR -> ERROR
    }
}

/** "Where you got it" chips (web wording). */
val REPORT_SITE_CHIPS: List<Pair<ReportSite, String>> = listOf(
    ReportSite.WHATSAPP to "WhatsApp", ReportSite.SMS to "SMS", ReportSite.GMAIL to "Email", ReportSite.WEB to "A website", ReportSite.OTHER to "Somewhere else",
)

/**
 * Origin -> reports.site (rules allow whatsapp | gmail | sms | web | other). Android decision: a text message is
 * "sms", set automatically. A message typed, shared, read from a screenshot or from another app's notification can
 * have come from anywhere, so the user picks it from the same chips as the web (nothing preselected).
 */
fun reportSiteFor(origin: CheckOrigin): ReportSite? = if (origin == CheckOrigin.SMS) ReportSite.SMS else null

fun sha256Hex(s: String): String = MessageDigest.getInstance("SHA-256").digest(s.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }

/**
 * The last check before a write: the text passes the rules' own test (no 7+ digit run even split by spaces, dots or
 * dashes, no email), no known value from [map] is in it, and the redactor finds no number, account, card, CNIC or
 * email left in it.
 */
fun safeToUpload(masked: String, map: Map<String, String>): Boolean {
    if (!looksMaskedForUpload(masked, REPORT_MAX)) return false
    if (containsPii(masked, map)) return false
    return redact(masked).map.keys.none { !it.startsWith("[PERSON_") && !it.startsWith("[HIDDEN_") }
}

private val PERSON_N = Regex("""\[PERSON_(\d+)]""")

/** "Anything else to hide?" on an already-masked History row: the word becomes the next [PERSON_n] box. */
fun hideInMasked(masked: String, word: String): String {
    val w = word.trim()
    if (w.length < 2) return masked
    val next = (PERSON_N.findAll(masked).maxOfOrNull { it.groupValues[1].toInt() } ?: 0) + 1
    val re = Regex("""(?<![\p{L}\p{N}\[_])${Regex.escape(w)}(?![\p{L}\p{N}\]_])""", RegexOption.IGNORE_CASE)
    return if (re.containsMatchIn(masked)) masked.replace(re, "[PERSON_$next]") else masked
}

class ReportFlow(
    private val writer: ReportWriter,
    private val hashes: ReportedHashes,
    private val scope: CoroutineScope,
    private val online: () -> Boolean,
    private val shareReports: () -> Boolean,
    private val communityEnabled: () -> Boolean,
) {
    private val _ui = MutableStateFlow(ReportUi())
    val ui: StateFlow<ReportUi> = _ui.asStateFlow()
    private var source: ReportSource? = null
    private var map: Map<String, String> = emptyMap()

    /** "Report this scam". Nothing is written until "Share this report". */
    fun open(src: ReportSource) {
        if (!communityEnabled()) return
        // A sample message (7g2) is invented: it must never reach the community board.
        if (src.origin == CheckOrigin.SAMPLE) return
        source = src
        if (!shareReports()) return _ui.update { ReportUi(stage = ReportStage.SHARING_OFF) }
        val site = reportSiteFor(src.origin)
        _ui.value = ReportUi(site = site, siteFixed = site != null, online = online())
        rebuild()
    }

    private fun rebuild() {
        val src = source ?: return
        val draft = when (src) {
            is ReportSource.Live -> try {
                val d = buildReport(src.text, src.names, src.category, src.language, src.hidden)
                map = d.map
                Draft(d.maskedText, d.truncated, d.hasLongNumber, d.residualNames, d.category, d.language)
            } catch (e: PrivacyViolation) {
                ErrorLog.w(TAG, "Report refused: masking failed", e)
                null
            }
            is ReportSource.Past -> {
                map = emptyMap()
                val cut = truncateMasked(src.maskedText, REPORT_MAX)
                val lang = analyzeHeuristics(cut.text).language
                Draft(cut.text, cut.truncated, !looksMaskedForUpload(cut.text.ifEmpty { "x" }, REPORT_MAX), residualNameRisk(cut.text),
                    if (src.category == ScamCategory.NONE) ScamCategory.OTHER else src.category, lang)
            }
        }
        if (draft == null || draft.masked.isEmpty()) return _ui.update { it.copy(stage = ReportStage.REFUSED) }
        val unsafe = draft.hasLongNumber || !safeToUpload(draft.masked, map)
        _ui.update {
            it.copy(
                stage = ReportStage.PREVIEW, masked = draft.masked, truncated = draft.truncated, hasLongNumber = unsafe,
                residual = draft.residual, category = draft.category, language = draft.language, error = null, online = online(),
            )
        }
    }

    private data class Draft(val masked: String, val truncated: Boolean, val hasLongNumber: Boolean, val residual: List<String>, val category: ScamCategory, val language: Language)

    fun setHideField(v: String) = _ui.update { it.copy(hideField = v.take(60)) }

    /** "Hide it": re-masks the preview at once. */
    fun hide(word: String = _ui.value.hideField) {
        val w = word.trim()
        if (w.length < 2) return
        source = when (val src = source ?: return) {
            is ReportSource.Live -> src.copy(hidden = (src.hidden + w).distinct())
            is ReportSource.Past -> src.copy(maskedText = hideInMasked(src.maskedText, w))
        }
        _ui.update { it.copy(hideField = "") }
        rebuild()
    }

    fun setSite(site: ReportSite) = _ui.update { if (it.siteFixed) it else it.copy(site = site, error = null) }

    fun setOnline(o: Boolean) = _ui.update { it.copy(online = o, error = if (o && it.error == ReportWriteError.OFFLINE) null else it.error) }

    /** "Share this report": the same checks as the rules, plus containsPii, then exactly one write. */
    fun confirm() {
        val s = _ui.value
        if (s.stage != ReportStage.PREVIEW || s.sending) return
        if (source?.origin == CheckOrigin.SAMPLE) return close()
        if (!shareReports() || !communityEnabled()) return _ui.update { it.copy(stage = ReportStage.SHARING_OFF) }
        if (!online()) return _ui.update { it.copy(online = false, error = ReportWriteError.OFFLINE) }
        val site = s.site ?: return
        if (s.hasLongNumber || !safeToUpload(s.masked, map)) return _ui.update { it.copy(hasLongNumber = true) }
        val fields = when (val r = toReportFields(s.masked, s.category.wire, s.language.wire, site.wire)) {
            is ReportFieldsResult.Ok -> r.fields
            is ReportFieldsResult.Refused -> return _ui.update { it.copy(hasLongNumber = true) }
        }
        val hash = sha256Hex(fields.maskedText)
        if (hashes.contains(hash)) return _ui.update { it.copy(stage = ReportStage.ALREADY) }
        _ui.update { it.copy(sending = true, error = null) }
        scope.launch {
            val res = runCatching { writer.write(fields) }.getOrElse { ReportWriteResult.Failed(ReportWriteError.ERROR) }
            when (res) {
                is ReportWriteResult.Ok -> { hashes.add(hash); _ui.update { it.copy(sending = false, stage = ReportStage.SUCCESS) } }
                // permission-denied is not remembered: the user can hide more and try again.
                is ReportWriteResult.Failed -> _ui.update { it.copy(sending = false, error = res.error) }
            }
        }
    }

    fun close() {
        source = null
        map = emptyMap()
        _ui.value = ReportUi()
    }

    private companion object { const val TAG = "ScamShield.Report" }
}
