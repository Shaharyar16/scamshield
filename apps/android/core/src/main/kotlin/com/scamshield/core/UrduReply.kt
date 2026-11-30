package com.scamshield.core

// Port of packages/core/src/urduReply.ts (real-world QA 2026-11-30: an Urdu-mode second opinion came back in
// Roman Urdu with an internal id). A field that is mostly Latin letters, holds a snake_case id or is empty is
// replaced with fixed Urdu text. Parity golden: parity-golden.ts "urduReply".

/** Words the Urdu prompt tells the model to keep in Latin letters. */
val URDU_REPLY_LATIN_OK: List<String> = listOf(
    "WhatsApp", "OTP", "CNIC", "JazzCash", "Easypaisa", "SMS", "PIN", "PTA", "FIA", "SIM", "ATM", "BISP", "Ehsaas", "app", "link", "bank", "code", "wallet",
)

object UrduReplyStrings {
    const val SAFE_EXPLANATION = "اس میسج میں فراڈ کی کوئی نشانی نہیں ملی۔"
    const val REPORT_PTA = "اس نمبر کی شکایت PTA کو کریں۔"
    const val REPORT_BANK = "اپنے کارڈ پر لکھے نمبر پر فون کر کے اپنے بینک یا والٹ کو بتائیں۔"
}

private const val ID_EDGE_L = "(?<![A-Za-z0-9_])"
private const val ID_EDGE_R = "(?![A-Za-z0-9_])"
private val SNAKE_ID = Regex("$ID_EDGE_L[a-z]+(?:_[a-z]+)+$ID_EDGE_R")
private val PLACEHOLDER_TOKEN = Regex("""\[[A-Z]+_\d+]""")
private val LATIN_OK_RE = Regex("$ID_EDGE_L(?:${URDU_REPLY_LATIN_OK.joinToString("|")})s?$ID_EDGE_R", RegexOption.IGNORE_CASE)

private fun isLatinLetter(cp: Int) = cp in 'A'.code..'Z'.code || cp in 'a'.code..'z'.code || cp in 0x00C0..0x024F
private fun isArabicLetter(cp: Int) = cp in 0x0600..0x06FF || cp in 0x0750..0x077F || cp in 0xFB50..0xFDFF || cp in 0xFE70..0xFEFF

/** Letters in Latin script vs Arabic script, ignoring placeholders, allowed brand words and the user's own details. */
fun scriptCounts(text: String, ignore: List<String> = emptyList()): Pair<Int, Int> {
    var t = PLACEHOLDER_TOKEN.replace(text, " ")
    for (w in ignore) if (w.isNotBlank()) t = Regex(Regex.escape(w.trim()), RegexOption.IGNORE_CASE).replace(t, " ")
    t = LATIN_OK_RE.replace(t, " ")
    var latin = 0
    var arabic = 0
    t.codePoints().forEach { cp -> if (isLatinLetter(cp)) latin++ else if (isArabicLetter(cp)) arabic++ }
    return latin to arabic
}

/** Is this field usable as an Urdu answer? Mostly Urdu script and no internal id. */
fun isUrduField(text: String, ignore: List<String> = emptyList()): Boolean {
    if (text.isBlank() || SNAKE_ID.containsMatchIn(text)) return false
    val (latin, arabic) = scriptCounts(text, ignore)
    return arabic > 0 && latin <= arabic
}

data class UrduReplyFields(val title: String, val explanation: String, val steps: List<String>, val reportTo: List<String>, val replaced: List<String> = emptyList())

/** Make a cloud answer safe to show to an Urdu reader (TS guardUrduReply). */
fun guardUrduReply(op: UrduReplyFields, verdict: Verdict, category: ScamCategory, ignore: List<String> = emptyList()): UrduReplyFields {
    val l = labelsFor(UiLang.UR)
    val replaced = mutableListOf<String>()
    val ok = { s: String -> isUrduField(s, ignore) }
    var title = op.title
    if (!ok(title)) {
        title = l.categoryLabel(if (verdict == Verdict.SAFE) ScamCategory.NONE else category)
        replaced += "title"
    }
    val nextStep = l.nextStepFor(verdict, category) ?: UrduReplyStrings.SAFE_EXPLANATION
    var explanation = op.explanation
    if (!ok(explanation)) {
        explanation = nextStep
        replaced += "explanation"
    }
    var steps = op.steps.filter(ok)
    if (steps.size != op.steps.size) {
        replaced += "steps"
        if (steps.isEmpty() && verdict != Verdict.SAFE) {
            val d = l.defaultNextStep(verdict)
            steps = if (d != null && d != explanation) listOf(d) else emptyList()
        }
    }
    var reportTo = op.reportTo.filter(ok)
    if (reportTo.size != op.reportTo.size) {
        replaced += "reportTo"
        if (reportTo.isEmpty()) reportTo = listOf(UrduReplyStrings.REPORT_PTA, UrduReplyStrings.REPORT_BANK)
    }
    return UrduReplyFields(title, explanation, steps, reportTo, replaced)
}
