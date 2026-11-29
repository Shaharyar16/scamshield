package com.scamshield.core

// Port of packages/core/src/askFamily.ts ("Ask family before you pay", Phase 9.3, docs/features/ask-family.md). Pure.
// For a scam or check-first verdict, builds a short message the user can send to a relative through their own
// share sheet (Android ACTION_SEND). It never contains the raw message:
//   - the snippet is maskText(message, names, hiddenWords), cut to ASK_FAMILY_SNIPPET_MAX on a word boundary;
//   - links become "[link]" (so the relative can't tap the scam link);
//   - mask tokens read as "[Person 1]" / "[Phone 1]" (labelsFor(lang).placeholderLabel);
//   - throws PrivacyViolation if an original detail would still be in the text.
// Parity golden: apps/android/tools/askfamily-golden.ts -> AskFamilyParityTest.

const val ASK_FAMILY_SNIPPET_MAX = 160

data class AskFamilyStrings(
    /** The button on the verdict. */
    val BUTTON: String,
    /** First line, by verdict. {category} is labelsFor(lang).categoryPhrase(category). */
    val INTRO_SCAM: String,
    val INTRO_SUSPICIOUS: String,
    /** Used when the category is "none" / "other" and the sentence would read oddly. */
    val INTRO_SCAM_PLAIN: String,
    val INTRO_SUSPICIOUS_PLAIN: String,
    /** "{snippet}" is the masked, cut message. */
    val SNIPPET: String,
    val ASK: String,
    /** How a link reads inside the snippet. */
    val LINK: String,
    /** After sharing / copying. */
    val COPIED: String,
    val SHARE_TITLE: String,
)

val ASK_FAMILY_STRINGS: Map<UiLang, AskFamilyStrings> = mapOf(
    UiLang.EN to AskFamilyStrings(
        BUTTON = "Ask family before you pay",
        INTRO_SCAM = "ScamShield says a message I got is a scam: {category}.",
        INTRO_SUSPICIOUS = "ScamShield says to check a message I got first. It may be {category}.",
        INTRO_SCAM_PLAIN = "ScamShield says a message I got is a scam.",
        INTRO_SUSPICIOUS_PLAIN = "ScamShield says to check a message I got first.",
        SNIPPET = "It says (names and numbers hidden): “{snippet}”",
        ASK = "Can you help me check it before I pay or reply?",
        LINK = "[link]",
        COPIED = "Copied. Paste it in a chat with someone in your family.",
        SHARE_TITLE = "Can you check this message for me?",
    ),
    UiLang.UR to AskFamilyStrings(
        BUTTON = "پیسے بھیجنے سے پہلے گھر والوں سے پوچھیں",
        INTRO_SCAM = "ScamShield کے مطابق مجھے آنے والا ایک میسج فراڈ ہے: {category}۔",
        INTRO_SUSPICIOUS = "ScamShield کہتا ہے کہ مجھے آنے والے ایک میسج کی پہلے تصدیق کر لوں۔ ہو سکتا ہے یہ {category} ہو۔",
        INTRO_SCAM_PLAIN = "ScamShield کے مطابق مجھے آنے والا ایک میسج فراڈ ہے۔",
        INTRO_SUSPICIOUS_PLAIN = "ScamShield کہتا ہے کہ مجھے آنے والے ایک میسج کی پہلے تصدیق کر لوں۔",
        SNIPPET = "میسج میں لکھا ہے (نام اور نمبر چھپا دیے گئے ہیں): “{snippet}”",
        ASK = "پیسے بھیجنے یا جواب دینے سے پہلے کیا آپ اسے چیک کرنے میں میری مدد کر سکتے ہیں؟",
        LINK = "[لنک]",
        COPIED = "کاپی ہو گیا۔ اسے گھر کے کسی فرد کی چیٹ میں پیسٹ کریں۔",
        SHARE_TITLE = "کیا آپ یہ میسج میرے لیے چیک کر سکتے ہیں؟",
    ),
)

val ASK_FAMILY_UR_NOTES: Map<String, String> = linkedMapOf(
    "BUTTON" to "Button under a Scam or Check first verdict. Opens the phone's share sheet / WhatsApp with a short masked summary.",
    "INTRO_SCAM" to "{category} is a phrase like “ایک جعلی انعام کا پیغام” (same as the family alert). Written so it needs no gender agreement.",
    "SNIPPET" to "The quoted message has names and numbers replaced by chips like [شخص 1].",
)

