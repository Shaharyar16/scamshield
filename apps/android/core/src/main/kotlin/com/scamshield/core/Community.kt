package com.scamshield.core

import java.math.BigDecimal
import java.math.RoundingMode

// Port of packages/core/src/community.ts: the "Scams this week" aggregation. Pure.

data class ReportLite(
    val category: ScamCategory,
    val maskedText: String,
    val site: ReportSite,
    val language: Language,
    val createdAtMs: Long,
    val seed: Boolean = false,
)

enum class Trend(val wire: String) { UP("up"), DOWN("down"), SAME("same"), NEW("new") }

data class CommunityRow(
    val category: ScamCategory,
    val thisWeek: Int,
    val lastWeek: Int,
    val trend: Trend,
    /** "new this week", "up 48%", "down 9%", "up from 1", "down from 3", "same as last week" */
    val trendText: String,
    /** Reports per local day, oldest first; daily[6] = today. */
    val daily: List<Int>,
    /** Newest this-week maskedText (else newest last-week). */
    val example: String,
)

data class SiteShare(val site: ReportSite, val count: Int, val percent: Int)

data class CommunitySummary(
    val rows: List<CommunityRow>,
    /** Sites with count > 0 over all 14 days; percents sum to exactly 100 (largest remainder). */
    val sites: List<SiteShare>,
    val total: Int,
    val seedCount: Int,
)

private const val DAY = 86_400_000L
private val SITE_ORDER = listOf(ReportSite.WHATSAPP, ReportSite.SMS, ReportSite.GMAIL, ReportSite.WEB, ReportSite.OTHER)

/** "Where they arrive" labels on the community board. */
val SITE_LABEL: Map<ReportSite, String> = mapOf(
    ReportSite.WHATSAPP to "WhatsApp", ReportSite.SMS to "SMS", ReportSite.GMAIL to "Email", ReportSite.WEB to "Websites", ReportSite.OTHER to "Other",
)

data class CommunityLabel(val title: String, val subtitle: String)

/** Community board titles and subtitles (shorter design titles). */
val COMMUNITY_LABEL: Map<ScamCategory, CommunityLabel> = mapOf(
    ScamCategory.FAKE_PRIZE to CommunityLabel("Fake prize draw", "Asks for CNIC and a code"),
    ScamCategory.ACCOUNT_BLOCKED to CommunityLabel("Account blocked", "Fake link, asks for PIN"),
    ScamCategory.FAMILY_EMERGENCY to CommunityLabel("Family emergency", "New number, urgent money"),
    ScamCategory.COURIER_FEE to CommunityLabel("Courier fee", "Pay to release a parcel"),
    ScamCategory.FAKE_JOB to CommunityLabel("Fake job offer", "Asks for a joining fee"),
    ScamCategory.FAKE_PAYMENT to CommunityLabel("Fake payment proof", "A screenshot instead of money"),
    ScamCategory.INVESTMENT to CommunityLabel("Too-good investment", "Promises guaranteed profit"),
    ScamCategory.PHISHING_LINK to CommunityLabel("Fake login link", "Steals passwords and card details"),
    ScamCategory.OTHER to CommunityLabel("Other scams", "Doesn’t fit a known pattern"),
)




/** Trend words. Never colour alone: the words carry the meaning. */
fun trendFor(thisWeek: Int, lastWeek: Int): Pair<Trend, String> {
    if (lastWeek == 0 && thisWeek > 0) return Trend.NEW to "new this week"
    if (thisWeek == lastWeek) return Trend.SAME to "same as last week"
    val trend = if (thisWeek > lastWeek) Trend.UP else Trend.DOWN
    if (thisWeek >= 3 && lastWeek >= 3) return trend to "${trend.wire} ${jsRound((Math.abs(thisWeek - lastWeek).toDouble() / lastWeek) * 100)}%"
    return trend to "${trend.wire} from $lastWeek"
}

