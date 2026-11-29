package com.scamshield.core

// Port of packages/core/src/report.ts: the masked report the user previews and the exact Firestore fields
// firestore.rules accepts on reports/{id}. Pure: the app adds createdAt (serverTimestamp()) and uid.

/** Where a reported message arrived. The values firestore.rules allow on reports/{id}.site. */
enum class ReportSite(val wire: String) {
    WHATSAPP("whatsapp"), GMAIL("gmail"), SMS("sms"), WEB("web"), OTHER("other");
    companion object { fun of(s: String?): ReportSite? = entries.firstOrNull { it.wire == s } }
}

const val REPORT_MAX = 500
val REPORT_SITES: List<String> = ReportSite.entries.map { it.wire }
val REPORT_LANGUAGES: List<String> = Language.entries.map { it.wire }

/** Exactly the keys firestore.rules accepts on reports/{id} (hasOnly). */
val REPORT_DOC_KEYS: List<String> = listOf("category", "maskedText", "site", "language", "createdAt", "uid")

data class ReportDraft(
    /** What the user previews: byte-for-byte what will be written. */
    val maskedText: String,
    val truncated: Boolean,
    /** True when Firestore would reject it (7+ digits after removing spaces/dots/dashes, or an email). */
    val hasLongNumber: Boolean,
    /** Capitalised words left that may be names the detector missed. */
    val residualNames: List<String>,
    /** placeholder -> original. Client only; never written. */
    val map: Map<String, String>,
    /** Never NONE ("none" becomes "other"). */
    val category: ScamCategory,
    val language: Language,
)

/** The report fields core builds. The app adds `createdAt: serverTimestamp()` and `uid`. */
data class ReportFields(val category: ScamCategory, val maskedText: String, val site: ReportSite, val language: Language)

/**
 * Mask a message for sharing. [names] = the check's names plus any words the user chose to hide.
 * Throws [PrivacyViolation] if a known PII value survives masking.
 */
fun buildReport(text: String, names: List<String>, category: ScamCategory, language: Language, hiddenWords: List<String> = emptyList()): ReportDraft {
    val r = maskText(text, names, hiddenWords)
    val cut = truncateMasked(r.masked, REPORT_MAX)
    if (containsPii(cut.text, r.map)) throw PrivacyViolation("Report still contains private details; refusing to share.")
    return ReportDraft(
        maskedText = cut.text,
        truncated = cut.truncated,
        hasLongNumber = !looksMaskedForUpload(cut.text.ifEmpty { "x" }, REPORT_MAX),
        residualNames = residualNameRisk(cut.text),
        map = r.map,
        category = if (category == ScamCategory.NONE) ScamCategory.OTHER else category,
        language = language,
    )
}

fun buildReport(text: String, names: List<String>, result: CheckResult, hiddenWords: List<String> = emptyList()): ReportDraft =
    buildReport(text, names, result.category, result.language, hiddenWords)

enum class ReportRefusal(val wire: String) {
    EMPTY("empty"), HAS_LONG_NUMBER("has_long_number"), TOO_LONG("too_long"), BAD_SITE("bad_site"), BAD_CATEGORY("bad_category"), BAD_LANGUAGE("bad_language"),
}

/** Fields ready for the write, or why they can't be written (the same checks as the rules). */
sealed interface ReportFieldsResult {
    data class Ok(val fields: ReportFields) : ReportFieldsResult
    data class Refused(val reason: ReportRefusal) : ReportFieldsResult
}

fun toReportFields(maskedText: String, category: String, language: String, site: String): ReportFieldsResult {
    val reason = reportProblem(category, maskedText, site, language)
    if (reason != null) return ReportFieldsResult.Refused(reason)
    return ReportFieldsResult.Ok(ReportFields(ScamCategory.of(category)!!, maskedText, ReportSite.of(site)!!, Language.of(language)!!))
}

fun toReportFields(draft: ReportDraft, site: String): ReportFieldsResult = toReportFields(draft.maskedText, draft.category.wire, draft.language.wire, site)

/** First rule a report's fields break, or null. Mirrors isValidReport in firestore.rules (minus createdAt/uid). */
fun reportProblem(category: Any?, maskedText: Any?, site: Any?, language: Any?): ReportRefusal? {
    if (maskedText !is String || maskedText.isEmpty()) return ReportRefusal.EMPTY
    if (maskedText.length > REPORT_MAX) return ReportRefusal.TOO_LONG
    if (!looksMaskedForUpload(maskedText, REPORT_MAX)) return ReportRefusal.HAS_LONG_NUMBER
    if (category !is String || category == "none" || category !in CATEGORIES) return ReportRefusal.BAD_CATEGORY
    if (site !is String || site !in REPORT_SITES) return ReportRefusal.BAD_SITE
    if (language !is String || language !in REPORT_LANGUAGES) return ReportRefusal.BAD_LANGUAGE
    return null
}

/**
 * The exact reports/{id} document the apps write: core's fields plus `uid` and `createdAt` (the caller passes
 * FieldValue.serverTimestamp()). Keys are exactly [REPORT_DOC_KEYS]; same as the web and extension writers.
 */
fun reportDoc(f: ReportFields, uid: String, createdAt: Any): Map<String, Any> {
    require(uid.isNotBlank()) { "Not signed in" }
    return linkedMapOf(
        "category" to f.category.wire, "maskedText" to f.maskedText, "site" to f.site.wire, "language" to f.language.wire,
        "uid" to uid, "createdAt" to createdAt,
    )
}
