package com.scamshield.core

import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json

import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject

import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * Parity of the screenshot check with packages/core/src/screenshot.ts. The golden is written by
 * `node --experimental-strip-types apps/android/tools/screenshot-golden.ts` from the TypeScript core.
 * Also: the on-device-only contract (no cloud method exists; source must be ON_DEVICE; unavailable = nothing runs).
 */
class ScreenshotParityTest {
    private val golden: JsonObject by lazy {
        Json.parseToJsonElement(javaClass.getResourceAsStream("/parity/screenshot-golden.json")!!.readBytes().toString(Charsets.UTF_8)).jsonObject
    }

    private fun JsonObject.s(k: String) = getValue(k).jsonPrimitive.content

    @Test fun promptAndConstantsMatchTheTypeScript() {
        assertEquals(golden.s("prompt"), screenshotPrompt())
        assertEquals(golden.s("fallbackAdvice"), SCREENSHOT_FALLBACK_ADVICE)
        assertEquals(golden.getValue("maxFindings").jsonPrimitive.int, MAX_SCREENSHOT_FINDINGS)
        for (st in golden.getValue("stamps").jsonArray.map { it.jsonObject }) {
            val e = EditSignal.entries.first { it.wire == st.s("editSignal") }
            val k = screenshotStamp(e)
            assertEquals("amber", st.s("tone")); assertEquals(Tone.AMBER, k.tone)
            assertEquals(st.s("big"), k.big)
            assertEquals(st.s("small"), k.small)
        }
    }

    @Test fun impossibleTimesAndDates() {
        for (t in golden.getValue("times").jsonArray.map { it.jsonObject }) {
            val text = t.s("text")
            assertEquals("time: $text", t.getValue("time").jsonPrimitive.boolean, hasImpossibleTime(text))
            assertEquals("date: $text", t.getValue("date").jsonPrimitive.boolean, hasImpossibleDate(text))
        }
    }

    @Test fun plausibleFindings() {
        for (p in golden.getValue("plausible").jsonArray.map { it.jsonObject }) {
            val area = ScreenshotArea.of(p.s("area"))!!
            assertEquals("${p.s("finding")} / ${p.s("why")}", p.getValue("keep").jsonPrimitive.boolean, plausibleFinding(p.s("finding"), p.s("why"), area))
        }
    }

    @Test fun boxes() {
        for (b in golden.getValue("boxes").jsonArray.map { it.jsonObject }) {
            val want = b.getValue("box").let { if (it is JsonNull) null else it.jsonArray.map { n -> n.jsonPrimitive.double } }
            assertEquals("box ${b["raw"]}", want, normalizeBox(b["raw"]))
        }
    }

    @Test fun normalisation() {
        for (n in golden.getValue("normalized").jsonArray.map { it.jsonObject }) {
            val want = n.getValue("out").jsonObject
            val got = normalizeScreenshot(n.getValue("raw").jsonObject)
            val tag = n["raw"].toString().take(80)
            assertEquals(tag, want.s("verdict"), got.verdict.wire)
            assertEquals(tag, want.s("editSignal"), got.editSignal.wire)
            assertEquals(tag, want.s("stamp"), got.stamp)
            assertEquals(tag, want.getValue("confidence").jsonPrimitive.double, got.confidence, 0.0)
            assertEquals(tag, want.s("advice"), got.advice)
            assertEquals(tag, want.s("source"), got.source.wire)
            val wf = want.getValue("findings").jsonArray.map { it.jsonObject }
            assertEquals(tag, wf.size, got.findings.size)
            for ((w, g) in wf.zip(got.findings)) {
                assertEquals(tag, w.s("finding"), g.finding)
                assertEquals(tag, w.s("why"), g.why)
                assertEquals(tag, w.s("area"), g.area.wire)
                assertEquals(tag, w["box"]?.jsonArray?.map { it.jsonPrimitive.double }, g.box)
            }
        }
    }

    // ---- on-device-only contract ----

    private class FakeImage(val id: String)

