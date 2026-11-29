package com.scamshield.core

// Port of packages/core/src/redact.ts. Masking of personal data before anything can reach the cloud, and
// unmasking on the phone. Placeholders: [PERSON_1], [PHONE_1], [CNIC_1], [ACCOUNT_1], [CARD_1], [EMAIL_1],
// [IBAN_1], [HIDDEN_1]. Links keep only their domain: "[link: domain]" / "[link: domain/…]".

/** HIDDEN = a word the user chose to hide ("Anything else to hide?"). */
enum class PiiKind { PERSON, PHONE, CNIC, ACCOUNT, CARD, EMAIL, IBAN, HIDDEN }

data class Redaction(
    val masked: String,
    /** placeholder -> original, in the order placeholders were created */
    val map: LinkedHashMap<String, String>,
    /** per kind, in the order kinds first appeared */
    val counts: LinkedHashMap<PiiKind, Int>,
)

private class PiiPattern(val kind: PiiKind, val re: Regex, val check: ((String) -> Boolean)? = null)

// Digits: ASCII plus Urdu/Persian (۰-۹) and Arabic-Indic (٠-٩).
private const val D = """[0-9۰-۹٠-٩]"""
/** Not preceded / followed by a digit or a Latin word character. */
private const val NB = """(?<![0-9۰-۹٠-٩A-Za-z_])"""
private const val NA = """(?![0-9۰-۹٠-٩A-Za-z_])"""
private const val SEP = """[\s-]"""

private val URDU_DIGIT = jsRegex("""[۰-۹]""", "g")
private val ARABIC_DIGIT = jsRegex("""[٠-٩]""", "g")
private val NON_DIGIT = jsRegex("""\D""", "g")

/** Convert Urdu / Arabic-Indic digits to ASCII (same length). */
fun asciiDigits(s: String): String =
    s.jsReplaceAll(URDU_DIGIT) { (it.value[0].code - 0x06f0).toString() }
        .jsReplaceAll(ARABIC_DIGIT) { (it.value[0].code - 0x0660).toString() }

private fun luhn(num: String): Boolean {
    val d = asciiDigits(num).jsReplaceAll(NON_DIGIT, "")
    if (d.length < 13 || d.length > 19) return false
    var sum = 0
    var alt = false
    for (i in d.length - 1 downTo 0) {
        var n = d[i].code - 48
        if (alt) { n *= 2; if (n > 9) n -= 9 }
        sum += n
        alt = !alt
    }
    return sum % 10 == 0
}

// Order matters: most specific first.
private val PATTERNS: List<PiiPattern> = listOf(
    PiiPattern(PiiKind.IBAN, jsRegex("""\bPK$D{2}\s?[A-Z]{4}(?:\s?$D){16}$NA""", "gi")),
    // CNIC: 00000-0000000-0 (dashes or spaces) or 13 digits in a row
    PiiPattern(PiiKind.CNIC, jsRegex("""$NB$D{5}$SEP?$D{7}$SEP?$D$NA""", "g")),
    PiiPattern(PiiKind.CARD, jsRegex("""$NB(?:$D[ -]?){12,18}$D$NA""", "g"), ::luhn),
    // Pakistani mobiles: +92 3xx xxxxxxx, 0092..., 03xx-xxxxxxx
    PiiPattern(PiiKind.PHONE, jsRegex("""(?:\+92|0092|$NB[0۰٠])$SEP?[3۳٣]$D{2}$SEP?$D{3}$SEP?$D{4}$NA""", "g")),
    // Generic international phone
    PiiPattern(PiiKind.PHONE, jsRegex("""\+$D{1,3}$SEP?$D{2,4}$SEP?$D{3,4}$SEP?$D{3,4}$NA""", "g")),
    // Account numbers: grouped digits or long digit runs. Before landlines.
    PiiPattern(PiiKind.ACCOUNT, jsRegex("""$NB$D{4}$SEP$D{4}$SEP$D{4}(?:$SEP$D{1,4})?$NA|$NB$D{10,20}$NA""", "g")),
    // Landlines with area code (0 then 2-9). Not followed by another digit group.
    PiiPattern(PiiKind.PHONE, jsRegex("""$NB[0۰٠][2-9۲-۹٢-٩]$D{1,2}$SEP?$D{3,4}$SEP?$D{4}$NA(?!$SEP$D)""", "g")),
    // Catch-all, mirrors the Firestore "looks masked" rule: any remaining run of 7+ digits in any script.
    PiiPattern(PiiKind.ACCOUNT, jsRegex("""(?<!\p{Nd})\p{Nd}(?:[\s.\-]*\p{Nd}){6,}(?!\p{Nd})""", "gu")),
)

