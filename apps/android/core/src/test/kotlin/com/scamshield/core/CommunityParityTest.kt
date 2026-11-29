package com.scamshield.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlinx.serialization.json.longOrNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Parity of the report flow, family alerts and the community board with packages/core/src/{report,family,community}.ts.
 * The golden is written by `node --experimental-strip-types apps/android/tools/community-golden.ts` from the TypeScript
 * core, including the exact Firestore documents the web / extension write (with markers for uid and timestamps).
 */
class CommunityParityTest {
    private val golden: JsonObject by lazy {
        Json.parseToJsonElement(javaClass.getResourceAsStream("/parity/community-golden.json")!!.readBytes().toString(Charsets.UTF_8)).jsonObject
    }

    private fun JsonObject.s(k: String) = getValue(k).jsonPrimitive.content
    private fun JsonElement.strings() = jsonArray.map { it.jsonPrimitive.content }
    private fun JsonElement?.isNull() = this == null || this is JsonNull

    // Markers the golden uses for what the app adds (see community-golden.ts).
    private val uid = "<uid>"
    private val server = "<serverTimestamp>"
    private fun ts(ms: Long) = mapOf("timestampMs" to ms)

    private fun toJson(v: Any?): JsonElement = when (v) {
        null -> JsonNull
        is String -> JsonPrimitive(v)
        is Number -> JsonPrimitive(v)
        is Boolean -> JsonPrimitive(v)
        is Map<*, *> -> JsonObject(v.entries.associate { (k, x) -> k.toString() to toJson(x) })
        is List<*> -> JsonArray(v.map { toJson(it) })
        else -> error("unexpected $v")
    }

    @Test fun docKeysMatch() {
        assertEquals(golden.getValue("reportDocKeys").strings(), REPORT_DOC_KEYS)
        assertEquals(golden.getValue("alertDocKeys").strings(), ALERT_DOC_KEYS)
    }

    @Test fun reportDraftsAndPayloadsForEveryFixture() {
        var docs = 0
        for (f in golden.getValue("reports").jsonArray.map { it.jsonObject }) {
            val text = f.s("text")
            val names = f.getValue("names").strings()
            val cat = ScamCategory.of(f.s("category"))!!
            val lang = Language.of(f.s("language"))!!
            for ((key, hidden) in listOf("plain" to emptyList(), "withHidden" to f.getValue("hidden").strings())) {
                val exp = f.getValue(key).jsonObject
                val id = "${f.s("id")}/$key"
                if ("error" in exp) {
                    try { buildReport(text, names, cat, lang, hidden); error("$id: expected ${exp.s("error")}") } catch (e: PrivacyViolation) { assertEquals(id, exp.s("error"), "PrivacyViolation") }
                    continue
                }
                val d = buildReport(text, names, cat, lang, hidden)
                assertEquals(id, exp.s("maskedText"), d.maskedText)
                assertEquals(id, exp.getValue("truncated").jsonPrimitive.boolean, d.truncated)
                assertEquals(id, exp.getValue("hasLongNumber").jsonPrimitive.boolean, d.hasLongNumber)
                assertEquals(id, exp.getValue("residualNames").strings(), d.residualNames)
                assertEquals(id, exp.getValue("map").jsonArray.map { it.jsonArray.let { p -> p[0].jsonPrimitive.content to p[1].jsonPrimitive.content } }, d.map.entries.map { it.key to it.value })
                assertEquals(id, exp.s("category"), d.category.wire)
                assertEquals(id, exp.s("language"), d.language.wire)
                when (val r = toReportFields(d, "sms")) {
                    is ReportFieldsResult.Ok -> { assertEquals(id, exp.getValue("doc"), toJson(reportDoc(r.fields, uid, server))); docs++ }
                    is ReportFieldsResult.Refused -> { assertTrue(id, exp["doc"].isNull()); assertEquals(id, exp.s("refusal"), r.reason.wire) }
                }
                val bad = toReportFields(d, "notification")
                assertEquals(id, exp["badSite"]?.jsonPrimitive?.contentOrNull, (bad as? ReportFieldsResult.Refused)?.reason?.wire)
            }
        }
        assertTrue("most fixtures make a report document", docs > 200)
    }

