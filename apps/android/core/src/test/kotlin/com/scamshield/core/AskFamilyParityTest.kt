package com.scamshield.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Parity of "Ask family before you pay" with packages/core/src/askFamily.ts. The golden is written by
 * `node --experimental-strip-types apps/android/tools/askfamily-golden.ts`: every fixture and red-team message as a
 * scam in en + ur, every verdict x category on one message with a name, a number and a link, hidden words, empty and
 * long input, and WhatsApp share URLs. The shared text must be byte-identical.
 */
class AskFamilyParityTest {
    private val golden: JsonObject by lazy {
        Json.parseToJsonElement(javaClass.getResourceAsStream("/parity/askfamily-golden.json")!!.readBytes().toString(Charsets.UTF_8)).jsonObject
    }

    private fun JsonObject.strs(k: String): List<String> = getValue(k).jsonArray.map { it.jsonPrimitive.content }

    @Test fun stringsAndNotesAreIdentical() {
        val strings = golden.getValue("strings").jsonObject
        for (lang in UiLang.entries) {
            val want = strings.getValue(lang.wire).jsonObject.mapValues { it.value.jsonPrimitive.content }
            val s = ASK_FAMILY_STRINGS.getValue(lang)
            val got = mapOf(
                "BUTTON" to s.BUTTON, "INTRO_SCAM" to s.INTRO_SCAM, "INTRO_SUSPICIOUS" to s.INTRO_SUSPICIOUS,
                "INTRO_SCAM_PLAIN" to s.INTRO_SCAM_PLAIN, "INTRO_SUSPICIOUS_PLAIN" to s.INTRO_SUSPICIOUS_PLAIN,
                "SNIPPET" to s.SNIPPET, "ASK" to s.ASK, "LINK" to s.LINK, "COPIED" to s.COPIED, "SHARE_TITLE" to s.SHARE_TITLE,
            )
            assertEquals("strings ${lang.wire}", want, got)
        }
        assertEquals(golden.getValue("notes").jsonObject.mapValues { it.value.jsonPrimitive.content }, ASK_FAMILY_UR_NOTES)
    }

    @Test fun everyCaseIsByteIdentical() {
        val cases = golden.getValue("cases").jsonArray
        assertTrue("golden has cases", cases.size > 800)
        var nonNull = 0
        for ((i, e) in cases.withIndex()) {
            val c = e.jsonObject
            val lang = UiLang.of(c.string("lang"))!!
            val verdict = Verdict.of(c.string("verdict"))!!
            val category = ScamCategory.of(c.string("category"))!!
            val got = buildAskFamilyMessage(c.string("text"), verdict, category, c.strs("names"), lang, c.strs("hidden"))
            val out = c.getValue("out")
            if (out is JsonNull) {
                assertNull("case $i", got)
                continue
            }
            nonNull++
            val o = out.jsonObject
            assertEquals("case $i text (${lang.wire}): ${c.string("text").take(60)}", o.string("text"), got!!.text)
            assertEquals("case $i snippet", o.string("snippet"), got.snippet)
        }
        assertTrue(nonNull > 700)
    }

    @Test fun shareUrlsAreIdentical() {
        for (row in golden.getValue("shareUrls").jsonArray) {
            val (text, url) = row.jsonArray.map { it.jsonPrimitive.content }
            assertEquals(url, whatsappShareUrl(text))
        }
    }

    /** Privacy tripwire (docs/features/ask-family.md): no fixture PII and no clickable link, in both languages. */
    @Test fun noPiiAndNoLinkInAnySharedText() {
        for (lang in UiLang.entries) for (f in Fixtures.all + Fixtures.redteam) {
            for (v in listOf(Verdict.SCAM, Verdict.SUSPICIOUS)) {
                val msg = buildAskFamilyMessage(f.text, v, ScamCategory.of(f.category) ?: ScamCategory.OTHER, emptyList(), lang)!!
                for (p in f.pii) assertFalse("${f.id} ${lang.wire} leaks $p", leaks(msg.text, p))
                assertFalse("${f.id} has a link", Regex("https?://", RegexOption.IGNORE_CASE).containsMatchIn(msg.text))
            }
            assertNull(buildAskFamilyMessage(f.text, Verdict.SAFE, ScamCategory.NONE, emptyList(), lang))
        }
    }
}
