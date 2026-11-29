package com.scamshield.app.check

import com.scamshield.core.CheckResult
import com.scamshield.core.EditSignal
import com.scamshield.core.RedFlag
import com.scamshield.core.SCREENSHOT_FALLBACK_ADVICE
import com.scamshield.core.ScamCategory
import com.scamshield.core.Verdict
import com.scamshield.core.impossibleDateMatch
import com.scamshield.core.impossibleTimeMatch

// Android only (the web has no OCR path): words read from a screenshot on the phone, when Gemini Nano can't look
// at the picture. A payment screenshot is never proof of payment, so a "payment sent" screenshot always gets at
// least the amber "Check first" stamp, plus core's deterministic time/date checks (screenshot.ts) on the words.

private val MONEY = Regex("""(?i)(\b(rs|pkr|inr|usd)\.?\s?[0-9][0-9,.]*|\b[0-9][0-9,.]*\s?(rs|pkr|rupees?)\b|[$₨€£]\s?[0-9][0-9,.]*)""")
private val DONE = Regex("""(?i)\b(success(ful(ly)?)?|sent|received|paid|completed?|transferred|transfer|transaction|payment|deposited|credited)\b""")

/** The words look like a "payment sent" receipt: an amount and a word like "successful", "sent" or "transaction". */
fun looksLikePaymentReceipt(text: String): Boolean = MONEY.containsMatchIn(text) && DONE.containsMatchIn(text)

/** Marks a check of words from a payment screenshot (amber "Check first" stamp with this second line). */
data class PaymentShot(val edit: EditSignal)

/**
 * For words read from a screenshot: if they look like a payment receipt, a "safe" becomes "check first" (fake payment
 * proof), impossible times and dates are added as numbered flags (exact quotes, so they are underlined), and the
 * advice is the screenshot advice. A scam verdict is never lowered. Other screenshots are left as they are.
 */
fun paymentScreenshotFloor(text: String, r: CheckResult): Pair<CheckResult, PaymentShot?> {
    if (!looksLikePaymentReceipt(text)) return r to null
    val found = buildList {
        impossibleTimeMatch(text)?.let { add(it.range to RedFlag(it.value, "The time ${it.value} doesn’t exist on a real clock. Edited receipts often get this wrong.")) }
        impossibleDateMatch(text)?.let { add(it.range to RedFlag(it.value, "The date ${it.value} doesn’t exist on a real calendar.")) }
    }
    fun overlaps(f: RedFlag): Boolean {
        val at = text.indexOf(f.quote)
        if (at < 0) return false
        val range = at until at + f.quote.length
        return found.any { (r2, _) -> range.first <= r2.last && r2.first <= range.last }
    }
    val raised = r.verdict == Verdict.SAFE
    val category = if (raised || r.category == ScamCategory.NONE || r.category == ScamCategory.OTHER) ScamCategory.FAKE_PAYMENT else r.category
    val flags = (found.map { it.second } + r.redFlags.filterNot(::overlaps)).take(4)
    val out = r.copy(
        verdict = if (raised) Verdict.SUSPICIOUS else r.verdict,
        confidence = if (raised) minOf(r.confidence, 0.6) else r.confidence,
        category = category,
        redFlags = flags,
        advice = if (category == ScamCategory.FAKE_PAYMENT) SCREENSHOT_FALLBACK_ADVICE else r.advice,
    )
    val shot = if (category == ScamCategory.FAKE_PAYMENT) PaymentShot(if (found.isNotEmpty()) EditSignal.LOOKS_EDITED else EditSignal.CANT_CONFIRM) else null
    return out to shot
}
