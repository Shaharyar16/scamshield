package com.scamshield.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Parity of "Read this to me" with packages/core/src/spoken.ts. The golden is written by
 * `node --experimental-strip-types apps/android/tools/spoken-golden.ts`: SPOKEN_STRINGS, speakableText, ~1,000
 * spokenSummary inputs (every verdict × category × confidence step in en + ur, screenshots with every edit signal,
 * second-opinion steps, placeholders, numbers past ten, every fixture read by an online voice) and pickVoice.
 * Sentences must be byte-identical.
 */
class SpokenParityTest {
    private val golden: JsonObject by lazy {
        Json.parseToJsonElement(javaClass.getResourceAsStream("/parity/spoken-golden.json")!!.readBytes().toString(Charsets.UTF_8)).jsonObject
    }

    private fun lang(w: String) = UiLang.of(w)!!
    private fun JsonObject.str(k: String): String? = (this[k] as? JsonPrimitive)?.content
    private fun JsonObject.strs(k: String): List<String>? = (this[k] as? JsonArray)?.map { it.jsonPrimitive.content }

    private fun input(o: JsonObject) = SpokenInput(
        verdict = Verdict.of(o.str("verdict"))!!,
        confidence = o.getValue("confidence").jsonPrimitive.double,
        category = o.str("category")?.let { ScamCategory.of(it)!! },
        categoryLabel = o.str("categoryLabel"),
        kind = if (o.str("kind") == "screenshot") SpokenKind.SCREENSHOT else SpokenKind.MESSAGE,
        editSignal = o.str("editSignal")?.let { w -> EditSignal.entries.first { it.wire == w } },
        stampSmall = o.str("stampSmall"),
        nextStep = o.str("nextStep"),
        detail = o.str("detail"),
        reasons = o.strs("reasons"),
        redFlagReasons = (o["redFlags"] as? JsonArray)?.map { it.jsonObject.getValue("reason").jsonPrimitive.content },
        steps = o.strs("steps"),
    )

    private fun opts(o: JsonObject?) = if (o == null) SpokenOptions() else SpokenOptions(
        online = (o["online"] as? JsonPrimitive)?.booleanOrNull ?: false,
        names = o.strs("names") ?: emptyList(),
    )

    @Test fun spokenStringsAreIdentical() {
        val strings = golden.getValue("strings").jsonObject
        for (w in listOf("en", "ur")) {
            val want = strings.getValue(w).jsonObject
            val got = SPOKEN_STRINGS.getValue(lang(w))
            val stamp = want.getValue("STAMP").jsonObject
            for (v in Verdict.entries) assertEquals("$w stamp $v", stamp.getValue(v.wire).jsonPrimitive.content, got.stamp.getValue(v))
            assertEquals(want.str("WARNING_SIGNS"), got.warningSigns)
            assertEquals(want.str("WHAT_TO_DO"), got.whatToDo)
            assertEquals(want.strs("NUMBER"), got.number)
            assertEquals(want.str("NUMBERED"), got.numbered)
            assertEquals(want.getValue("PLACEHOLDER").jsonObject.mapValues { it.value.jsonPrimitive.content }, got.placeholder)
        }
        assertEquals(golden.getValue("notes").jsonObject.mapValues { it.value.jsonPrimitive.content }, SPOKEN_UR_NOTES)
    }

    @Test fun speakableTextIsIdentical() {
        for (row in golden.getValue("speakable").jsonArray) {
            val (text, w, out) = row.jsonArray.map { it.jsonPrimitive.content }
            assertEquals("speakable($w): $text", out, speakableText(text, lang(w)))
        }
    }

    @Test fun everySummaryIsByteIdentical() {
        val cases = golden.getValue("summaries").jsonArray
        assertTrue("golden has cases", cases.size > 900)
        var n = 0
        for (e in cases) {
            val c = e.jsonObject
            val l = lang(c.str("lang")!!)
            val got = spokenSummary(input(c.getValue("input").jsonObject), l, opts(c["opts"] as? JsonObject))
            val want = c.strs("sentences")!!
            assertEquals("case $n (${c.str("lang")}): ${c["input"]}", want, got.sentences)
            assertEquals(c.str("text"), got.text)
            assertEquals(l, got.lang)
            n++
        }
    }

    @Test fun onlineVoiceNeverHearsFixturePii() {
        for (l in UiLang.entries) for (f in Fixtures.all.filter { it.pii.isNotEmpty() }) {
            val s = spokenSummary(
                SpokenInput(Verdict.SCAM, 0.9, ScamCategory.OTHER, nextStep = f.text, detail = f.text, reasons = listOf(f.text), steps = listOf(f.text)),
                l, SpokenOptions(online = true, names = f.pii),
            )
            for (p in f.pii) assertFalse("${l.wire} ${f.id}: '$p' would reach an online voice", leaks(s.text, p))
            for (x in s.sentences) assertFalse("no brackets read aloud: $x", x.contains('[') || x.contains(']'))
        }
    }

    private data class V(override val lang: String, override val localService: Boolean, override val name: String?, override val isDefault: Boolean) : VoiceLike

    @Test fun pickVoiceIsIdentical() {
        for (e in golden.getValue("voices").jsonArray) {
            val c = e.jsonObject
            val voices = c.getValue("voices").jsonArray.map {
                val o = it.jsonObject
                V(o.str("lang")!!, o.getValue("localService").jsonPrimitive.boolean, o.str("name"), o.getValue("default").jsonPrimitive.boolean)
            }
            val got = pickVoice(voices, lang(c.str("lang")!!))
            val pick = c["pick"] as? JsonPrimitive
            if (pick == null || pick.content == "null") {
                assertEquals("no voice: $c", null, got)
            } else {
                assertEquals("pick: $c", voices[pick.int], got?.voice)
                assertEquals(c.getValue("online").jsonPrimitive.boolean, got?.online)
            }
        }
    }
}
