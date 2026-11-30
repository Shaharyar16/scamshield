package com.scamshield.core

// Port of the verdict/signal part of packages/core/src/labels.ts (same copy, sentence case, plain English).

enum class Tone { RED, AMBER, GREEN }

val CATEGORY_LABEL: Map<ScamCategory, String> = mapOf(
    ScamCategory.FAKE_PRIZE to "Fake prize message",
    ScamCategory.ACCOUNT_BLOCKED to "Fake “account blocked” message",
    ScamCategory.FAMILY_EMERGENCY to "“Family emergency” money request",
    ScamCategory.COURIER_FEE to "Fake courier or customs fee",
    ScamCategory.FAKE_JOB to "Fake job offer",
    ScamCategory.FAKE_PAYMENT to "Fake payment proof",
    ScamCategory.INVESTMENT to "Too-good-to-be-true investment",
    ScamCategory.PHISHING_LINK to "Link to a fake website",
    ScamCategory.OTHER to "Warning signs found",
    ScamCategory.NONE to "Ordinary message",
)

val VERDICT_TONE: Map<Verdict, Tone> = mapOf(Verdict.SCAM to Tone.RED, Verdict.SUSPICIOUS to Tone.AMBER, Verdict.SAFE to Tone.GREEN)

/** The big word inside the stamp (rendered uppercase inside the stamp only). */
val VERDICT_STAMP: Map<Verdict, String> = mapOf(Verdict.SCAM to "Scam", Verdict.SUSPICIOUS to "Check first", Verdict.SAFE to "Looks safe")

data class Stamp(val tone: Tone, val big: String, val small: String)

fun stampFor(verdict: Verdict, confidence: Double): Stamp {
    val tone = VERDICT_TONE.getValue(verdict)
    val big = VERDICT_STAMP.getValue(verdict)
    return when (verdict) {
        Verdict.SCAM -> Stamp(tone, big, if (confidence >= 0.85) "Very likely" else "Likely")
        Verdict.SUSPICIOUS -> Stamp(tone, big, "Some warning signs")
        Verdict.SAFE -> Stamp(tone, big, "No warning signs")
    }
}

fun confidenceLabel(c: Double): String = if (c >= 0.85) "Very sure" else if (c >= 0.6) "Fairly sure" else "Not sure"

/** "0.4 s" / "14.2 s" with one decimal; "under 0.1 s" for instant checks. */
fun formatLatency(ms: Double): String {
    if (!ms.isFinite() || ms < 0) return ""
    if (ms < 100) return "under 0.1 s"
    val s = ms / 1000
    return if (s < 100) "${java.math.BigDecimal(s).setScale(1, java.math.RoundingMode.HALF_UP).toPlainString()} s" else "${jsRound(s)} s"
}

/** Generic "What to do" line. None for safe. */
val DEFAULT_NEXT_STEP: Map<Verdict, String> = mapOf(
    Verdict.SCAM to "Delete it and don’t reply. If you’re worried, contact the company or person yourself on a number you already trust.",
    Verdict.SUSPICIOUS to "Don’t send money or codes yet. Check with the person or company yourself, on a number you already trust.",
)

/** The "What to do" step matches the kind of scam. No invented facts. */
val NEXT_STEP_BY_CATEGORY: Map<ScamCategory, String> = mapOf(
    ScamCategory.FAMILY_EMERGENCY to "Call them on the number you already have. Ask something only they would know.",
    ScamCategory.FAKE_PRIZE to "Delete it. A real prize or payment never asks you for a fee, a code or your CNIC by message.",
    ScamCategory.ACCOUNT_BLOCKED to "Delete it. If you’re worried, open your wallet or bank app yourself, or call the helpline printed on your card.",
    ScamCategory.COURIER_FEE to "Delete it. Track the parcel yourself on the courier’s own app or website.",
    ScamCategory.FAKE_JOB to "Don’t pay any fee. Real employers don’t charge you to start work.",
    ScamCategory.FAKE_PAYMENT to "Open your own wallet or bank app and check your balance. A screenshot is never proof of payment.",
    ScamCategory.INVESTMENT to "Don’t send money. A promise of guaranteed profit is a classic scam sign.",
    ScamCategory.PHISHING_LINK to "Don’t open the link. If you need the website, type its address yourself.",
)

/** The one plain next step for a verdict: by kind of scam, else the generic line. None for safe. */
fun nextStepFor(verdict: Verdict, category: ScamCategory): String? {
    if (verdict == Verdict.SAFE) return null
    return NEXT_STEP_BY_CATEGORY[category] ?: DEFAULT_NEXT_STEP[verdict]
}

