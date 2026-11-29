package com.scamshield.app.check

import com.scamshield.core.CheckResult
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

    const val LABEL = "The message you got"
    const val HINT = "Paste or type the text of the message"
    const val PLACEHOLDER = "Paste the message here, for example: Your parcel is held at customs…"
    const val CHECK = "Check this message"
    const val PASTE = "Paste"
    const val PASTE_FIRST = "Paste a message first"
    const val TOO_LONG = "That’s a long message. We can check up to 4,000 characters. Paste the part that asks for money, codes or a link."
    const val EMPTY_SLIP = "Your result will appear here."
    const val CHECK_ANOTHER = "Check another message"
    const val EXPLAIN = "Explain in detail"
    const val READ_OPINION = "Read the second opinion"
    const val EXPLAIN_HINT = "“Explain in detail” asks Gemini in the cloud. Numbers and the names we recognise are masked first."
    const val ASK_CLOUD = "Check with Gemini in the cloud (masked)"
    /** QA7-P1-02: the quick check stands, and Gemini's masked second opinion is in. */
    const val OPINION_DONE_TITLE = "Gemini in the cloud has read the masked copy."
    const val OPINION_READY_HINT = "The second opinion came from Gemini in the cloud, masked."
    const val STOP_WAITING = "Stop waiting and keep the quick check"
    const val NEEDS_INTERNET = "Needs the internet"

    const val PENDING_DEVICE = "Reading it on this phone with Gemini Nano…"
    const val PENDING_CLOUD = "Masking names and numbers, then checking with Gemini in the cloud…"
    const val PENDING_READY = "Getting the check ready…"
    const val SLOW_DEVICE = "The first check after the phone starts can take a little while. Later checks are faster."
    const val SLOW_CLOUD = "Gemini in the cloud can take a little while to answer."

    const val QUICK_ONLY_TITLE = "This was a quick check only."
    const val OFFLINE = "You’re offline, so we could only do a quick check."
    const val ASK_FIRST = "We check with you before using the cloud. Gemini hasn’t read this yet."
    const val CLOUD_LIMIT = "Gemini in the cloud has hit its daily limit. The check on this phone still works."
    const val CLOUD_BUSY = "Gemini in the cloud is busy right now. The check on this phone still works. Please try again in a minute."
    const val CLOUD_DISABLED = "Cloud checks are switched off right now."
    const val TIMEOUT = "Gemini Nano took too long on this phone, so this is the quick check."
    const val CLOUD_ERROR = "We couldn’t reach Gemini in the cloud. Only masked text was sent."
    const val DEVICE_ERROR = "Gemini Nano couldn’t finish on this phone. Nothing was sent anywhere."
    const val STOPPED = "You stopped waiting, so this is the quick check."

    const val ERR_TITLE = "We couldn’t finish this check"
    const val ERR_BODY = "Something went wrong on this phone. Nothing was sent anywhere."
    const val PRIVACY_TITLE = "We stopped this check to protect your privacy"
    const val PRIVACY_BODY = "We couldn’t hide every name and number in this message, so we didn’t send it to the cloud. Nothing left your phone."
    const val TRY_AGAIN = "Try again"
    const val SHOW_QUICK = "Show the quick check"

    const val SAFE_LINE = "We didn’t find anything that looks like a scam."
    const val NOT_CHECKED = "Not checked yet. The quick check found no obvious warning signs."

    // Consent sheet
    const val CONSENT_TITLE = "Send a masked copy to Gemini?"
    const val CONSENT_BODY = "Your phone has replaced every number and the names it recognised with placeholders. Check for any name it missed. This is exactly what Gemini in the cloud would see:"
    const val CONSENT_WOULD_SEND = "Would be sent to Gemini"
    const val CONSENT_SEND = "Send the masked copy"
    const val CONSENT_SEND_EXPLAIN = "Send it and explain"
    const val CONSENT_DONT = "Don’t send"
    const val CONSENT_RESIDUAL = "These words might be names. Tap one to hide it too:"

    // Settings row
    const val CONSENT_SETTING_LINE = "You can turn this question off on the Privacy tab."
    const val CHANGE_SETTINGS = "Change this in Privacy"
    const val ASK_SETTING = "Ask before sending to the cloud"
    const val ASK_SETTING_HINT = "We show you the masked copy first. Nothing goes to the cloud until you tap Send."

    // Explain
    const val BACK = "Back to the verdict"
    const val EXPLAIN_H1_SENT = "What we sent for a second opinion"
    const val EXPLAIN_H1_WOULD = "What we’d send for a second opinion"
    const val EXPLAIN_SUB_SENT = "Your phone masked every number and the names it recognised before asking Gemini in the cloud."
    const val EXPLAIN_SUB_WOULD = "Your phone masks every number and the names it recognises before anything goes to Gemini in the cloud."
    const val STAYED = "Stayed on your phone"
    const val SENT = "Sent to Gemini (masked)"
    const val WOULD_SEND = "Would be sent to Gemini (masked)"
    const val ARROW = "Masked on your phone before sending"
    const val ARROW_NOTHING = "We found no names or numbers to hide"
    const val ARROW_LINK = "Only the link was shortened to its website name"
    const val LEGEND_PII = "never left your phone"
    const val LEGEND_MASK = "placeholder Gemini saw"
    const val OPINION_TAG = "Second opinion from Gemini"
    const val OPINION_LOADING = "Asking Gemini in the cloud. It only sees the blue placeholders."
    const val OPINION_SLOW = "This can take a few seconds the first time."
    const val OPINION_NOT_SENT = "Nothing has been sent yet."
    const val OPINION_ASK = "Ask Gemini with the masked copy"
    const val OPINION_ERR_TITLE = "We couldn’t get a second opinion"
    const val OPINION_ERR_BODY = "Only the masked text in the blue box was sent. Please try again in a moment."
    const val OPINION_OFFLINE_TITLE = "You’re offline"
    const val OPINION_OFFLINE_BODY = "A second opinion needs the internet. Nothing was sent. Your first result still stands."
    const val OPINION_OFF_TITLE = "Second opinions are switched off right now"
    const val OPINION_OFF_BODY = "Your first result still stands."
    const val OPINION_PRIVACY_TITLE = "We stopped to protect your privacy"
    const val OPINION_PRIVACY_BODY = "We couldn’t hide every name and number in this message, so nothing was sent."
    const val NOTHING_SENT = "Nothing was sent"
    const val REPORT_IT = "Report it"
    const val NO_MASK_FOOTER = "This message had no names or numbers, so it was sent as it is."
    const val LINK_ONLY_FOOTER = "Only the link was shortened to its website name. The message had no names or numbers to hide."
    const val GETTING_OPINION = "Getting a second opinion."

    // Incoming text messages (7c)
    const val SMS_SETTING = "Check incoming text messages"
    const val SMS_SETTING_HINT = "A quick check on this phone as each text arrives. We warn you about scams. Nothing is sent."
    const val SMS_EXPLAIN_TITLE = "Before you turn this on"
    const val SMS_EXPLAIN = "To do this, ScamShield needs to see new text messages and show you warnings. Your phone will ask you next. Messages are checked on this phone and are never sent."
    const val SMS_CONTINUE = "Continue"
    const val SMS_NOT_NOW = "Not now"
    const val SMS_DENIED = "ScamShield can’t check your text messages without these permissions. You can allow them in your phone’s settings."
    const val SMS_OPEN_SETTINGS = "Open phone settings"
    const val SMS_GONE = "That warning was already opened or is too old. Nothing was sent."

    // Message notifications (7e)
    const val NOTIF_SETTING = "Check message notifications (WhatsApp and others)"
    const val NOTIF_SETTING_HINT = "A quick check on this phone when a new message notification arrives. We warn you about scams. Nothing is sent."
    const val NOTIF_EXPLAIN_TITLE = "Before you turn this on"
    const val NOTIF_READS_LEAD = "What it reads:"
    const val NOTIF_READS = "the words of new message notifications from WhatsApp, WhatsApp Business, Messages, Samsung Messages, Telegram, Signal, Messenger and imo. Nothing from other apps, and not your old chats."
    const val NOTIF_STAYS_LEAD = "What stays on this phone:"
    const val NOTIF_STAYS = "everything. Each message is checked here and is not sent. Only if you open a warning and tap “Explain in detail” is a masked copy sent, with names and numbers hidden."
    const val NOTIF_OFF_LEAD = "How to stop it:"
    const val NOTIF_OFF = "turn this switch off. You can also remove ScamShield from “Notification access” at any time."
    const val NOTIF_EXPLAIN_NEXT = "Your phone will open “Notification access” next. Turn on ScamShield there, then come back."
    const val NOTIF_CONTINUE = "Open notification access"
    const val NOTIF_NOT_NOW = "Not now"
    const val NOTIF_ACCESS_MISSING = "Notification access is still off for ScamShield, so it can’t check your message notifications yet."
    const val NOTIF_CANNOT_WARN = "Notifications from ScamShield are blocked, so it can’t warn you. Allow them in your phone’s settings."
    const val NOTIF_ACCESS_LEFT_ON = "ScamShield isn’t reading any notifications. You can also remove it from “Notification access”."
    const val NOTIF_OPEN_ACCESS = "Open notification access"
    const val NOTIF_OPEN_APP_SETTINGS = "Open phone settings"

    // Screenshots (7d)
    const val SHOT_PICK = "Check a screenshot"
    const val SHOT_TITLE = "Check a payment screenshot"
    const val SHOT_SUB_NANO = "Gemini Nano looks at it on this phone. The picture is never uploaded."
    const val SHOT_OCR_LINE = "We read the words in your screenshot on this phone. The picture is never sent."
    const val SHOT_OCR_LABEL = "The words in your screenshot"
    const val SHOT_OCR_HINT = "Check the words we read. You can change them before you check."
    const val SHOT_PREPARING = "Opening the picture on this phone…"
    const val SHOT_READING = "Reading the words in your screenshot on this phone…"
    const val SHOT_CHECKING = "Looking for signs of editing on this phone…"
    const val SHOT_SAFE_HEADING = "We didn’t find signs of editing, but a screenshot is never proof of payment."
    const val SHOT_DO_INSTEAD_LEAD = "Do this instead:"
    const val SHOT_DO_INSTEAD = "open your own wallet or bank app and check your balance. A screenshot is never proof of payment."
    const val SHOT_NO_TEXT_TITLE = "We couldn’t find any words in this screenshot"
    const val SHOT_NO_TEXT_BODY = "Try a clearer screenshot, or type what the message says. Nothing was sent anywhere."
    const val SHOT_BAD_TITLE = "We couldn’t open that picture"
    const val SHOT_BAD_BODY = "Try another screenshot. Nothing was sent anywhere."
    const val SHOT_ERR_TITLE = "We couldn’t check this screenshot on this phone"
    const val SHOT_ERR_BODY = "Nothing was sent anywhere. Try again, or read the words in it instead."
    const val SHOT_TIMEOUT_TITLE = "Gemini Nano took too long on this phone"
    const val SHOT_TIMEOUT_BODY = "Nothing was sent anywhere. The first check after the phone starts is often the slowest, so trying again may be quicker."
    const val SHOT_READ_WORDS = "Read the words instead"
    const val SHOT_TYPE = "Type it instead"
    const val SHOT_ANOTHER = "Check another message"
    const val SHOT_BACK = "Back to checking messages"
    const val SHARE_UNSUPPORTED = "ScamShield can check text and pictures. That kind of file can’t be checked."

    val QUICK_TITLE: Map<Verdict, String> = mapOf(
        Verdict.SCAM to "This looks like a scam at first glance.",
        Verdict.SUSPICIOUS to "This has some warning signs.",
        Verdict.SAFE to "Nothing obvious at first glance.",
    )

    val STEPS_HEADING: Map<Verdict, String> = mapOf(Verdict.SCAM to "What to do now", Verdict.SUSPICIOUS to "What to do now", Verdict.SAFE to "Good to know")
}