private val SEVEN_DIGITS = jsRegex("""\p{Nd}{7,}""", "u")
private val DOT_DASH = jsRegex("""[.\-]""", "g")
private val ANY_DIGIT_U = jsRegex("""\p{Nd}""", "gu")

/** A link domain carrying 7+ digits (ignoring . and -) would fail the upload rule: hide its digits. */
private fun safeDomain(host: String): String =
    if (SEVEN_DIGITS.test(host.jsReplaceAll(DOT_DASH, ""))) host.jsReplaceAll(ANY_DIGIT_U, "x") else host

private val EMAIL_RE = jsRegex("""\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b""", "gi")
private val LINK_RE = jsRegex("""\b((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,})(\/[^\s]*)?""", "gi")
private val NUMERIC_HOST = jsRegex("""^\d+(\.\d+)*$""")
private val RS_HOST = jsRegex("""^rs\.?$""", "i")
private val SCHEME = jsRegex("""^https?:\/\/""", "i")
private val SPACE_DASH = jsRegex("""[\s-]""", "g")
private val LINK_SENTINEL = jsRegex("""\u0000LINK(\d+)\u0000""", "g")
private val PLACEHOLDER_NAME = jsRegex("""^\[[A-Z]+_\d+\]$""")

/**
 * Mask personal data.
 * @param names person names found on-device by Gemini Nano, plus any the user typed.
 */
fun redact(text: String, names: List<String> = emptyList(), hidden: List<String> = emptyList()): Redaction {
    val map = LinkedHashMap<String, String>()
    val reverse = HashMap<String, String>()
    val counts = LinkedHashMap<PiiKind, Int>()

    fun place(kind: PiiKind, original: String): String {
        val key = "${kind.name}:${original.jsReplaceAll(SPACE_DASH, "").lowercase()}"
        reverse[key]?.let { return it }
        val n = (counts[kind] ?: 0) + 1
        counts[kind] = n
        val ph = "[${kind.name}_$n]"
        map[ph] = original
        reverse[key] = ph
        return ph
    }

    // Emails first (the link pattern would otherwise swallow "name.surname" of "name.surname@example.com").
    var out = text.jsReplaceAll(EMAIL_RE) { place(PiiKind.EMAIL, it.value.jsTrim()) }

    // Protect links so digits inside domains aren't treated as numbers; keep only the domain.
    val links = mutableListOf<String>()
    out = out.jsReplaceAll(LINK_RE) { m ->
        val host = m.groupValues[1]
        val path = m.groups[2]?.value
        if (NUMERIC_HOST.test(host) || RS_HOST.test(host)) return@jsReplaceAll m.value
        val domain = safeDomain(host.jsReplaceFirst(SCHEME, ""))
        val shown = if (!path.isNullOrEmpty()) "$domain/…" else domain
        links.add(shown)
        "\u0000LINK${links.size - 1}\u0000"
    }

    for (p in PATTERNS) {
        out = out.jsReplaceAll(p.re) { m ->
            if (p.check != null && !p.check.invoke(m.value)) m.value else place(p.kind, m.value.jsTrim())
        }
    }

    // Words the user chose to hide become [HIDDEN_n] (before names, so a hidden word that is also a name stays hidden).
    val cleanHidden = hidden.map { it.jsTrim() }.filter { it.length >= 2 }.distinct().sortedByDescending { it.length }
    for (h in cleanHidden) {
        val re = jsRegex("""(?<![\p{L}\p{N}\[])${escapeRe(h)}(?![\p{L}\p{N}\]])""", "giu")
        out = out.jsReplaceAll(re) { place(PiiKind.HIDDEN, it.value) }
    }

    val cleanNames = names.map { it.jsTrim() }.filter { it.length >= 2 }.distinct().sortedByDescending { it.length }
    for (n in cleanNames) {
        val re = jsRegex("""(?<![\p{L}\[])${escapeRe(n)}(?![\p{L}\]])""", "giu")
        out = out.jsReplaceAll(re) { place(PiiKind.PERSON, it.value) }
    }

    // A hidden word or name inside a link's domain ("leopards-pk.live") is masked there too, so the masked copy never
    // shows it (otherwise the containsPii guard would refuse the whole cloud check). Mirrors redact.ts.
    for (i in links.indices) {
        var l = links[i]
        for (h in cleanHidden) {
            l = l.jsReplaceAll(jsRegex("""(?<![\p{L}\p{N}\[])${escapeRe(h)}(?![\p{L}\p{N}\]])""", "giu")) { place(PiiKind.HIDDEN, it.value) }
        }
        for (n in cleanNames) {
            l = l.jsReplaceAll(jsRegex("""(?<![\p{L}\[])${escapeRe(n)}(?![\p{L}\]])""", "giu")) { place(PiiKind.PERSON, it.value) }
        }
        links[i] = l
    }

    out = out.jsReplaceAll(LINK_SENTINEL) { "[link: ${links[it.groupValues[1].toInt()]}]" }
    return Redaction(out, map, counts)
}