/** Percentages that sum to 100: largest remainder; ties to the higher count, then site order. */
fun sitePercents(counts: List<Pair<ReportSite, Int>>): List<SiteShare> {
    val total = counts.sumOf { it.second }
    if (total == 0) return emptyList()
    class Row(val site: ReportSite, val count: Int, var percent: Int, val rem: Double)
    val rows = counts.filter { it.second > 0 }.map { (site, count) ->
        val exact = (count.toDouble() / total) * 100
        Row(site, count, Math.floor(exact).toInt(), exact - Math.floor(exact))
    }
    var left = 100 - rows.sumOf { it.percent }
    val order = rows.sortedWith(compareByDescending<Row> { it.rem }.thenByDescending { it.count }.thenBy { SITE_ORDER.indexOf(it.site) })
    for (r in order) {
        if (left <= 0) break
        if (r.rem > 0) { r.percent++; left-- }
    }
    return rows.sortedWith(compareByDescending<Row> { it.count }.thenBy { SITE_ORDER.indexOf(it.site) }).map { SiteShare(it.site, it.count, it.percent) }
}

/**
 * This week = the last 7 local calendar days including today; last week = the 7 before.
 * tzOffsetMinutes = minutes AHEAD of UTC (Pakistan: 300).
 */
fun aggregateReports(reports: List<ReportLite>, now: Long, tzOffsetMinutes: Int = 0): CommunitySummary {
    val shift = tzOffsetMinutes * 60_000L
    fun dayOf(ms: Long) = Math.floorDiv(ms + shift, DAY)
    val today = dayOf(now)
    val recent = reports.map { it to (today - dayOf(it.createdAtMs)) }.filter { (_, ago) -> ago in 0..13 }

    class Acc(var thisWeek: Int = 0, var lastWeek: Int = 0, val daily: IntArray = IntArray(7), var newestThis: ReportLite? = null, var newestLast: ReportLite? = null)
    val byCat = LinkedHashMap<ScamCategory, Acc>()
    for ((r, ago) in recent) {
        val e = byCat.getOrPut(r.category) { Acc() }
        if (ago <= 6) {
            e.thisWeek++
            e.daily[(6 - ago).toInt()]++
            if (e.newestThis == null || r.createdAtMs > e.newestThis!!.createdAtMs) e.newestThis = r
        } else {
            e.lastWeek++
            if (e.newestLast == null || r.createdAtMs > e.newestLast!!.createdAtMs) e.newestLast = r
        }
    }

    val rows = byCat.entries.map { (category, e) ->
        val (trend, text) = trendFor(e.thisWeek, e.lastWeek)
        CommunityRow(category, e.thisWeek, e.lastWeek, trend, text, e.daily.toList(), (e.newestThis ?: e.newestLast)?.maskedText ?: "")
    }.sortedWith(
        compareByDescending<CommunityRow> { it.thisWeek }.thenByDescending { it.lastWeek }.thenBy { CATEGORIES.indexOf(it.category.wire) },
    )

    val siteCounts = SITE_ORDER.map { site -> site to recent.count { it.first.site == site } }
    return CommunitySummary(rows, sitePercents(siteCounts), recent.size, recent.count { it.first.seed })
}

/**
 * Map a Firestore report doc to [ReportLite]. Tolerant of extra fields (seed docs carry `seed: true`,
 * `uid: "seed"`); returns null for anything malformed so one bad doc can't break the board.
 * [createdAtMs] comes from the app (`doc.getTimestamp("createdAt")?.toDate()?.time`); pending server timestamps -> null.
 */
fun reportLiteFrom(data: Map<String, Any?>, createdAtMs: Long?): ReportLite? {
    val cat = data["category"] as? String ?: return null
    if (cat == "none" || cat !in CATEGORIES) return null
    val text = data["maskedText"] as? String
    if (text.isNullOrEmpty()) return null
    val site = ReportSite.of(data["site"] as? String) ?: return null
    if (createdAtMs == null) return null
    val lang = Language.of(data["language"] as? String) ?: Language.OTHER
    return ReportLite(ScamCategory.of(cat)!!, text, site, lang, createdAtMs, seed = data["seed"] == true)
}

/** JS Number.prototype.toFixed(1) for the finite values a sparkline produces. */
private fun toFixed1(x: Double): String = BigDecimal(x).setScale(1, RoundingMode.HALF_UP).toPlainString()

/** SVG-style polyline points for a 96x30 sparkline of [daily] (oldest left), same as the web. */
fun sparklinePoints(daily: List<Int>, width: Double = 96.0, height: Double = 30.0, pad: Double = 2.0): String {
    val max = maxOf(1, daily.maxOrNull() ?: 0).toDouble()
    val step = if (daily.size > 1) (width - pad * 2) / (daily.size - 1) else 0.0
    return daily.mapIndexed { i, v -> "${toFixed1(pad + i * step)},${toFixed1(height - pad - (v / max) * (height - pad * 2))}" }.joinToString(" ")
}