    @Test fun familyAlertsAndPayloadsForEveryFixture() {
        val label = golden.s("deviceLabel")
        val caughtAt = golden.getValue("caughtAt").jsonPrimitive.long
        var built = 0
        for (f in golden.getValue("alerts").jsonArray.map { it.jsonObject }) {
            val verdict = Verdict.of(f.s("verdict"))!!
            val cat = ScamCategory.of(f.s("category"))!!
            val source = Source.entries.first { it.wire == f.s("source") }
            val names = f.getValue("names").strings()
            for ((key, site, action) in listOf(Triple("web", AlertSite.WEB, AlertAction.FLAGGED), Triple("whatsapp", AlertSite.WHATSAPP, null))) {
                val exp = f[key]
                val id = "${f.s("id")}/$key"
                val got = buildFamilyAlert(f.s("text"), verdict, cat, source, names, site, "  $label ", action)
                if (exp.isNull()) { assertEquals(id, null, got); continue }
                val o = exp!!.jsonObject
                assertTrue(id, "error" !in o)
                val doc = alertDoc(got!!, uid, ts(caughtAt), server)
                assertEquals(id, o.getValue("doc"), toJson(doc))
                assertEquals(id, ALERT_DOC_KEYS, doc.keys.toList())
                built++
            }
        }
        assertEquals("54 scam fixtures x 2 sites", 108, built)
    }

    @Test fun reportProblemsMirrorTheRules() {
        for (p in golden.getValue("problems").jsonArray.map { it.jsonObject }) {
            fun v(k: String): Any? = p[k].let { e -> if (e.isNull()) null else e!!.jsonPrimitive.let { it.contentOrNull?.takeIf { _ -> it.isString } ?: it.longOrNull?.toInt() ?: it.booleanOrNull } }
            assertEquals(p.toString().take(80), p["problem"]?.jsonPrimitive?.contentOrNull, reportProblem(v("category"), v("maskedText"), v("site"), v("language"))?.wire)
        }
    }

    @Test fun deviceLabelsAndJoinCodes() {
        for (l in golden.getValue("labels").jsonArray.map { it.jsonObject }) assertEquals(l.s("label"), l.getValue("valid").jsonPrimitive.boolean, isValidDeviceLabel(l.s("label")))
        for (c in golden.getValue("codes").jsonArray.map { it.jsonObject }) {
            val n = normalizeJoinCode(c.s("input"))
            assertEquals(c.s("input"), c["normalized"]?.jsonPrimitive?.contentOrNull, n)
            assertEquals(c.s("input"), c.s("formatted"), formatJoinCode(n ?: c.s("input")))
        }
    }

    @Test fun headlinesPhrasesAndTimes() {
        for (h in golden.getValue("headlines").jsonArray.map { it.jsonObject }) {
            val action = AlertAction.entries.first { it.wire == h.s("action") }
            assertEquals(h.s("headline"), alertHeadline(" Ammi’s  phone", ScamCategory.of(h.s("category"))!!, action, "at 10:42"))
        }
        for (p in golden.getValue("categoryPhrase").jsonArray) assertEquals(p.jsonArray[1].jsonPrimitive.content, CATEGORY_PHRASE.getValue(ScamCategory.of(p.jsonArray[0].jsonPrimitive.content)!!))
        for (t in golden.getValue("times").jsonArray.map { it.jsonObject }) {
            assertEquals(t.toString(), t.s("phrase"), alertTimePhrase(t.getValue("caughtAt").jsonPrimitive.long, t.getValue("now").jsonPrimitive.long, t.getValue("tz").jsonPrimitive.int))
        }
    }

    @Test fun trendsAndPercents() {
        for (t in golden.getValue("trends").jsonArray.map { it.jsonObject }) {
            val (trend, text) = trendFor(t.getValue("thisWeek").jsonPrimitive.int, t.getValue("lastWeek").jsonPrimitive.int)
            assertEquals(t.toString(), t.s("trend"), trend.wire)
            assertEquals(t.toString(), t.s("trendText"), text)
        }
        for (p in golden.getValue("percents").jsonArray.map { it.jsonObject }) {
            val counts = p.getValue("counts").jsonArray.map { ReportSite.of(it.jsonArray[0].jsonPrimitive.content)!! to it.jsonArray[1].jsonPrimitive.int }
            assertEquals(p.toString(), p.getValue("out"), toJson(sitePercents(counts).map { mapOf("site" to it.site.wire, "count" to it.count, "percent" to it.percent) }))
        }
    }

    private fun lite(o: JsonObject) = ReportLite(
        ScamCategory.of(o.s("category"))!!, o.s("maskedText"), ReportSite.of(o.s("site"))!!, Language.of(o.s("language"))!!,
        o.getValue("createdAtMs").jsonPrimitive.long, seed = o["seed"]?.jsonPrimitive?.booleanOrNull == true,
    )

    private fun liteJson(r: ReportLite): Map<String, Any?> = linkedMapOf<String, Any?>(
        "category" to r.category.wire, "maskedText" to r.maskedText, "site" to r.site.wire, "language" to r.language.wire, "createdAtMs" to r.createdAtMs,
    ).also { if (r.seed) it["seed"] = true }

