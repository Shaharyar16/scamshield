package com.scamshield.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Parity of scam-wave alerts with packages/core/src/scamWave.ts. The golden is written by
 * `node --experimental-strip-types apps/android/tools/scamwave-golden.ts`: Remote Config parsing, the pick over
 * aggregated reports (10 report sets x 3 time zones x 9 configs), banner texts in en + ur and dismiss keys.
 */
class ScamWaveParityTest {
    private val golden: JsonObject by lazy {
        Json.parseToJsonElement(javaClass.getResourceAsStream("/parity/scamwave-golden.json")!!.readBytes().toString(Charsets.UTF_8)).jsonObject
    }

    private fun cfgOf(o: JsonObject) = ScamWaveConfig(o.getValue("enabled").jsonPrimitive.boolean, o.getValue("minReports").jsonPrimitive.int, o.string("category"))
    private fun cfgJson(c: ScamWaveConfig) = jObj("enabled" to j(c.enabled), "minReports" to j(c.minReports), "category" to j(c.category))

    @Test fun stringsNotesAndDefaultsAreIdentical() {
        val strings = golden.getValue("strings").jsonObject
        for (lang in UiLang.entries) {
            val s = SCAM_WAVE_STRINGS.getValue(lang)
            val got = mapOf("TITLE" to s.TITLE, "BODY_COUNT" to s.BODY_COUNT, "BODY_COUNT_ONE" to s.BODY_COUNT_ONE,
                "BODY_CONFIG" to s.BODY_CONFIG, "SEE_BOARD" to s.SEE_BOARD, "DISMISS" to s.DISMISS)
            assertEquals(lang.wire, strings.getValue(lang.wire).jsonObject.mapValues { it.value.jsonPrimitive.content }, got)
        }
        assertEquals(golden.getValue("notes").jsonObject.mapValues { it.value.jsonPrimitive.content }, SCAM_WAVE_UR_NOTES)
        assertEquals(cfgOf(golden.obj("defaults")), SCAM_WAVE_DEFAULTS)
    }

    @Test fun remoteConfigParsingIsIdentical() {
        for (e in golden.getValue("configCases").jsonArray) {
            val raw = e.jsonObject.obj("raw")
            fun prim(k: String): Any? = when (val p = raw.getValue(k)) {
                is JsonNull -> null
                is JsonPrimitive -> if (p.isString) p.content else p.booleanOrNull ?: p.double
                else -> error("bad raw")
            }
            val got = scamWaveConfigFrom(prim("enabled"), prim("minReports"), prim("category") as String?)
            assertEquals("config $raw", cfgOf(e.jsonObject.obj("out")), got)
        }
    }

    private fun report(o: JsonObject) = ReportLite(
        category = ScamCategory.of(o.string("category"))!!, maskedText = o.string("maskedText"),
        site = ReportSite.of(o.string("site"))!!, language = Language.of(o.string("language"))!!,
        createdAtMs = o.getValue("createdAtMs").jsonPrimitive.long, seed = (o["seed"] as? JsonPrimitive)?.booleanOrNull ?: false,
    )

    @Test fun pickOverAggregatedReportsIsIdentical() {
        val now = golden.getValue("now").jsonPrimitive.long
        val sets = golden.obj("reportSets").mapValues { (_, v) -> v.jsonArray.map { report(it.jsonObject) } }
        val cases = golden.getValue("pickCases").jsonArray
        var waves = 0
        for (e in cases) {
            val c = e.jsonObject
            val summary = aggregateReports(sets.getValue(c.string("set")), now, c.getValue("tz").jsonPrimitive.int)
            val got = pickScamWave(summary, cfgOf(c.obj("cfg")))
            val out = c.getValue("out")
            val label = "${c.string("set")} tz=${c.getValue("tz")} ${cfgJson(cfgOf(c.obj("cfg")))}"
            if (out is JsonNull) { assertNull(label, got); continue }
            waves++
            val o = out.jsonObject
            assertEquals(label, o.string("category"), got!!.category.wire)
            assertEquals(label, o.getValue("thisWeek").jsonPrimitive.int, got.thisWeek)
            assertEquals(label, o.getValue("lastWeek").jsonPrimitive.int, got.lastWeek)
            assertEquals(label, o.string("reason"), got.reason.wire)
        }
        assertTrue(cases.size >= 270 && waves > 50)
    }

    @Test fun bannerTextIsIdentical() {
        for (e in golden.getValue("textCases").jsonArray) {
            val c = e.jsonObject
            val wave = ScamWave(ScamCategory.of(c.string("category"))!!, c.getValue("thisWeek").jsonPrimitive.int, 0, ScamWaveReason.COMPUTED)
            val got = scamWaveText(wave, UiLang.of(c.string("lang"))!!)
            val o = c.obj("out")
            assertEquals(o.string("title"), got.title)
            assertEquals(o.string("body"), got.body)
            assertEquals(o.string("nextStep"), got.nextStep)
        }
    }

    @Test fun dismissKeysAreIdentical() {
        for (e in golden.getValue("dismissCases").jsonArray) {
            val c = e.jsonObject
            val got = scamWaveDismissKey(ScamCategory.of(c.string("category"))!!, c.getValue("now").jsonPrimitive.long, c.getValue("tz").jsonPrimitive.int)
            assertEquals("$c", c.string("out"), got)
        }
    }
}
