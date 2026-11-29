package com.scamshield.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.double
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Parity of the UI-language fixed texts with packages/core/src/i18n.ts. The golden is written by
 * `node --experimental-strip-types apps/android/tools/i18n-golden.ts`: the whole CORE_STRINGS table in both languages
 * plus every labelsFor() function over every category, verdict, confidence step, signal id, site, latency sample,
 * mask token and family headline. Strings must be byte-identical.
 */
class I18nParityTest {
    private val golden: JsonObject by lazy {
        Json.parseToJsonElement(javaClass.getResourceAsStream("/parity/i18n-golden.json")!!.readBytes().toString(Charsets.UTF_8)).jsonObject
    }

    private fun lang(w: String) = UiLang.of(w)!!
    private fun JsonElement.s(): String = jsonPrimitive.content
    private fun JsonElement.sOrNull(): String? = if (this is JsonNull) null else jsonPrimitive.contentOrNull
    private fun JsonObject.s(k: String) = getValue(k).s()
    private fun pairs(cases: JsonObject, key: String): List<Pair<JsonElement, JsonElement>> =
        cases.getValue(key).jsonArray.map { it.jsonArray[0] to it.jsonArray[1] }

    private fun cases(w: String) = golden.getValue("cases").jsonObject.getValue(w).jsonObject

    @Test fun languagesAndMeta() {
        assertEquals(listOf("en", "ur"), golden.getValue("langs").jsonArray.map { it.s() })
        for (w in listOf("en", "ur")) {
            val l = lang(w)
            val meta = cases(w).getValue("meta").jsonObject
            assertEquals(meta.s("lang"), l.wire)
            assertEquals(meta.s("dir"), l.dir)
            assertEquals(meta.s("nativeName"), l.nativeName)
            assertEquals(cases(w).s("dir"), l.dir)
            assertEquals(l, labelsFor(l).lang)
        }
        assertEquals(UiLang.EN, UiLang.DEFAULT)
    }

    @Test fun coreStringTablesAreIdentical() {
        for (w in listOf("en", "ur")) {
            val want = golden.getValue("coreStrings").jsonObject.getValue(w).jsonObject.mapValues { it.value.s() }
            val got = CORE_STRINGS.getValue(lang(w)).flatMap { (g, m) -> m.map { (k, v) -> "$g.$k" to v } }.toMap()
            assertEquals("missing in Kotlin ($w)", emptySet<String>(), want.keys - got.keys)
            assertEquals("extra in Kotlin ($w)", emptySet<String>(), got.keys - want.keys)
            for ((k, v) in want) assertEquals("$w $k", v, got[k])
        }
        val notes = golden.getValue("notes").jsonObject.mapValues { it.value.s() }
        assertEquals(notes, CORE_UR_NOTES)
    }