private val LINK_SIGNALS = setOf("has_link", "low_risk_link", "short_link", "suspicious_domain", "lookalike_domain")

/**
 * The slip's headline: exactly one plain, hand-written next step for scam / check-first results (web QA3-P1-03),
 * whatever stage answered. A details request with no link is filed under "fake website" by the rules, where
 * "don't open the link" would be wrong. Safe results keep their own short line.
 */
fun headlineFor(r: CheckResult): String {
    if (r.verdict == Verdict.SAFE) return r.advice
    val hasLink = r.signals.any { it in LINK_SIGNALS }
    if (r.category == ScamCategory.PHISHING_LINK && !hasLink) return DEFAULT_NEXT_STEP[r.verdict] ?: r.advice
    return nextStepFor(r.verdict, r.category) ?: r.advice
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
    val list = if (parts.size == 1) parts[0] else "${parts.dropLast(1).joinToString(", ")} and ${parts.last()}"
    return "$list ${if (total == 1) "was" else "were"} swapped back in on your phone. Gemini only ever saw placeholders."
}

private const val REPORT_PTA = "Report the sender’s number to PTA if it came by SMS or WhatsApp."
private const val REPORT_BANK = "Call your bank or wallet on the helpline printed on your card."
private const val REPORT_BLOCK = "Block the sender."

