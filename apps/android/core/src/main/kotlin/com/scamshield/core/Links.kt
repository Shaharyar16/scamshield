package com.scamshield.core

// Port of the rules part of packages/core/src/links.ts (analyzeLink and helpers), which stage 0 uses.
// Only the HOST is ever judged; paths are looked at locally for ".apk" only and never returned.

enum class LinkRisk(val wire: String) { LOW("low"), CHECK("check"), HIGH("high") }

enum class LinkReason(val wire: String, val weight: Double) {
    BAD_URL("bad_url", 1.0), PUNYCODE("punycode", 0.5), MIXED_SCRIPT("mixed_script", 0.5), IP_HOST("ip_host", 0.5),
    AT_SIGN("at_sign", 0.5), TEXT_MISMATCH("text_mismatch", 0.5), LOOKALIKE_BRAND("lookalike_brand", 0.45),
    DIGIT_SWAP("digit_swap", 0.45), APP_DOWNLOAD("app_download", 0.45), ODD_TLD("odd_tld", 0.35),
    SHORTENER("shortener", 0.3), SCAM_WORDS("scam_words", 0.2), ODD_PORT("odd_port", 0.15),
    MANY_SUBDOMAINS("many_subdomains", 0.15), NO_HTTPS("no_https", 0.1),
}

data class LinkReasonItem(val id: LinkReason, val detail: String? = null)

data class LinkCheck(
    /** Host only, lowercased, no port. "" when the link couldn't be read. */
    val domain: String,
    val risk: LinkRisk,
    val reasons: List<LinkReasonItem>,
    /** 0..1 */
    val score: Double,
    val source: Source,
    val latencyMs: Long,
)

/** Brand tokens scammers copy. */
val BRAND_TOKENS: List<String> = listOf("bisp", "ehsaas", "nadra", "fbr", "pta", "jazzcash", "easypaisa", "hbl", "ubl",
    "meezan", "mcb", "tcs", "leopards", "daraz", "whatsapp", "google", "facebook", "paypal")
private val BRAND_OK_SUFFIXES = listOf("com", "pk", "com.pk", "gov.pk", "org.pk")
private val TWO_LEVEL_SUFFIXES = listOf("com.pk", "gov.pk", "org.pk", "net.pk", "edu.pk", "co.uk")
private val SCAM_WORDS = listOf("verify", "secure", "update", "login", "claim", "reward", "bonus", "kyc")
private val LEET = mapOf('0' to 'o', '1' to 'l', '3' to 'e', '4' to 'a', '5' to 's', '7' to 't', '8' to 'b', '9' to 'g')

fun riskFromScore(score: Double): LinkRisk = if (score >= 0.5) LinkRisk.HIGH else if (score >= 0.25) LinkRisk.CHECK else LinkRisk.LOW

private class ParsedHref(val scheme: String?, val userinfo: Boolean, val host: String, val port: String?, val path: String)

private val SCHEME_RE = jsRegex("""^([a-z][a-z0-9+.-]*):""", "i")
private val DIGITS_ONLY = jsRegex("""^\d+$""")
private val SPLIT_PATH = jsRegex("""[/?#]""")
private val AUTH_END = jsRegex("""[/?#\\]""")
private val HOST_PORT = jsRegex("""^(.*?):(\d{1,5})$""")
private val BAD_HOST_CHARS = jsRegex("""[\s<>"'`{}|^]""")
private val IPV4 = jsRegex("""^\d{1,3}(\.\d{1,3}){3}$""")
private val IPV6 = jsRegex("""^\[[0-9a-f:]+\]$""")
private val TRAILING_DOT = jsRegex("""\.$""")
private val LEADING_SLASHES = jsRegex("""^\/\/""")
private val SPLIT_BRAND = jsRegex("""[-\d]+""")
private val HAS_DIGIT = jsRegex("""\d""")
private val HAS_LATIN = jsRegex("""[a-z]""")
private val NON_ASCII = jsRegex("""[^\x00-\x7f]""")
private val WWW = jsRegex("""^www\.""")
private val APK = jsRegex("""\.apk(?:$|[?#])""", "i")
private val DOT = jsRegex("""\.""")

