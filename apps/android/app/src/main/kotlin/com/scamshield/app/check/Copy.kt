package com.scamshield.app.check

import com.scamshield.app.i18n.tr
import com.scamshield.app.i18n.trIn
import com.scamshield.app.i18n.AppLang
import com.scamshield.app.i18n.L
import com.scamshield.core.CheckResult
import com.scamshield.core.UiLang
import com.scamshield.core.DEFAULT_NEXT_STEP
import com.scamshield.core.PiiKind
import com.scamshield.core.ScamCategory
import com.scamshield.core.Verdict
import com.scamshield.core.nextStepFor

// Phone copy. Same wording as the web app (apps/web/src/lib/verdictLabels.ts, CheckPage, ExplainPage) with
// "laptop" -> "phone". Plain English, sentence case, written for a worried parent. No invented facts.

object Copy {
    const val MAX_CHARS = 4000
    const val COUNTER_FROM = 3500

    val LABEL: String get() = tr("check.label")
    val HINT: String get() = tr("check.hint")
    val PLACEHOLDER: String get() = tr("check.placeholder")
    val CHECK: String get() = tr("check.check")
    val PASTE: String get() = tr("check.paste")
    val PASTE_FIRST: String get() = tr("check.pasteFirst")
    val TOO_LONG: String get() = tr("check.tooLong")
    val EMPTY_SLIP: String get() = tr("check.emptySlip")
    val CHECK_ANOTHER: String get() = tr("check.checkAnother")
    val EXPLAIN: String get() = tr("check.explain")
    val READ_OPINION: String get() = tr("check.readOpinion")
    val EXPLAIN_HINT: String get() = tr("check.explainHint")
    val ASK_CLOUD: String get() = tr("check.askCloud")
    /** QA7-P1-02: the quick check stands, and Gemini's masked second opinion is in. */
    val OPINION_DONE_TITLE: String get() = tr("check.opinionDoneTitle")
    val OPINION_READY_HINT: String get() = tr("check.opinionReadyHint")
    val STOP_WAITING: String get() = tr("check.stopWaiting")
    val NEEDS_INTERNET: String get() = tr("check.needsInternet")

    val PENDING_DEVICE: String get() = tr("check.pendingDevice")
    val PENDING_CLOUD: String get() = tr("check.pendingCloud")
    val PENDING_READY: String get() = tr("check.pendingReady")
    val SLOW_DEVICE: String get() = tr("check.slowDevice")
    val SLOW_CLOUD: String get() = tr("check.slowCloud")

    val QUICK_ONLY_TITLE: String get() = tr("check.quickOnlyTitle")
    val OFFLINE: String get() = tr("check.offline")
    val ASK_FIRST: String get() = tr("check.askFirst")
    val CLOUD_LIMIT: String get() = tr("check.cloudLimit")
    val CLOUD_BUSY: String get() = tr("check.cloudBusy")
    val CLOUD_DISABLED: String get() = tr("check.cloudDisabled")
    val TIMEOUT: String get() = tr("check.timeout")
    val CLOUD_ERROR: String get() = tr("check.cloudError")
    val DEVICE_ERROR: String get() = tr("check.deviceError")
    val STOPPED: String get() = tr("check.stopped")

    val ERR_TITLE: String get() = tr("check.errTitle")
    val ERR_BODY: String get() = tr("check.errBody")
    val PRIVACY_TITLE: String get() = tr("check.privacyTitle")
    val PRIVACY_BODY: String get() = tr("check.privacyBody")
    val TRY_AGAIN: String get() = tr("check.tryAgain")
    val SHOW_QUICK: String get() = tr("check.showQuick")

    val SAFE_LINE: String get() = tr("check.safeLine")
    val NOT_CHECKED: String get() = tr("check.notChecked")

    // Consent sheet
    val CONSENT_TITLE: String get() = tr("check.consentTitle")
    val CONSENT_BODY: String get() = tr("check.consentBody")
    val CONSENT_WOULD_SEND: String get() = tr("check.consentWouldSend")
    val CONSENT_SEND: String get() = tr("check.consentSend")
    val CONSENT_SEND_EXPLAIN: String get() = tr("check.consentSendExplain")
    val CONSENT_DONT: String get() = tr("check.consentDont")
    val CONSENT_RESIDUAL: String get() = tr("check.consentResidual")