/** "Report it" rows: hand-written and generic per category (web QA4-P2-05). The model's reportTo is not shown. */
fun reportStepsFor(category: ScamCategory): List<String> = when (category) {
    ScamCategory.ACCOUNT_BLOCKED, ScamCategory.PHISHING_LINK -> listOf(REPORT_BANK, REPORT_PTA)
    ScamCategory.FAKE_PRIZE -> listOf(REPORT_PTA, "If you shared a code or your CNIC, call your bank or wallet on the number printed on your card.")
    ScamCategory.FAMILY_EMERGENCY -> listOf(REPORT_PTA, "Tell your family about the message, so they don’t fall for it either.")
    ScamCategory.FAKE_PAYMENT -> listOf("Tell the marketplace or app where you listed the item.", REPORT_PTA)
    ScamCategory.FAKE_JOB -> listOf("Report the advert on the site or app where you saw it.", REPORT_PTA)
    else -> listOf(REPORT_PTA, REPORT_BLOCK)
}

/** UTF-8 byte length (what "bytes sent" means). */
fun utf8Bytes(s: String): Int = s.toByteArray(Charsets.UTF_8).size

/** Straight apostrophes and quotes from a model or a fixture, made typographic for display. */
fun curly(s: String): String = s.replace(Regex("""(\w)'(\w)"""), "$1’$2").replace(Regex("""(^|[\s(])'"""), "$1‘").replace("'", "’")