/** Small URL parser that keeps the raw host. */
private fun parseHref(href: String): ParsedHref? {
    val s = href.jsTrim()
    val sm = SCHEME_RE.find(s)
    var rest = s
    var scheme: String? = null
    if (sm != null && !DIGITS_ONLY.test(s.substring(sm.value.length).split(SPLIT_PATH)[0])) {
        scheme = sm.groupValues[1].lowercase()
        if (scheme != "http" && scheme != "https") return null
        rest = s.substring(sm.value.length)
        if (!rest.startsWith("//")) return null
    }
    rest = rest.jsReplaceFirst(LEADING_SLASHES, "")
    val authEnd = rest.jsSearch(AUTH_END)
    val authority = if (authEnd < 0) rest else rest.substring(0, authEnd)
    val path = if (authEnd < 0) "" else rest.substring(authEnd)
    val at = authority.lastIndexOf('@')
    val hostPort = if (at >= 0) authority.substring(at + 1) else authority
    var host = hostPort
    var port: String? = null
    val pm = HOST_PORT.find(hostPort)
    if (pm != null) { host = pm.groupValues[1]; port = pm.groupValues[2] }
    host = host.lowercase().jsReplaceFirst(TRAILING_DOT, "")
    if (host.isEmpty() || BAD_HOST_CHARS.test(host)) return null
    val isIp = IPV4.test(host) || IPV6.test(host)
    if (!isIp && (!host.contains('.') || host.split(".").any { it.isEmpty() })) return null
    return ParsedHref(scheme, at >= 0, host, port, path)
}

/** Registrable domain: last two labels, or three when the last two are a known 2-level suffix. */
fun registrableDomain(host: String): String {
    val labels = host.split(".")
    val last2 = labels.takeLast(2).joinToString(".")
    return if (last2 in TWO_LEVEL_SUFFIXES && labels.size >= 3) labels.takeLast(3).joinToString(".") else last2
}

private fun brandIn(registrable: String): String? {
    val name = registrable.split(".")[0]
    val parts = name.split(SPLIT_BRAND).filter { it.isNotEmpty() }
    return BRAND_TOKENS.firstOrNull { t -> if (t.length <= 3) t in parts else name.contains(t) }
}

/** Rules-only read of a link. Never fetches or resolves anything. */
fun analyzeLink(href: String, visibleText: String? = null, now: () -> Double = { System.nanoTime() / 1e6 }): LinkCheck {
    val t0 = now()
    val reasons = mutableListOf<LinkReasonItem>()
    fun add(id: LinkReason, detail: String? = null) { if (reasons.none { it.id == id }) reasons.add(LinkReasonItem(id, detail?.takeIf { it.isNotEmpty() })) }
    val p = parseHref(href)
    if (p == null) {
        add(LinkReason.BAD_URL)
        return LinkCheck("", LinkRisk.HIGH, reasons, 1.0, Source.RULES, jsRound(now() - t0))
    }
    val host = p.host
    val isIp = IPV4.test(host) || host.startsWith("[")
    val reg = if (isIp) host else registrableDomain(host)

    if (p.userinfo) add(LinkReason.AT_SIGN)
    if (isIp) add(LinkReason.IP_HOST)
    if (host.split(".").any { it.startsWith("xn--") }) add(LinkReason.PUNYCODE)
    if (HAS_LATIN.test(host) && NON_ASCII.test(host)) add(LinkReason.MIXED_SCRIPT)
    if (host in SHORTENERS || reg in SHORTENERS) add(LinkReason.SHORTENER)
    val tld = SUSPICIOUS_TLDS.firstOrNull { host.endsWith(it) }
    if (tld != null) add(LinkReason.ODD_TLD, tld)

    if (!isIp) {
        val name = reg.split(".")[0]
        val suffix = if (name.length + 1 <= reg.length) reg.substring(name.length + 1) else ""
        for (part in name.split("-")) {
            if (!HAS_DIGIT.test(part) || !HAS_LATIN.test(part)) continue
            val deleet = part.map { c -> if (c in '0'..'9') LEET[c] ?: c else c }.joinToString("")
            val brand = BRAND_TOKENS.firstOrNull { b -> deleet == b || (b.length > 4 && deleet.contains(b)) }
            if (brand != null) { add(LinkReason.DIGIT_SWAP, part); break }
        }
        val brand = brandIn(reg)
        if (brand != null && !(name == brand && suffix in BRAND_OK_SUFFIXES) && reasons.none { it.id == LinkReason.DIGIT_SWAP }) add(LinkReason.LOOKALIKE_BRAND, brand)
        val word = SCAM_WORDS.firstOrNull { host.contains(it) }
        if (word != null) add(LinkReason.SCAM_WORDS, word)
        val labels = host.jsReplaceFirst(WWW, "").split(".")
        if (labels.size >= 4) add(LinkReason.MANY_SUBDOMAINS)
    }
    if (p.port != null && p.port != "80" && p.port != "443") add(LinkReason.ODD_PORT)
    if (APK.test(p.path)) add(LinkReason.APP_DOWNLOAD)
    if (p.scheme == "http") add(LinkReason.NO_HTTPS)

    if (visibleText != null && visibleText.jsTrim().isNotEmpty()) {
        val shown = parseHref(visibleText.jsTrim())
        if (shown != null && DOT.test(shown.host) && registrableDomain(shown.host) != reg) add(LinkReason.TEXT_MISMATCH, host)
    }

    var sum = 0.0
    for (r in reasons) sum += r.id.weight
    val score = minOf(1.0, toFixed2(sum))
    return LinkCheck(host, riskFromScore(score), reasons, score, Source.RULES, jsRound(now() - t0))
}