    // Settings row
    val CONSENT_SETTING_LINE: String get() = tr("check.consentSettingLine")
    val CHANGE_SETTINGS: String get() = tr("check.changeSettings")
    val ASK_SETTING: String get() = tr("check.askSetting")
    val ASK_SETTING_HINT: String get() = tr("check.askSettingHint")

    // Explain
    val BACK: String get() = tr("check.back")
    val EXPLAIN_H1_SENT: String get() = tr("check.explainH1Sent")
    val EXPLAIN_H1_WOULD: String get() = tr("check.explainH1Would")
    val EXPLAIN_SUB_SENT: String get() = tr("check.explainSubSent")
    val EXPLAIN_SUB_WOULD: String get() = tr("check.explainSubWould")
    val STAYED: String get() = tr("check.stayed")
    val SENT: String get() = tr("check.sent")
    val WOULD_SEND: String get() = tr("check.wouldSend")
    val ARROW: String get() = tr("check.arrow")
    val ARROW_NOTHING: String get() = tr("check.arrowNothing")
    val ARROW_LINK: String get() = tr("check.arrowLink")
    val LEGEND_PII: String get() = tr("check.legendPii")
    val LEGEND_MASK: String get() = tr("check.legendMask")
    val OPINION_TAG: String get() = tr("check.opinionTag")
    val OPINION_LOADING: String get() = tr("check.opinionLoading")
    val OPINION_SLOW: String get() = tr("check.opinionSlow")
    val OPINION_NOT_SENT: String get() = tr("check.opinionNotSent")
    val OPINION_ASK: String get() = tr("check.opinionAsk")
    val OPINION_ERR_TITLE: String get() = tr("check.opinionErrTitle")
    val OPINION_ERR_BODY: String get() = tr("check.opinionErrBody")
    val OPINION_OFFLINE_TITLE: String get() = tr("check.opinionOfflineTitle")
    val OPINION_OFFLINE_BODY: String get() = tr("check.opinionOfflineBody")
    val OPINION_OFF_TITLE: String get() = tr("check.opinionOffTitle")
    val OPINION_OFF_BODY: String get() = tr("check.opinionOffBody")
    val OPINION_PRIVACY_TITLE: String get() = tr("check.opinionPrivacyTitle")
    val OPINION_PRIVACY_BODY: String get() = tr("check.opinionPrivacyBody")
    val NOTHING_SENT: String get() = tr("check.nothingSent")
    val REPORT_IT: String get() = tr("check.reportIt")
    val NO_MASK_FOOTER: String get() = tr("check.noMaskFooter")
    val LINK_ONLY_FOOTER: String get() = tr("check.linkOnlyFooter")
    val GETTING_OPINION: String get() = tr("check.gettingOpinion")

    // Incoming text messages (7c)
    val SMS_SETTING: String get() = tr("check.smsSetting")
    val SMS_SETTING_HINT: String get() = tr("check.smsSettingHint")
    val SMS_EXPLAIN_TITLE: String get() = tr("check.smsExplainTitle")
    val SMS_EXPLAIN: String get() = tr("check.smsExplain")
    val SMS_CONTINUE: String get() = tr("check.smsContinue")
    val SMS_NOT_NOW: String get() = tr("check.smsNotNow")
    val SMS_DENIED: String get() = tr("check.smsDenied")
    val SMS_OPEN_SETTINGS: String get() = tr("check.smsOpenSettings")
    val SMS_GONE: String get() = tr("check.smsGone")

    // Message notifications (7e)
    val NOTIF_SETTING: String get() = tr("check.notifSetting")
    val NOTIF_SETTING_HINT: String get() = tr("check.notifSettingHint")
    val NOTIF_EXPLAIN_TITLE: String get() = tr("check.notifExplainTitle")
    val NOTIF_READS_LEAD: String get() = tr("check.notifReadsLead")
    val NOTIF_READS: String get() = tr("check.notifReads")
    val NOTIF_STAYS_LEAD: String get() = tr("check.notifStaysLead")
    val NOTIF_STAYS: String get() = tr("check.notifStays")
    val NOTIF_OFF_LEAD: String get() = tr("check.notifOffLead")
    val NOTIF_OFF: String get() = tr("check.notifOff")
    val NOTIF_EXPLAIN_NEXT: String get() = tr("check.notifExplainNext")
    val NOTIF_CONTINUE: String get() = tr("check.notifContinue")
    val NOTIF_NOT_NOW: String get() = tr("check.notifNotNow")
    val NOTIF_ACCESS_MISSING: String get() = tr("check.notifAccessMissing")
    val NOTIF_CANNOT_WARN: String get() = tr("check.notifCannotWarn")
    val NOTIF_ACCESS_LEFT_ON: String get() = tr("check.notifAccessLeftOn")
    val NOTIF_OPEN_ACCESS: String get() = tr("check.notifOpenAccess")
    val NOTIF_OPEN_APP_SETTINGS: String get() = tr("check.notifOpenAppSettings")