    private class Spy(var available: Boolean, var reply: () -> OnDeviceText) : OnDeviceImageAdapter<FakeImage> {
        val images = mutableListOf<FakeImage>()
        val prompts = mutableListOf<String>()
        override suspend fun isOnDeviceImageAvailable() = available
        override suspend fun runOnDeviceImage(prompt: String, image: FakeImage): OnDeviceText { prompts += prompt; images += image; return reply() }
    }

    private val design = """{"verdict":"scam","confidence":0.88,"findings":[{"finding":"The time says 14:72","why":"That time doesn't exist.","area":"time"},{"finding":"The amount uses a different font","why":"It may have been typed on.","area":"amount"},{"finding":"Phone clock shows 9:41","why":"It doesn't match the receipt time.","area":"status_bar"}]}"""

    @Test fun onDeviceResultHasThreeFindingsAndPassesTheImageThroughUntouched() = runBlocking {
        val img = FakeImage("receipt")
        val spy = Spy(true) { OnDeviceText(design, InferenceSourceTag.ON_DEVICE) }
        val r = checkScreenshot(img, spy, CheckOptions(now = { 0.0 }))
        assertEquals(3, r.findings.size)
        assertEquals(Source.ON_DEVICE, r.source)
        assertEquals("check_first", r.stamp)
        assertEquals(EditSignal.LOOKS_EDITED, r.editSignal)
        assertEquals(listOf(img), spy.images)
        assertEquals(listOf(screenshotPrompt()), spy.prompts)
    }

    @Test fun unavailableNeverCallsTheModel() = runBlocking {
        val spy = Spy(false) { error("must not be called") }
        try { checkScreenshot(FakeImage("x"), spy); fail("expected ScreenshotUnavailable") } catch (e: ScreenshotUnavailable) {
            assertEquals(ScreenshotUnavailable.Reason.ON_DEVICE_UNAVAILABLE, e.reason)
        }
        assertTrue(spy.images.isEmpty())
    }

    @Test fun anAnswerThatDidNotRunOnTheDeviceIsRejected() = runBlocking {
        for (src in listOf(InferenceSourceTag.IN_CLOUD, InferenceSourceTag.UNKNOWN)) {
            val spy = Spy(true) { OnDeviceText(design, src) }
            try { checkScreenshot(FakeImage("x"), spy); fail("expected OnDeviceSourceMismatch for $src") } catch (e: OnDeviceSourceMismatch) {
                assertEquals(src, e.source)
            }
            assertEquals("never retried", 1, spy.images.size)
        }
    }

    @Test fun timeoutAndBrokenJson() = runBlocking {
        val slow = object : OnDeviceImageAdapter<FakeImage> {
            override suspend fun isOnDeviceImageAvailable() = true
            override suspend fun runOnDeviceImage(prompt: String, image: FakeImage): OnDeviceText { kotlinx.coroutines.delay(10_000); error("late") }
        }
        try { checkScreenshot(FakeImage("x"), slow, CheckOptions(onDeviceTimeoutMs = 20)); fail("expected timeout") } catch (e: ScreenshotUnavailable) {
            assertEquals(ScreenshotUnavailable.Reason.TIMEOUT, e.reason)
        }
        val broken = Spy(true) { OnDeviceText("```json {verdict:", InferenceSourceTag.ON_DEVICE) }
        try { checkScreenshot(FakeImage("x"), broken); fail("expected a parse error") } catch (e: Exception) {
            assertTrue(e !is ScreenshotUnavailable)
        }
    }

    /** Structural tripwire: no cloud-capable adapter method accepts anything but a String prompt. */
    @Test fun noCloudCapableAdapterTakesAnImage() {
        for (name in listOf("runHybrid", "runCloud")) {
            val m = ModelAdapters::class.java.methods.filter { it.name == name }
            assertTrue(name, m.isNotEmpty())
            for (method in m) {
                val params = method.parameterTypes.dropLast(1) // the Continuation
                assertEquals("$name(prompt, schema)", listOf(String::class.java, SchemaRef::class.java), params.toList())
            }
        }
        assertTrue("the image adapter has no cloud method", OnDeviceImageAdapter::class.java.methods.none { it.name.contains("Cloud") || it.name.contains("Hybrid") })
    }
}
