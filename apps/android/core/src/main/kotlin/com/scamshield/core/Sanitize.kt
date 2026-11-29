package com.scamshield.core

// Port of packages/core/src/sanitize.ts. Remove contact details a model made up: model text may only contain
// numbers, short codes, websites or emails that were already in the user's own message. Money amounts stay.

private val URL_RE = jsRegex("""\b(?:https?:\/\/|www\.)[^\s)>\]]+|\b(?:[a-z0-9-]+\.)+(?:com|pk|org|net|gov|info|io|co|top|xyz|site|click|online|live|shop)(?:\/[^\s)>\]]*)?\b""", "gi")
private val EMAIL_RE = jsRegex("""\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b""", "gi")
/** Digit runs (spaces/dashes inside) of 4+ digits, USSD codes like *786#, and "+92…" numbers. */
private val NUMBER_RE = jsRegex("""(?:\*\d[\d*]*#?)|\+?\d(?:[\s-]?\d){3,}""", "g")
/** Words that only introduce a contact detail; removed together with it ("by dialing 8866"). */
private val LEAD_IN = jsRegex("""(?:\s*\b(?:by\s+)?(?:dialing|dial|calling|call|phoning|texting|text|sms|messaging|emailing|email|visiting|visit|going\s+to|at|on|via|to|the|their|its|official|number|helpline|hotline|website|site|link)\b)+\s*$""", "i")
private val MONEY_BEFORE = jsRegex("""(?:rs\.?|pkr|\$|usd|rupees?)\s*$""", "i")
private val MONEY_AFTER = jsRegex("""^\s?(?:%|rupees?|pkr)""", "i")
private val YEAR = jsRegex("""^(?:19|20)\d{2}$""")
private val SPACE_DASH = jsRegex("""[\s-]""", "g")
private val EMPTY_PARENS = jsRegex("""\(\s*\)""", "g")
private val SPACE_BEFORE_PUNCT = jsRegex("""\s+([.,;:!?])""", "g")
private val DOUBLE_PUNCT = jsRegex("""([,;:])\s*([.!?])""", "g")
private val MULTI_SPACE = jsRegex("""\s{2,}""", "g")
private val LEADING_JUNK = jsRegex("""^[\s,;:.-]+""")
private val NON_LETTER = jsRegex("""[^\p{L}]""", "gu")

private fun norm(s: String) = asciiDigits(s).jsReplaceAll(SPACE_DASH, "").lowercase()

private fun isMoneyOrYear(text: String, start: Int, match: String): Boolean {
    val before = jsSlice(text, maxOf(0, start - 8), start)
    val after = jsSlice(text, start + match.length, start + match.length + 2)
    if (MONEY_BEFORE.test(before)) return true
    if (MONEY_AFTER.test(after)) return true
    if (YEAR.test(match)) return true // a year
    return false
}

/** Strip phone numbers, short codes, URLs and emails that are NOT in the original message. */
fun stripUnverifiedContacts(text: String, originalMessage: String): String {
    val orig = norm(originalMessage)
    fun inOriginal(m: String) = norm(m).isNotEmpty() && orig.contains(norm(m))
    // Numbers must match a WHOLE number from the message.
    val origNumbers = NUMBER_RE.findAll(asciiDigits(originalMessage)).map { norm(it.value) }.toSet()
    fun numberInOriginal(m: String) = norm(m) in origNumbers
    var out = text
    fun cut(re: Regex, keep: (String, Int, String) -> Boolean) {
        val result = StringBuilder()
        var last = 0
        for (m in re.findAll(out)) {
            val i = m.start
            if (keep(m.value, i, out)) continue
            result.append(out.substring(last, i).jsReplaceFirst(LEAD_IN, ""))
            last = i + m.value.length
        }
        out = result.toString() + out.substring(last)
    }
    cut(EMAIL_RE) { m, _, _ -> inOriginal(m) }
    cut(URL_RE) { m, _, _ -> inOriginal(m) }
    cut(NUMBER_RE) { m, i, s -> numberInOriginal(m) || isMoneyOrYear(s, i, m.jsTrim()) }
    return out
        .jsReplaceAll(EMPTY_PARENS, "")
        .jsReplaceAll(SPACE_BEFORE_PUNCT) { it.groupValues[1] }
        .jsReplaceAll(DOUBLE_PUNCT) { it.groupValues[2] }
        .jsReplaceAll(MULTI_SPACE, " ")
        .jsReplaceFirst(LEADING_JUNK, "")
        .jsTrim()
}

/** Clean a list (steps, reportTo): sanitize each item and drop ones left too short to mean anything. */
fun stripUnverifiedList(items: List<String>, originalMessage: String): List<String> =
    items.map { stripUnverifiedContacts(it, originalMessage) }.filter { it.jsReplaceAll(NON_LETTER, "").length >= 8 }

/** Generic places to report, used when every model suggestion had to be removed. */
val GENERIC_REPORT_TO: List<String> = listOf(
    "Report the number to PTA",
    "Tell your bank or wallet using the number on your card",
)
