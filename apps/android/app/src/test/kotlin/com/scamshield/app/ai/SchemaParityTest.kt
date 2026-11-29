package com.scamshield.app.ai

import com.scamshield.core.CATEGORIES
import com.scamshield.core.Language
import com.scamshield.core.SCREENSHOT_FIELDS
import com.scamshield.core.SCREENSHOT_FINDING_FIELDS
import com.scamshield.core.SECOND_OPINION_FIELDS
import com.scamshield.core.ScreenshotArea
import com.scamshield.core.normalizeScreenshot
import com.scamshield.core.VERDICT_FIELDS
import com.scamshield.core.Verdict
import com.scamshield.core.normalizeVerdict
import com.scamshield.core.parseJson
import kotlinx.serialization.descriptors.elementNames
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Test

/** The @Generable classes must produce exactly the JSON core parses (field names and enum values of schema.ts). */
class SchemaParityTest {
    @Test
    fun verdictFieldsMatchCore() {
        assertEquals(VERDICT_FIELDS, VerdictOutput.serializer().descriptor.elementNames.toList())
        assertEquals(listOf("quote", "reason"), RedFlagOutput.serializer().descriptor.elementNames.toList())
    }

    @Test
    fun secondOpinionFieldsMatchCore() {
        assertEquals(SECOND_OPINION_FIELDS, SecondOpinionOutput.serializer().descriptor.elementNames.toList())
    }

    @Test
    fun enumValuesMatchCore() {
        assertEquals(Verdict.entries.map { it.wire }, VerdictValue.entries.map { it.name })
        assertEquals(CATEGORIES, CategoryValue.entries.map { it.name })
        assertEquals(Language.entries.map { it.wire }, LanguageValue.entries.map { it.name })
    }

    @Test
    fun encodedObjectRoundTripsThroughCoreParser() {
        val v = VerdictOutput(VerdictValue.scam, 0.9, CategoryValue.family_emergency, listOf(RedFlagOutput("send Rs 35,000", "It asks for money.")),
            "Call them on the number you already have.", listOf("Bilal"), LanguageValue.en)
        val json = Json.encodeToString(VerdictOutput.serializer(), v)
        val n = normalizeVerdict(parseJson(json).jsonObject, "please send Rs 35,000 now")
        assertEquals(Verdict.SCAM, n.verdict)
        assertEquals(0.9, n.confidence, 0.0)
        assertEquals("send Rs 35,000", n.redFlags.single().quote)
        assertEquals(listOf("Bilal"), n.names)
    }

    @Test
    fun screenshotFieldsMatchCore() {
        assertEquals(SCREENSHOT_FIELDS, ScreenshotOutput.serializer().descriptor.elementNames.toList())
        assertEquals(SCREENSHOT_FINDING_FIELDS, ScreenshotFindingOutput.serializer().descriptor.elementNames.toList())
        val o = ScreenshotOutput(VerdictValue.scam, 0.8, listOf(ScreenshotFindingOutput("The time says 14:72", "That time doesn't exist.", ScreenshotArea.TIME.wire)))
        val r = normalizeScreenshot(parseJson(Json.encodeToString(ScreenshotOutput.serializer(), o)).jsonObject)
        assertEquals(Verdict.SCAM, r.verdict)
        assertEquals(ScreenshotArea.TIME, r.findings.single().area)
    }
}