    @Test fun everyLabelFunctionMatches() {
        var n = 0
        for (w in listOf("en", "ur")) {
            val L = labelsFor(lang(w))
            val c = cases(w)
            fun eq(what: String, want: String?, got: String?) { assertEquals("$w $what", want, got); n++ }
            for ((k, v) in pairs(c, "categoryLabel")) eq("category ${k.s()}", v.s(), L.categoryLabel(ScamCategory.of(k.s())!!))
            for ((k, v) in pairs(c, "verdictStamp")) eq("stamp ${k.s()}", v.s(), L.verdictStamp(Verdict.of(k.s())!!))
            for (o in c.getValue("stampFor").jsonArray.map { it.jsonObject }) {
                val st = L.stampFor(Verdict.of(o.s("verdict"))!!, o.getValue("confidence").jsonPrimitive.double)
                eq("stampFor big $o", o.s("big"), st.big)
                eq("stampFor small $o", o.s("small"), st.small)
                eq("stampFor tone $o", o.s("tone"), st.tone.name.lowercase())
            }
            for ((k, v) in pairs(c, "confidenceLabel")) eq("confidence ${k}", v.s(), L.confidenceLabel(k.jsonPrimitive.double))
            for ((k, v) in pairs(c, "defaultNextStep")) eq("default ${k.s()}", v.sOrNull(), L.defaultNextStep(Verdict.of(k.s())!!))
            for (o in c.getValue("nextStepFor").jsonArray.map { it.jsonObject }) {
                eq("next ${o.s("verdict")} ${o.s("category")}", o.getValue("text").sOrNull(), L.nextStepFor(Verdict.of(o.s("verdict"))!!, ScamCategory.of(o.s("category"))!!))
            }
            for ((k, v) in pairs(c, "signalLabel")) eq("signal ${k.s()}", v.s(), L.signalLabel(k.s()))
            for ((k, v) in pairs(c, "languageLabel")) eq("language ${k.s()}", v.s(), L.languageLabel(Language.of(k.s())!!))
            for ((k, v) in pairs(c, "siteLabel")) eq("site ${k.s()}", v.s(), L.siteLabel(ReportSite.of(k.s())!!))
            for ((k, v) in pairs(c, "communityLabel")) {
                val got = L.communityLabel(ScamCategory.of(k.s())!!)
                eq("community title ${k.s()}", v.jsonObject.s("title"), got.title)
                eq("community subtitle ${k.s()}", v.jsonObject.s("subtitle"), got.subtitle)
            }
            for ((k, v) in pairs(c, "screenshotAreaLabel")) eq("area ${k.s()}", v.s(), L.screenshotAreaLabel(ScreenshotArea.of(k.s())!!))
            for ((k, v) in pairs(c, "screenshotStamp")) {
                val got = L.screenshotStamp(EditSignal.entries.first { it.wire == k.s() })
                eq("shot big ${k.s()}", v.jsonObject.s("big"), got.big)
                eq("shot small ${k.s()}", v.jsonObject.s("small"), got.small)
                eq("shot tone ${k.s()}", v.jsonObject.s("tone"), got.tone.name.lowercase())
            }
            for ((k, v) in pairs(c, "formatLatency")) eq("latency $k", v.s(), L.formatLatency(k.jsonPrimitive.double))
            for ((k, v) in pairs(c, "formatLatencyIn")) eq("latencyIn $k", v.s(), L.formatLatencyIn(k.jsonPrimitive.double))
            for ((k, v) in pairs(c, "placeholderLabel")) eq("placeholder ${k.s()}", v.s(), L.placeholderLabel(k.s()))
            for ((k, v) in pairs(c, "placeholderAria")) eq("aria ${k.s()}", v.s(), L.placeholderAria(k.s()))
            for (o in c.getValue("splitMasked").jsonArray.map { it.jsonObject }) {
                val want = o.getValue("parts").jsonArray.map { it.jsonObject }
                val got = L.splitMasked(o.s("masked"))
                assertEquals("$w split ${o.s("masked")}", want.size, got.size)
                for ((p, g) in want.zip(got)) {
                    eq("split text", p.s("text"), g.text)
                    eq("split kind", p["kind"]?.s(), g.placeholder?.kind)
                    eq("split label", p["label"]?.s(), g.placeholder?.label)
                    eq("split aria", p["aria"]?.s(), g.placeholder?.aria)
                }
            }
            for ((k, v) in pairs(c, "categoryPhrase")) eq("phrase ${k.s()}", v.s(), L.categoryPhrase(ScamCategory.of(k.s())!!))
            for (o in c.getValue("alertHeadline").jsonArray.map { it.jsonObject }) {
                val action = AlertAction.entries.first { it.wire == o.s("action") }
                eq("headline $o", o.s("headline"), L.alertHeadline(o.s("label"), ScamCategory.of(o.s("category"))!!, action, o.s("time")))
            }
        }
        assertTrue("compared $n values", n > 1500)
    }

    @Test fun invalidLatencyIsEmptyInBothLanguages() {
        for (l in UiLang.entries) {
            assertEquals("", labelsFor(l).formatLatency(Double.NaN))
            assertEquals("", labelsFor(l).formatLatencyIn(Double.POSITIVE_INFINITY))
        }
    }

    @Test fun everySignalIdHasAnUrduSentence() {
        val ur = CORE_STRINGS.getValue(UiLang.UR).getValue("SIGNAL_LABEL")
        assertEquals(SIGNAL_LABEL.keys, ur.keys)
    }
}
