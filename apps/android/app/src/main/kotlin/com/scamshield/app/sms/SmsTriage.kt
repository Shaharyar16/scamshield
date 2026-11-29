package com.scamshield.app.sms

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
const val SMS_PUBLIC_TITLE = "ScamShield found a message to check"

/** Notification channel name and description, as shown in the phone's settings. */
const val SMS_CHANNEL_NAME = "Scam warnings"
const val SMS_CHANNEL_DESCRIPTION = "Warnings about text messages that look like scams."

private const val TAP = " Tap to see why."

/** Plain words per kind of scam, for an older relative. Scam wording; "check first" softens "looks like" to "may be". */
private val SCAM_COPY: Map<ScamCategory, Pair<String, String>> = mapOf(
    ScamCategory.FAKE_PRIZE to ("This looks like a fake prize message" to "Don’t share any code or pay a fee."),
    ScamCategory.ACCOUNT_BLOCKED to ("This looks like a fake “account blocked” message" to "Don’t share your PIN or any code."),
    ScamCategory.FAMILY_EMERGENCY to ("This may be a fake family emergency" to "Call them on the number you already have before you send money."),
    ScamCategory.COURIER_FEE to ("This looks like a fake delivery fee message" to "Don’t pay the fee or open the link."),
    ScamCategory.FAKE_JOB to ("This looks like a fake job offer" to "Don’t pay any fee to start a job."),
    ScamCategory.FAKE_PAYMENT to ("This looks like a fake payment message" to "Check your own bank or wallet app before you send anything back."),
    ScamCategory.INVESTMENT to ("This looks like a risky money offer" to "Don’t send money for promised profits."),
    ScamCategory.PHISHING_LINK to ("This message has a link that may be fake" to "Don’t open the link or type in any details."),
)
private val SCAM_DEFAULT = "This message looks like a scam" to "Don’t reply, pay or share any code."
private val CHECK_FIRST_DEFAULT = "Check this message before you reply" to "Don’t send money or codes until you have checked."

/** Title and text for a warning. Never contains anything from the message itself. */
fun smsWarningCopy(verdict: Verdict, category: ScamCategory): Pair<String, String> {
    val known = SCAM_COPY[category]
    val (title, text) = when {
        known == null -> if (verdict == Verdict.SCAM) SCAM_DEFAULT else CHECK_FIRST_DEFAULT
        verdict == Verdict.SCAM -> known
        else -> known.first.replace("This looks like", "This may be") to known.second
    }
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
    return if (digits.length >= 4) "From a number ending in ${digits.takeLast(2)}" else "From a named sender"
}