private val PLACEHOLDER_ANY = jsRegex("""\[(PERSON|PHONE|CNIC|ACCOUNT|CARD|EMAIL|IBAN|HIDDEN)_\d+\]""", "g")

/** Swap placeholders back to the real values. Runs on the phone only. */
fun unmask(text: String, map: Map<String, String>): String = text.jsReplaceAll(PLACEHOLDER_ANY) { map[it.value] ?: it.value }

/**
 * Mask personal data, adding names found by the local detector to any names the caller knows.
 * Use this for anything that may leave the device (hybrid/cloud prompts, shared reports).
 */
fun maskText(text: String, knownNames: List<String> = emptyList(), hiddenWords: List<String> = emptyList()): Redaction {
    // Caller names are always masked, even common words; only the detector's own guesses pass the stopword filter.
    val known = knownNames.map { it.jsTrim() }.filter { it.length >= 2 && !PLACEHOLDER_NAME.test(it) }
    return redact(text, LinkedHashSet(known + mergeNames(detectNames(text))).toList(), hiddenWords)
}

data class Truncated(val text: String, val truncated: Boolean)

private val TRAILING_PUNCT = jsRegex("""[,;:]$""")

/** Cut masked text to at most [max] characters (including "…"), never inside a placeholder. */
fun truncateMasked(text: String, max: Int): Truncated {
    val t = text.jsTrim()
    if (t.length <= max) return Truncated(t, false)
    val limit = maxOf(1, max - 1)
    var cut = limit
    // Don't end inside [...]: move back to before the last unclosed "[".
    val open = t.lastIndexOf('[', cut)
    if (open >= 0 && t.indexOf(']', open) >= cut) cut = open
    // Prefer a word boundary.
    val space = t.lastIndexOf(' ', cut)
    if (space > limit * 0.5) cut = space
    return Truncated(t.substring(0, cut).jsTrimEnd().jsReplaceFirst(TRAILING_PUNCT, "") + "…", true)
}

private val UPLOAD_STRIP = jsRegex("""[\t\n\f\r .\-]""", "g")
private val UPLOAD_EMAIL = jsRegex("""[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}""")
private val CRLF = jsRegex("""[\r\n]""", "g")

/** Mirrors the deployed Firestore rule looksMasked(t, maxLen) exactly (firestore.rules). */
fun looksMaskedForUpload(text: String, maxLen: Int = 500): Boolean {
    val size = text.length
    if (size < 1 || size > maxLen) return false
    if (SEVEN_DIGITS.test(text.jsReplaceAll(UPLOAD_STRIP, ""))) return false
    if (UPLOAD_EMAIL.test(text.jsReplaceAll(CRLF, " "))) return false
    return true
}

/** True if any original PII value still appears in the text. Used by tests and a runtime guard. */
fun containsPii(text: String, map: Map<String, String>): Boolean {
    fun norm(s: String) = asciiDigits(s).jsReplaceAll(SPACE_DASH, "").lowercase()
    val t = norm(text)
    return map.entries.any { (ph, v) ->
        // Names can be short ("Ali"): check them as whole words instead of by length.
        if (ph.startsWith("[PERSON_") || ph.startsWith("[HIDDEN_")) jsRegex("""(?<![\p{L}\[])${escapeRe(v)}(?![\p{L}\]])""", "iu").test(text)
        else norm(v).length >= 4 && t.contains(norm(v))
    }
}
