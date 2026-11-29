package com.scamshield.app.sms

import com.scamshield.app.i18n.tr
import com.scamshield.core.ScamCategory
import com.scamshield.core.Verdict
import com.scamshield.core.analyzeHeuristics
import com.scamshield.core.modelCanChangeVerdict
import com.scamshield.core.rulesVerdict

// Incoming SMS, in the background: ONLY stage 0 (core heuristics). Instant, no network, no model (Gemini Nano is
// foreground-only on Android). The full check runs when the user taps the warning and the app is open.
// Pure Kotlin (no android.*), so every fixture's decision is unit-tested.

/** A warning to show for one text message. Built from the category only: never from the message or the number. */
data class SmsWarning(val verdict: Verdict, val category: ScamCategory, val title: String, val text: String)

/** Lock-screen version of every warning (VISIBILITY_PRIVATE public version): no title detail, no message, no number. */
val SMS_PUBLIC_TITLE: String get() = tr("warn.publicTitle")

/** Notification channel name and description, as shown in the phone's settings. */
val SMS_CHANNEL_NAME: String get() = tr("warn.channelName")
val SMS_CHANNEL_DESCRIPTION: String get() = tr("warn.channelDescription")

private val TAP: String get() = " " + tr("warn.tap")

/** Kinds of scam with their own warning words (Strings: warn.<category>.scam / .check / .text). */
private val WARN_CATEGORIES: Set<ScamCategory> = setOf(
    ScamCategory.FAKE_PRIZE, ScamCategory.ACCOUNT_BLOCKED, ScamCategory.FAMILY_EMERGENCY, ScamCategory.COURIER_FEE,
    ScamCategory.FAKE_JOB, ScamCategory.FAKE_PAYMENT, ScamCategory.INVESTMENT, ScamCategory.PHISHING_LINK,
)

/**
 * Title and text for a warning. Never contains anything from the message itself. Plain words per kind of scam, for an
 * older relative; "check first" softens "looks like" to "may be".
 */
fun smsWarningCopy(verdict: Verdict, category: ScamCategory): Pair<String, String> {
    if (category in WARN_CATEGORIES) {
        val k = "warn.${category.wire}"
        return tr(if (verdict == Verdict.SCAM) "$k.scam" else "$k.check") to tr("$k.text") + TAP
    }
    val (title, text) = if (verdict == Verdict.SCAM) tr("warn.default.scam") to tr("warn.default.scamText") else tr("warn.default.check") to tr("warn.default.checkText")
    return title to text + TAP
}

/**
 * Stage 0 for one incoming text: the same quick look the check screen shows first (rulesVerdict, skipped for
 * ordinary chat). Scam or check-first -> a warning; ordinary messages -> null (no notification).
 */
fun triageSms(text: String, extraKeywords: List<String> = emptyList()): SmsWarning? {
    if (text.isBlank()) return null
    val h = analyzeHeuristics(text, extraKeywords)
    if (!h.needsModel || !modelCanChangeVerdict(h)) return null
    val rv = rulesVerdict(h)
    if (rv.verdict == Verdict.SAFE) return null
    val (title, body) = smsWarningCopy(rv.verdict, rv.category)
    return SmsWarning(rv.verdict, rv.category, title, body)
}

/**
 * A masked label for the sender, for the private (unlocked) notification only. Numbers show only their last two
 * digits; sender names are not repeated (they are easy to fake, and repeating "BISP" would lend it weight).
 */
fun maskedSenderLabel(sender: String?): String? {
    if (sender.isNullOrBlank()) return null
    val digits = sender.filter { it in '0'..'9' }
    return if (digits.length >= 4) tr("warn.fromNumber", "n" to digits.takeLast(2)) else tr("warn.fromNamed")
}