data class AskFamilyMessage(
    /** The whole message to share (lines joined with "\n"). */
    val text: String,
    /** The masked snippet alone, as quoted in `text`. */
    val snippet: String,
)

/** True when a verdict should offer the button (scam or check first). */
fun canAskFamily(verdict: Verdict): Boolean = verdict == Verdict.SCAM || verdict == Verdict.SUSPICIOUS

private val AF_LINK = jsRegex("""\[link: [^\]]*\]""", "g")
private val AF_TOKEN = jsRegex("""\[[A-Z]+_\d+\]""", "g")
private val AF_SPACES = jsRegex("""\s+""", "g")

/** JS String.prototype.replace with a string pattern and a replacer function: first occurrence, inserted literally. */
private fun String.replaceFirstLiteral(find: String, with: String): String {
    val i = indexOf(find)
    return if (i < 0) this else substring(0, i) + with + substring(i + find.length)
}

/**
 * The masked "ask family" message, or null for a safe verdict.
 * [names] are the names the model or detector found (CheckOutput.names); [hiddenWords] the user's own hidden words.
 */
fun buildAskFamilyMessage(
    message: String,
    verdict: Verdict,
    category: ScamCategory,
    names: List<String>,
    lang: UiLang,
    hiddenWords: List<String> = emptyList(),
): AskFamilyMessage? {
    if (!canAskFamily(verdict)) return null
    val s = ASK_FAMILY_STRINGS.getValue(lang)
    val labels = labelsFor(lang)
    val r = maskText(message, names, hiddenWords)
    val readable = r.masked
        .jsReplaceAll(AF_LINK, s.LINK)
        .jsReplaceAll(AF_TOKEN) { "[${labels.placeholderLabel(it.value)}]" }
        .jsReplaceAll(AF_SPACES, " ")
        .jsTrim()
    val snippet = truncateMasked(readable, ASK_FAMILY_SNIPPET_MAX).text
    val generic = category == ScamCategory.NONE || category == ScamCategory.OTHER
    val intro = if (verdict == Verdict.SCAM) {
        if (generic) s.INTRO_SCAM_PLAIN else s.INTRO_SCAM.replaceFirstLiteral("{category}", labels.categoryPhrase(category))
    } else {
        if (generic) s.INTRO_SUSPICIOUS_PLAIN else s.INTRO_SUSPICIOUS.replaceFirstLiteral("{category}", labels.categoryPhrase(category))
    }
    val lines = mutableListOf(intro)
    if (snippet.isNotEmpty()) lines.add(s.SNIPPET.replaceFirstLiteral("{snippet}", snippet))
    lines.add(s.ASK)
    val text = lines.joinToString("\n")
    if (containsPii(text, r.map) || !looksMaskedForUpload(snippet.ifEmpty { "-" }, ASK_FAMILY_SNIPPET_MAX)) {
        throw PrivacyViolation("Ask-family message still contains private details; refusing to share.")
    }
    return AskFamilyMessage(text, snippet)
}

private const val URI_UNRESERVED = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()"
private const val HEX = "0123456789ABCDEF"

/** JS encodeURIComponent (UTF-8, uppercase hex; a lone surrogate throws in JS, here it becomes U+FFFD). */
fun encodeUriComponent(s: String): String {
    val sb = StringBuilder(s.length * 3)
    var i = 0
    while (i < s.length) {
        val c = s[i]
        if (c in URI_UNRESERVED) { sb.append(c); i++; continue }
        val cp = s.codePointAt(i)
        i += Character.charCount(cp)
        for (b in String(Character.toChars(cp)).toByteArray(Charsets.UTF_8)) {
            val v = b.toInt() and 0xFF
            sb.append('%').append(HEX[v shr 4]).append(HEX[v and 0xF])
        }
    }
    return sb.toString()
}

/** WhatsApp's own share link (no number: the user picks the chat). */
fun whatsappShareUrl(text: String): String = "https://wa.me/?text=${encodeUriComponent(text)}"