/** Stage-0 signal ids -> one plain sentence. */
val SIGNAL_LABEL: Map<String, String> = mapOf(
    "credential_ask" to "Asks for a code, PIN or password.",
    "whatsapp_code" to "Asks for a code that came by WhatsApp or SMS.",
    "cnic_ask" to "Asks for your CNIC or ID card number.",
    "details_ask" to "Asks for your bank, card or account details.",
    "prize" to "Says you won a prize or were approved for money.",
    "threat_block" to "Threatens to block or close your account.",
    "urgency" to "Rushes you to act right now.",
    "money_request" to "Asks you to send money.",
    "money_to_number" to "Asks you to send money to a number or account.",
    "money_need" to "Says they urgently need money.",
    "new_number" to "Says this is a new number or a friend’s phone.",
    "dont_call" to "Tells you not to call.",
    "fee_to_release" to "Asks for a fee to release a parcel.",
    "job_easy_money" to "Offers easy money for simple work.",
    "upfront_fee" to "Asks for a fee before you get anything.",
    "fake_payment" to "Points to a screenshot as proof of payment.",
    "payment_claim" to "Says they already paid you.",
    "loan_offer" to "Says a loan is approved, usually before asking for a fee.",
    "stranger_friendly" to "A stranger being unusually friendly.",
    "account_alert" to "Warns about unusual activity on your account.",
    "reassurance" to "Reports money that already moved and asks for nothing.",
    "too_good" to "Sounds too good to be true.",
    "investment" to "Promises guaranteed or very high profit.",
    "scarcity" to "Says there are only a few places left.",
    "impersonate_official" to "Uses the name of a government body, bank or helpline.",
    "verify_update" to "Asks you to verify or update your details.",
    "unknown_contact" to "Comes from someone you don’t know.",
    "contact_number" to "Asks you to contact them on a number.",
    "has_link" to "Contains a link.",
    "short_link" to "Uses a short link that hides where it goes.",
    "suspicious_domain" to "The link ends in an address often used by scam sites.",
    "lookalike_domain" to "The link copies a real name with extra words or numbers.",
    "safety_notice" to "Reads like a genuine “never share your code” notice.",
)

fun signalLabel(id: String): String {
    if (id.startsWith("keyword:")) return "Contains “${id.substring(8)}”, a word seen in recent scams."
    return SIGNAL_LABEL[id] ?: "Has a warning sign."
}

private val PLACEHOLDER_KIND = mapOf(
    "PERSON" to "Person", "PHONE" to "Phone", "ACCOUNT" to "Account", "CNIC" to "CNIC", "CARD" to "Card", "EMAIL" to "Email", "IBAN" to "IBAN", "HIDDEN" to "Hidden word",
)

/** Screen-reader text for a mask chip. */
val PLACEHOLDER_ARIA: Map<String, String> = mapOf(
    "PERSON" to "hidden name", "HIDDEN" to "hidden word", "PHONE" to "hidden phone number", "ACCOUNT" to "hidden account number", "CNIC" to "hidden CNIC number",
    "CARD" to "hidden card number", "EMAIL" to "hidden email address", "IBAN" to "hidden bank account (IBAN)", "LINK" to "link, website name only",
)

private val PH_TOKEN = jsRegex("""^\[([A-Z]+)_(\d+)\]$""")
private val LINK_TOKEN = jsRegex("""^\[link: ([^\]/]+)(?:\/…)?\]$""")
private val MASK_PARTS = jsRegex("""\[(?:[A-Z]+_\d+|link: [^\]]+)\]""", "g")

/** "[PERSON_1]" -> "Person 1"; "[link: x.top/…]" -> "Link: x.top"; anything else unchanged. */
fun placeholderLabel(token: String): String {
    PH_TOKEN.find(token)?.let { m -> PLACEHOLDER_KIND[m.groupValues[1]]?.let { return "$it ${m.groupValues[2]}" } }
    LINK_TOKEN.find(token)?.let { return "Link: ${it.groupValues[1]}" }
    return token
}

data class PlaceholderInfo(val kind: String, val label: String, val aria: String)
data class MaskedPart(val text: String, val placeholder: PlaceholderInfo? = null)

/** Split masked text into plain text and placeholder parts, for a masked-text renderer. */
fun splitMasked(masked: String): List<MaskedPart> {
    val parts = mutableListOf<MaskedPart>()
    var last = 0
    for (m in MASK_PARTS.findAll(masked)) {
        val i = m.start
        if (i > last) parts.add(MaskedPart(masked.substring(last, i)))
        val kind = if (m.value.startsWith("[link:")) "LINK" else m.value.substring(1, m.value.indexOf('_'))
        parts.add(MaskedPart(m.value, PlaceholderInfo(kind, placeholderLabel(m.value), PLACEHOLDER_ARIA[kind] ?: "hidden detail")))
        last = i + m.value.length
    }
    if (last < masked.length) parts.add(MaskedPart(masked.substring(last)))
    return parts
}

data class PlacedFlag(val quote: String, val reason: String, val start: Int, val end: Int)

/** Red flags in reading order with their position in the message (underline + number). Overlaps keep the first. */
fun orderFlags(message: String, flags: List<RedFlag>): List<PlacedFlag> {
    val lower = message.lowercase()
    val placed = flags.map { f -> f to lower.indexOf(f.quote.lowercase()) }
        .filter { (f, start) -> f.quote.isNotEmpty() && start >= 0 }
        .map { (f, start) -> PlacedFlag(f.quote, f.reason, start, start + f.quote.length) }
        .sortedBy { it.start }
    val out = mutableListOf<PlacedFlag>()
    for (f in placed) if (out.isEmpty() || f.start >= out.last().end) out.add(f)
    return out
}

val LANGUAGE_LABEL: Map<Language, String> = mapOf(Language.EN to "English", Language.ROMAN_URDU to "Roman Urdu", Language.URDU to "Urdu", Language.OTHER to "Other")