    // Screenshots (7d)
    val SHOT_PICK: String get() = tr("check.shotPick")
    val SHOT_TITLE: String get() = tr("check.shotTitle")
    val SHOT_SUB_NANO: String get() = tr("check.shotSubNano")
    val SHOT_OCR_LINE: String get() = tr("check.shotOcrLine")
    val SHOT_OCR_LABEL: String get() = tr("check.shotOcrLabel")
    val SHOT_OCR_HINT: String get() = tr("check.shotOcrHint")
    val SHOT_PREPARING: String get() = tr("check.shotPreparing")
    val SHOT_READING: String get() = tr("check.shotReading")
    val SHOT_CHECKING: String get() = tr("check.shotChecking")
    val SHOT_SAFE_HEADING: String get() = tr("check.shotSafeHeading")
    val SHOT_DO_INSTEAD_LEAD: String get() = tr("check.shotDoInsteadLead")
    val SHOT_DO_INSTEAD: String get() = tr("check.shotDoInstead")
    val SHOT_NO_TEXT_TITLE: String get() = tr("check.shotNoTextTitle")
    val SHOT_NO_TEXT_BODY: String get() = tr("check.shotNoTextBody")
    val SHOT_BAD_TITLE: String get() = tr("check.shotBadTitle")
    val SHOT_BAD_BODY: String get() = tr("check.shotBadBody")
    val SHOT_ERR_TITLE: String get() = tr("check.shotErrTitle")
    val SHOT_ERR_BODY: String get() = tr("check.shotErrBody")
    val SHOT_TIMEOUT_TITLE: String get() = tr("check.shotTimeoutTitle")
    val SHOT_TIMEOUT_BODY: String get() = tr("check.shotTimeoutBody")
    val SHOT_READ_WORDS: String get() = tr("check.shotReadWords")
    val SHOT_TYPE: String get() = tr("check.shotType")
    val SHOT_ANOTHER: String get() = tr("check.shotAnother")
    val SHOT_BACK: String get() = tr("check.shotBack")
    val SHARE_UNSUPPORTED: String get() = tr("check.shareUnsupported")
    /** core SCREENSHOT_FALLBACK_ADVICE, in the UI language. */
    val SHOT_FALLBACK_ADVICE: String get() = tr("check.shotFallbackAdvice")
    /** com.scamshield.app.history.NOT_KEPT (the stored marker), in the UI language. */
    val NOT_KEPT: String get() = tr("history.notKept")

    val QUICK_TITLE: Map<Verdict, String> get() = mapOf(
        Verdict.SCAM to tr("check.quickTitle.scam"),
        Verdict.SUSPICIOUS to tr("check.quickTitle.suspicious"),
        Verdict.SAFE to tr("check.quickTitle.safe"),
    )

    val STEPS_HEADING: Map<Verdict, String> get() = mapOf(Verdict.SCAM to tr("check.stepsHeading.act"), Verdict.SUSPICIOUS to tr("check.stepsHeading.act"), Verdict.SAFE to tr("check.stepsHeading.safe"))
}

private val LINK_SIGNALS = setOf("has_link", "low_risk_link", "short_link", "suspicious_domain", "lookalike_domain")

/**
 * The slip's headline: exactly one plain, hand-written next step for scam / check-first results (web QA3-P1-03),
 * whatever stage answered. A details request with no link is filed under "fake website" by the rules, where
 * "don't open the link" would be wrong. Safe results keep their own short line.
 */
fun headlineFor(r: CheckResult, lang: UiLang = AppLang.current): String {
    if (r.verdict == Verdict.SAFE) return safeAdvice(r.advice, lang)
    val hasLink = r.signals.any { it in LINK_SIGNALS }
    val labels = com.scamshield.core.labelsFor(lang)
    if (r.category == ScamCategory.PHISHING_LINK && !hasLink) return labels.defaultNextStep(r.verdict) ?: r.advice
    return labels.nextStepFor(r.verdict, r.category) ?: r.advice
}