    @Test fun aggregation() {
        for (a in golden.getValue("aggregates").jsonArray.map { it.jsonObject }) {
            val reports = a.getValue("reports").jsonArray.map { lite(it.jsonObject) }
            val out = aggregateReports(reports, a.getValue("now").jsonPrimitive.long, a.getValue("tz").jsonPrimitive.int)
            val got = mapOf(
                "rows" to out.rows.map {
                    linkedMapOf("category" to it.category.wire, "thisWeek" to it.thisWeek, "lastWeek" to it.lastWeek, "trend" to it.trend.wire,
                        "trendText" to it.trendText, "daily" to it.daily, "example" to it.example)
                },
                "sites" to out.sites.map { mapOf("site" to it.site.wire, "count" to it.count, "percent" to it.percent) },
                "total" to out.total, "seedCount" to out.seedCount,
            )
            assertEquals(a.s("name"), a.getValue("out"), toJson(got))
        }
    }

    @Test fun reportLiteFromDocs() {
        for (d in golden.getValue("reportLite").jsonArray.map { it.jsonObject }) {
            val data = d.getValue("data").jsonObject.mapValues { (_, v) -> v.jsonPrimitive.let { p -> if (p.isString) p.content else p.booleanOrNull ?: p.longOrNull } }
            val out = reportLiteFrom(data, d["createdAtMs"]?.jsonPrimitive?.longOrNull)
            assertEquals(d.toString(), d["out"].let { if (it.isNull()) JsonNull else it }, out?.let { toJson(liteJson(it)) } ?: JsonNull)
        }
    }

    @Test fun sparklinesAndLabels() {
        for (s in golden.getValue("sparks").jsonArray.map { it.jsonObject }) {
            assertEquals(s.toString(), s.s("points"), sparklinePoints(s.getValue("daily").jsonArray.map { it.jsonPrimitive.int }))
        }
        for (p in golden.getValue("siteLabel").jsonArray) assertEquals(p.jsonArray[1].jsonPrimitive.content, SITE_LABEL.getValue(ReportSite.of(p.jsonArray[0].jsonPrimitive.content)!!))
        val cl = golden.getValue("communityLabel").jsonArray
        assertEquals(cl.size, COMMUNITY_LABEL.size)
        for (p in cl) {
            val l = COMMUNITY_LABEL.getValue(ScamCategory.of(p.jsonArray[0].jsonPrimitive.content)!!)
            assertEquals(p.jsonArray[1].jsonObject.s("title"), l.title)
            assertEquals(p.jsonArray[1].jsonObject.s("subtitle"), l.subtitle)
        }
    }

    @Test fun noFixturePiiInAnyFirestorePayload() {
        // Tripwire for Firestore: every report and alert document built from every fixture (with and without the
        // fixture names known) has none of the fixture's PII and no 7+ digit run (even split by spaces, dots or dashes).
        val longDigits = Regex("""(?:[0-9۰-۹٠-٩][\s.\-]*){6,}[0-9۰-۹٠-٩]""")
        for (f in Fixtures.all) {
            val known = f.pii.filter { !Regex("[0-9۰-۹@]").containsMatchIn(it) }
            for (names in listOf(known, emptyList())) {
                val payloads = mutableListOf<String>()
                runCatching { buildReport(f.text, names, ScamCategory.of(f.category) ?: ScamCategory.OTHER, Language.of(f.lang) ?: Language.EN) }.getOrNull()?.let { d ->
                    (toReportFields(d, "sms") as? ReportFieldsResult.Ok)?.let { payloads += reportDoc(it.fields, "u", "t").values.joinToString("\n") }
                }
                runCatching {
                    buildFamilyAlert(f.text, Verdict.SCAM, ScamCategory.of(f.category) ?: ScamCategory.OTHER, Source.RULES, names, AlertSite.WEB, "Ammi’s phone", AlertAction.FLAGGED)
                }.getOrNull()?.let { payloads += alertDoc(it, "u", "t", "t").values.joinToString("\n") }
                for (p in payloads) {
                    assertFalse("${f.id}: 7+ digits in $p", longDigits.containsMatchIn(p))
                    // Without the fixture's names a name may survive (the user's "Anything else to hide?" covers that);
                    // numbers, accounts and emails never may.
                    for (pii in f.pii) if (names.isNotEmpty() || Regex("[0-9۰-۹@]").containsMatchIn(pii)) assertFalse("${f.id}: '$pii' in $p", leaks(p, pii))
                }
            }
        }
    }
}
