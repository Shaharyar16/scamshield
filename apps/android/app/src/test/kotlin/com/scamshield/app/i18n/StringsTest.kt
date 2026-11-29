package com.scamshield.app.i18n

import com.scamshield.core.ScamCategory
import com.scamshield.core.UiLang
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The Android string table (Strings.kt, Phase 9.1): every key in both languages with the same slots, real Urdu
 * script, every key used in the sources exists, and English is exactly the copy the app had before.
 */
class StringsTest {
    @After fun english() = AppLang.set(UiLang.EN)

    private val slot = Regex("""\{(\w+)\}""")
    private fun slots(s: String) = slot.findAll(s).map { it.groupValues[1] }.toSet()

    /** Brand names, technical values and number-only formats: no Urdu letters needed. */
    private val latinOk = setOf(
        "swap.kind.CNIC", "swap.kind.IBAN", "check.ptr.textMessages", "sms.checkedOne", "sms.checkedMany", "origin.sms",
        "board.f.whatsapp", "board.f.sms", "board.fe.whatsapp", "board.fe.sms", "report.site.whatsapp", "report.site.sms",
        "bytes.kb", "history.whenOrigin", "hood.kNano", "hood.vBackend", "hood.rc", "hood.srcRemote", "hood.srcDefault",
        "hood.srcStatic", "hood.verdictRoute", "hood.colon", "report.detailKey",
    )

    @Test fun everyKeyIsInBothLanguages() {
        assertEquals("missing in UR", emptySet<String>(), Strings.EN.keys - Strings.UR.keys)
        assertEquals("only in UR", emptySet<String>(), Strings.UR.keys - Strings.EN.keys)
        assertTrue("the app has its copy here (${Strings.EN.size} keys)", Strings.EN.size > 600)
    }

    @Test fun slotsMatchAndNothingIsBlank() {
        for ((k, en) in Strings.EN) {
            val ur = Strings.UR.getValue(k)
            assertTrue("$k is blank", en.isNotBlank() && ur.isNotBlank())
            assertEquals("$k slots", slots(en), slots(ur))
        }
    }

    @Test fun urduIsUrduScriptWithWesternDigitsAndNoArrowsOrEmoji() {
        val arabicLetter = Regex("[؀-ۿ]")
        for ((k, ur) in Strings.UR) {
            if (k !in latinOk) assertTrue("$k has no Urdu: $ur", arabicLetter.containsMatchIn(ur))
            assertFalse("$k uses Urdu digits: $ur", Regex("[۰-۹٠-٩]").containsMatchIn(ur))
            assertFalse("$k has an arrow: $ur", ur.contains('→') || ur.contains('←'))
            assertFalse("$k has an emoji: $ur", ur.codePoints().anyMatch { it >= 0x1F000 })
        }
        for (k in latinOk) assertTrue("allow-list entry $k is a real key", k in Strings.EN)
    }

    private val mainSources: List<File> by lazy {
        val root = listOf(File("src/main/kotlin"), File("app/src/main/kotlin")).first { it.isDirectory }
        root.walkTopDown().filter { it.isFile && it.extension == "kt" && it.name != "Strings.kt" }.toList()
    }

    @Test fun everyKeyTheSourcesAskForExists() {
        // tr("key", …) and trIn(lang, "key", …): the key is the first string argument.
        val calls = listOf(Regex("""\btr\("([a-zA-Z0-9_.]+)""""), Regex("""\btrIn\([^,()"]+,\s*"([a-zA-Z0-9_.]+)""""))
        val asked = mainSources.flatMap { f ->
            val src = f.readText()
            calls.flatMap { re -> re.findAll(src).map { it.groupValues[1] to f.name }.toList() }
        }
        assertTrue("found the tr() calls (${asked.size})", asked.size > 400)
        val unknown = asked.filter { (k, _) -> k !in Strings.EN }
        assertEquals("tr() keys that are not in Strings.EN", emptyList<Pair<String, String>>(), unknown)
        // Keys built at run time: the warning copy per category and the swap-back footer words.
        for (c in ScamCategory.entries.filter { it != ScamCategory.NONE && it != ScamCategory.OTHER }) {
            for (part in listOf("scam", "check", "text")) assertTrue("warn.${c.wire}.$part", "warn.${c.wire}.$part" in Strings.EN)
        }
    }

    @Test fun everyKeyIsUsedSomewhere() {
        val all = mainSources.joinToString("\n") { it.readText() }
        val dynamic = listOf("warn.", "swap.kind.")
        val unused = Strings.EN.keys.filter { k -> "\"$k\"" !in all && dynamic.none { k.startsWith(it) } }
        assertEquals("keys no source uses", emptyList<String>(), unused)
    }

    @Test fun englishIsTheDefaultAndUnchanged() {
        assertEquals(UiLang.EN, AppLang.current)
        // A sample of the copy as it was before Phase 9.1 (the rest is the same file, key for key).
        assertEquals("Check this message", tr("check.check"))
        assertEquals("Send a masked copy to Gemini?", tr("check.consentTitle"))
        assertEquals("Today: 1 text message checked on this phone, 2 warnings.",
            tr("sms.today", "checked" to tr("sms.checkedOne"), "warned" to tr("sms.warnedMany", "n" to 2)))
        assertEquals("Delete all 3 checks?", tr("history.deleteAllTitle", "count" to 3))
        assertEquals("Step 2 of 4", tr("onb.stepOf", "n" to 2, "total" to 4))
        assertEquals("ScamShield found a message to check", tr("warn.publicTitle"))
        // English slot values are never wrapped in direction marks.
        assertFalse(tr("history.noMatch", "q" to "0311 0000482").contains('⁨'))
        assertEquals("0311 0000482", ltr("0311 0000482"))
    }

    @Test fun urduSlotsStayInReadingOrder() {
        AppLang.set(UiLang.UR)
        assertEquals(Strings.UR.getValue("check.check"), tr("check.check"))
        // Numbers, URLs and codes inside Urdu text are isolated, so they keep their left-to-right order.
        assertEquals("سارے ⁨3⁩ چیک مٹا دیں؟", tr("history.deleteAllTitle", "count" to 3))
        assertEquals("⁦0311 0000482⁩", ltr("0311 0000482"))
        // A key missing in Urdu would fall back to English, an unknown key shows itself (never crashes).
        assertEquals("no.such.key", tr("no.such.key"))
        assertEquals(Strings.EN.getValue("check.check"), trIn(UiLang.EN, "check.check"))
    }
}