/**
 * Core's own fixed "safe" sentences (router.ts / Router.kt), shown in the UI language. A model's own advice is shown as
 * it came back (model output is never translated).
 */
fun safeAdvice(advice: String, lang: UiLang = AppLang.current): String = when (advice) {
    "Looks like a normal message." -> trIn(lang, "check.safe.normal")
    "No action needed." -> trIn(lang, "check.safe.noAction")
    "No obvious warning signs." -> trIn(lang, "check.safe.noSigns")
    else -> advice
}

/** A "safe" that no model read must not get a green stamp (web QA2W-P1-01). */
fun notCheckedYet(r: CheckResult, quickOnly: Boolean): Boolean =
    r.source == com.scamshield.core.Source.RULES && r.verdict == Verdict.SAFE &&
        (quickOnly || (r.reason != null && r.reason != com.scamshield.core.RulesReason.ORDINARY))

private val KIND_WORD: Map<PiiKind, String> = mapOf(
    PiiKind.PERSON to "name", PiiKind.PHONE to "phone number", PiiKind.CNIC to "CNIC", PiiKind.ACCOUNT to "account number",
    PiiKind.CARD to "card number", PiiKind.EMAIL to "email address", PiiKind.IBAN to "IBAN", PiiKind.HIDDEN to "hidden word",
)

/** Explain footer, built only from what was really masked (web formatSwapFooter). Null when nothing was masked. */
fun formatSwapFooter(counts: Map<PiiKind, Int>): String? {
    val order = listOf(PiiKind.PERSON, PiiKind.PHONE, PiiKind.CNIC, PiiKind.ACCOUNT, PiiKind.CARD, PiiKind.EMAIL, PiiKind.IBAN)
    val parts = mutableListOf<String>()
    var total = 0
    for (k in order) {
        val n = counts[k] ?: 0
        if (n == 0) continue
        total += n
        val word = KIND_WORD.getValue(k)
        parts.add("$n ${if (n == 1) word else "${word}s"}")
    }
    if (parts.isEmpty()) return null
    if (AppLang.current == UiLang.UR) {
        // Urdu: no plural endings on these nouns, "، " between items (web formatSwapFooter).
        val ur = order.mapNotNull { k -> counts[k]?.takeIf { it > 0 }?.let { n -> "$n ${tr("swap.kind.${k.name}")}" } }
        val urList = if (ur.size == 1) ur[0] else "${ur.dropLast(1).joinToString("، ")} ${tr("swap.and")} ${ur.last()}"
        return tr("swap.footer", "list" to urList)
    }
    val list = if (parts.size == 1) parts[0] else "${parts.dropLast(1).joinToString(", ")} and ${parts.last()}"
    return "$list ${if (total == 1) "was" else "were"} swapped back in on your phone. Gemini only ever saw placeholders."
}

private val REPORT_PTA: String get() = tr("check.reportPta")
private val REPORT_BANK: String get() = tr("check.reportBank")
private val REPORT_BLOCK: String get() = tr("check.reportBlock")

/** "Report it" rows: hand-written and generic per category (web QA4-P2-05). The model's reportTo is not shown. */
fun reportStepsFor(category: ScamCategory): List<String> = when (category) {
    ScamCategory.ACCOUNT_BLOCKED, ScamCategory.PHISHING_LINK -> listOf(REPORT_BANK, REPORT_PTA)
    ScamCategory.FAKE_PRIZE -> listOf(REPORT_PTA, tr("report.stepPrize"))
    ScamCategory.FAMILY_EMERGENCY -> listOf(REPORT_PTA, tr("report.stepFamily"))
    ScamCategory.FAKE_PAYMENT -> listOf(tr("report.stepMarketplace"), REPORT_PTA)
    ScamCategory.FAKE_JOB -> listOf(tr("report.stepAdvert"), REPORT_PTA)
    else -> listOf(REPORT_PTA, REPORT_BLOCK)
}

/** UTF-8 byte length (what "bytes sent" means). */
fun utf8Bytes(s: String): Int = s.toByteArray(Charsets.UTF_8).size

/** Straight apostrophes and quotes from a model or a fixture, made typographic for display. */
fun curly(s: String): String = s.replace(Regex("""(\w)'(\w)"""), "$1’$2").replace(Regex("""(^|[\s(])'"""), "$1‘").replace("'", "’")
