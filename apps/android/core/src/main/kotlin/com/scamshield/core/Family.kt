package com.scamshield.core

import java.time.Instant
import java.time.ZoneOffset

// Port of packages/core/src/family.ts: masked scam alerts for the family circle, and join codes. Pure.
// Built where the raw text already is (on the phone); only the masked alert leaves.

/** The values firestore.rules allow on families/{id}/alerts.site. */
enum class AlertSite(val wire: String) { WHATSAPP("whatsapp"), GMAIL("gmail"), WEB("web") }

enum class AlertAction(val wire: String) { BLOCKED("blocked"), FLAGGED("flagged") }

/** The alert fields core builds. The app adds `uid`, `caughtAt` (Timestamp) and `createdAt` (serverTimestamp()). */
data class FamilyAlertFields(
    /** Never NONE ("none" becomes "other"). */
    val category: ScamCategory,
    val maskedSnippet: String,
    val deviceLabel: String,
    val site: AlertSite,
    val action: AlertAction,
    val source: Source,
)

/** Exactly the keys firestore.rules accepts on families/{id}/alerts (hasOnly). */
val ALERT_DOC_KEYS: List<String> = listOf("category", "maskedSnippet", "deviceLabel", "site", "action", "source", "uid", "caughtAt", "createdAt")
const val ALERT_SNIPPET_MAX = 120
const val DEVICE_LABEL_MAX = 30

val CATEGORY_PHRASE: Map<ScamCategory, String> = mapOf(
    ScamCategory.FAKE_PRIZE to "a fake prize message",
    ScamCategory.ACCOUNT_BLOCKED to "a fake “account blocked” message",
    ScamCategory.FAMILY_EMERGENCY to "a fake family emergency message",
    ScamCategory.COURIER_FEE to "a fake courier fee message",
    ScamCategory.FAKE_JOB to "a fake job offer",
    ScamCategory.FAKE_PAYMENT to "a fake payment screenshot",
    ScamCategory.INVESTMENT to "a fake investment offer",
    ScamCategory.PHISHING_LINK to "a dangerous link",
    ScamCategory.OTHER to "a scam message",
    ScamCategory.NONE to "a scam message",
)

/** Device labels must pass the same "looks masked" rule (1..30 chars, no long numbers, no email). */
fun isValidDeviceLabel(label: String): Boolean {
    val t = label.jsTrim()
    return t.length in 1..DEVICE_LABEL_MAX && looksMaskedForUpload(t, DEVICE_LABEL_MAX)
}

/**
 * Masked alert for a scam caught on this device. Returns null unless the verdict is SCAM.
 * The snippet is maskText(message, names), cut to <= 120 chars on a word boundary.
 * Throws [PrivacyViolation] if the snippet still holds PII or would fail the Firestore rule,
 * and IllegalArgumentException for an invalid device label.
 */
fun buildFamilyAlert(
    message: String,
    verdict: Verdict,
    category: ScamCategory,
    source: Source,
    names: List<String>,
    site: AlertSite,
    deviceLabel: String,
    action: AlertAction? = null,
): FamilyAlertFields? {
    if (verdict != Verdict.SCAM) return null
    val label = deviceLabel.jsTrim()
    require(isValidDeviceLabel(label)) { "Device label must be 1 to 30 characters with no long numbers or email." }
    val r = maskText(message, names)
    val snippet = truncateMasked(r.masked, ALERT_SNIPPET_MAX).text
    if (containsPii(snippet, r.map) || !looksMaskedForUpload(snippet, ALERT_SNIPPET_MAX)) {
        throw PrivacyViolation("Alert snippet still contains private details; refusing to send.")
    }
    return FamilyAlertFields(
        category = if (category == ScamCategory.NONE) ScamCategory.OTHER else category,
        maskedSnippet = snippet,
        deviceLabel = label,
        site = site,
        action = action ?: if (site == AlertSite.WEB) AlertAction.FLAGGED else AlertAction.BLOCKED,
        source = source,
    )
}

fun buildFamilyAlert(message: String, result: CheckResult, names: List<String>, site: AlertSite, deviceLabel: String, action: AlertAction? = null): FamilyAlertFields? =
    buildFamilyAlert(message, result.verdict, result.category, result.source, names, site, deviceLabel, action)

/** "Ammi's phone flagged a fake prize message at 10:42" ([time] already includes "at ..."). */
fun alertHeadline(label: String, category: ScamCategory, action: AlertAction, time: String): String =
    "$label ${action.wire} ${CATEGORY_PHRASE.getValue(category)} $time".replace(Regex("""\s+"""), " ").jsTrim()

private val MONTHS = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
private const val DAY_MS = 86_400_000L

/**
 * "at 10:42" today, "yesterday at 10:42", otherwise "on 27 Nov at 10:42". 24-hour clock.
 * tzOffsetMinutes = minutes AHEAD of UTC (Pakistan: 300).
 */
fun alertTimePhrase(caughtAtMs: Long, nowMs: Long, tzOffsetMinutes: Int = 0): String {
    val shift = tzOffsetMinutes * 60_000L
    val local = Instant.ofEpochMilli(caughtAtMs + shift).atOffset(ZoneOffset.UTC)
    fun day(ms: Long) = Math.floorDiv(ms + shift, DAY_MS)
    val hhmm = "%02d:%02d".format(local.hour, local.minute)
    return when (day(nowMs) - day(caughtAtMs)) {
        0L -> "at $hhmm"
        1L -> "yesterday at $hhmm"
        else -> "on ${local.dayOfMonth} ${MONTHS[local.monthValue - 1]} at $hhmm"
    }
}

// ---- Join codes: 6 chars from the rules' alphabet (no I, L, O, 0, 1), stored without the dash.

const val JOIN_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
const val JOIN_CODE_LENGTH = 6

/** "k7q-4mp " -> "K7Q4MP" (case, spaces and dashes ignored); null when it can't be a valid code. */
fun normalizeJoinCode(input: String?): String? {
    val c = (input ?: "").uppercase().replace(jsRegex("""[\s-]""", "g"), "")
    return if (c.length == JOIN_CODE_LENGTH && c.all { it in JOIN_CODE_ALPHABET }) c else null
}

/** "K7Q4MP" -> "K7Q-4MP" for display. */
fun formatJoinCode(code: String): String = if (code.length == JOIN_CODE_LENGTH) "${code.take(3)}-${code.drop(3)}" else code

/**
 * The exact families/{id}/alerts document the apps write: core's masked fields plus `uid`, `caughtAt` (a Timestamp)
 * and `createdAt` (FieldValue.serverTimestamp()). Keys are exactly [ALERT_DOC_KEYS]. The snippet is re-checked.
 */
fun alertDoc(a: FamilyAlertFields, uid: String, caughtAt: Any, createdAt: Any): Map<String, Any> {
    require(uid.isNotBlank()) { "Not signed in" }
    if (!looksMaskedForUpload(a.maskedSnippet, ALERT_SNIPPET_MAX)) throw PrivacyViolation("Snippet is not masked.")
    return linkedMapOf(
        "category" to a.category.wire, "maskedSnippet" to a.maskedSnippet, "deviceLabel" to a.deviceLabel, "site" to a.site.wire,
        "action" to a.action.wire, "source" to a.source.wire, "uid" to uid, "caughtAt" to caughtAt, "createdAt" to createdAt,
    )
}
