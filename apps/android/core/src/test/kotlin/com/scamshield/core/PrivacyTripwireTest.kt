package com.scamshield.core

import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * PRIVACY TRIPWIRE: no unmasked user text may reach a code path that can run in the cloud.
 * runHybrid (PREFER_ON_DEVICE, may fall back to the cloud) and runCloud (ONLY_IN_CLOUD) must never see any
 * fixture's PII, in every path that can reach them. Only runOnDevice (ONLY_ON_DEVICE) may see raw text, only
 * when Nano is available, and its answer is used only when the SDK says it ran ON_DEVICE.
 * Mirrors packages/core/test/privacy.test.ts and adds the Android-only paths.
 */
class PrivacyTripwireTest {
    private val fixtures = Fixtures.all
    private val piiFixtures = fixtures.filter { it.pii.isNotEmpty() }
    private var payloadsChecked = 0

    /** Does stage 1 run for this text? (Plain chat and reassurance-only messages are answered by the rules.) */
    private fun callsModel(text: String): Boolean = analyzeHeuristics(text).let { it.needsModel && modelCanChangeVerdict(it) }

    /** What a model says. giveNames = Nano reports the real names (best case); false = it finds none (worst case). */
    private fun reply(f: Fixture, giveNames: Boolean, confidence: Double = 0.9): String {
        val names = if (giveNames) f.pii.filter { !Regex("[0-9۰-۹@]").containsMatchIn(it) } else emptyList()
        val namesJson = names.joinToString(",") { "\"" + it.replace("\"", "\\\"") + "\"" }
        return """{"verdict":"${f.label}","confidence":$confidence,"category":"${f.category ?: "other"}","redFlags":[],"advice":"Check another way.","names":[$namesJson],"language":"${f.lang ?: "en"}"}"""
    }

    private val cloudReply = """{"verdict":"scam","confidence":0.95,"category":"other","title":"This is a scam.","explanation":"x","steps":["Don't reply to anyone."],"reportTo":["Report the number to PTA"]}"""

    private val longDigits = Regex("\\p{Nd}{7,}")
    private val uploadStrip = Regex("[\\t\\n\\u000C\\r .\\-]")

    /** The tripwire: no fixture PII (and no 7+ digit run) in anything handed to runHybrid / runCloud. */
    private fun assertNoPii(rec: Recorder, f: Fixture, where: String) {
        for (prompt in rec.hybrid + rec.cloud) {
            val msg = messageBlock(prompt)
            payloadsChecked++
            for (p in f.pii) if (leaks(msg, p)) fail("$where ${f.id}: \"$p\" reached a cloud-capable adapter:\n$msg")
            if (longDigits.containsMatchIn(msg.replace(uploadStrip, ""))) fail("$where ${f.id}: a 7+ digit run reached a cloud-capable adapter:\n$msg")
        }
    }

    /** checkMessage, then a second opinion whenever the app could offer one. */
    private suspend fun runAll(f: Fixture, rec: Recorder, opts: CheckOptions = CheckOptions(onDeviceRetryDelayMs = 0)): CheckOutput {
        val out = checkMessage(f.text, rec, opts)
        if (out.result.verdict != Verdict.SAFE || out.result.stage == 1) secondOpinion(f.text, out.result, out.names, rec, opts)
        return out
    }

    @Test
    fun templateHasNoRealLookingNameOrNumber() {
        val template = verdictPrompt("MESSAGE", emptyList()).replace(Regex("\"\"\"[\\s\\S]*\"\"\""), "")
        for (f in piiFixtures) for (p in f.pii) assertTrue("template contains \"$p\"", !leaks(template, p))
        assertTrue("template has no digit runs", !Regex("[0-9]{4}").containsMatchIn(template))
    }

    /** RT1 (same as redteam.test.ts "RT1 privacy"): red-team PII never reaches the hybrid or cloud adapter. */
    @Test
    fun redTeam_nanoUnavailable_hybridAndCloudNeverSeePii() = runBlocking {
        val rt = Fixtures.redteam.filter { it.pii.isNotEmpty() }
        assertTrue("red-team pii fixtures: ${rt.size}", rt.size >= 10)
        for (f in rt) {
            val rec = Recorder(available = false, reply = reply(f, false), cloudReply = cloudReply)
            runAll(f, rec)
            assertEquals("${f.id}: runOnDevice called while unavailable", 0, rec.onDevice.size)
            assertNoPii(rec, f, "red team")
        }
    }

    @Test
    fun nanoUnavailable_hybridAndCloudNeverSeePii_runOnDeviceNeverCalled() = runBlocking {
        for (f in fixtures) {
            val rec = Recorder(available = false, reply = reply(f, true), cloudReply = cloudReply)
            val out = runAll(f, rec)
            assertEquals("${f.id}: runOnDevice called while unavailable", 0, rec.onDevice.size)
            assertNoPii(rec, f, "unavailable")
            val needs = callsModel(f.text)
            assertEquals("${f.id}: source", if (needs) Source.CLOUD else Source.RULES, out.result.source)
            if (needs) {
                assertEquals("${f.id}: one hybrid call", 1, rec.hybrid.size)
                val sent = out.result.sentToCloud
                assertTrue("${f.id}: sentToCloud masked", sent != null && f.pii.none { leaks(sent, it) })
            } else {
                assertEquals("${f.id}: ordinary chat calls no model", 0, rec.hybrid.size + rec.cloud.size)
            }
        }
    }

    @Test
    fun nanoUnavailable_withHiddenWords_stillMaskedOrRefused() = runBlocking {
        for (f in fixtures) {
            val hidden = Regex("\\p{L}{4,}").find(f.text)?.value?.let { listOf(it) } ?: emptyList()
            val rec = Recorder(available = false, reply = reply(f, false), cloudReply = cloudReply)
            val opts = CheckOptions(onDeviceRetryDelayMs = 0, extraNames = hidden)
            try {
                runAll(f, rec, opts)
            } catch (e: PrivacyViolation) {
                // The guard refused (a hidden word that also sits in a link domain): nothing may have been sent.
                assertEquals("${f.id}: PrivacyViolation but a cloud-capable adapter was called", 0, rec.hybrid.size + rec.cloud.size)
            }
            assertNoPii(rec, f, "hidden-words")
            for (prompt in rec.hybrid + rec.cloud) for (w in hidden) assertTrue("${f.id}: hidden word \"$w\" was sent", !leaks(messageBlock(prompt).replace(Regex("\\[link: [^\\]]*\\]"), ""), w))
        }
    }

    @Test
    fun hybridRanOnDeviceAnyway_stillMasked_labelledOnDevice() = runBlocking {
        for (f in piiFixtures) {
            val rec = Recorder(available = false, reply = reply(f, false), cloudReply = cloudReply, hybridRanOnDevice = true)
            val out = checkMessage(f.text, rec, CheckOptions(onDeviceRetryDelayMs = 0))
            assertNoPii(rec, f, "hybrid-on-device")
            if (out.result.stage == 1) {
                assertEquals("${f.id}: source from inferenceSource", Source.ON_DEVICE, out.result.source)
                assertNull("${f.id}: nothing left the device", out.result.sentToCloud)
            }
        }
    }

    @Test
    fun nanoAvailable_rawTextOnlyToRunOnDevice_secondOpinionMaskedEvenWithoutModelNames() = runBlocking {
        for (giveNames in listOf(true, false)) {
            for (f in fixtures) {
                val rec = Recorder(available = true, reply = reply(f, giveNames), cloudReply = cloudReply)
                val out = runAll(f, rec)
                assertEquals("${f.id}: no hybrid call when on-device works", 0, rec.hybrid.size)
                assertNoPii(rec, f, "available(names=$giveNames)")
                val needs = callsModel(f.text)
                assertEquals("${f.id}: source", if (needs) Source.ON_DEVICE else Source.RULES, out.result.source)
                assertEquals("${f.id}: on-device calls", if (needs) 1 else 0, rec.onDevice.size)
                assertNull("${f.id}: stage 1 sent nothing", out.result.sentToCloud)
            }
        }
    }

    @Test
    fun nanoThrowsMidCall_oneRetryThenMaskedHybridOnly() = runBlocking {
        for (f in fixtures) {
            val rec = Recorder(available = true, reply = reply(f, false), cloudReply = cloudReply, onDeviceThrows = true)
            val out = runAll(f, rec)
            val needs = callsModel(f.text)
            assertEquals("${f.id}: one retry, never more", if (needs) 2 else 0, rec.onDevice.size)
            assertNoPii(rec, f, "crash-fallback")
            if (out.result.stage == 1) assertEquals("${f.id}: fallback labelled cloud", Source.CLOUD, out.result.source)
        }
    }

    @Test
    fun lowConfidence_autoEscalation_cloudGetsMaskedText() = runBlocking {
        var escalated = 0
        for (f in fixtures) {
            for (giveNames in listOf(true, false)) {
                val rec = Recorder(available = true, reply = reply(f, giveNames, confidence = 0.4), cloudReply = cloudReply)
                val out = checkMessage(f.text, rec, CheckOptions(onDeviceRetryDelayMs = 0, escalationThreshold = 0.6))
                if (shouldEscalate(out.result, CheckOptions(escalationThreshold = 0.6))) {
                    escalated++
                    secondOpinion(f.text, out.result, out.names, rec, CheckOptions())
                    assertEquals("${f.id}: one cloud call", 1, rec.cloud.size)
                }
                assertEquals("${f.id}: no hybrid call", 0, rec.hybrid.size)
                assertNoPii(rec, f, "escalation(names=$giveNames)")
            }
        }
        assertTrue("some fixtures escalate", escalated > 20)
    }

    @Test
    fun explicitExplain_userConfirmed_cloudGetsMaskedText_andAskFirstBlocksWithoutConfirmation() = runBlocking {
        for (f in fixtures) {
            val rec = Recorder(available = true, reply = reply(f, false), cloudReply = cloudReply)
            val out = checkMessage(f.text, rec, CheckOptions(onDeviceRetryDelayMs = 0, askBeforeCloud = true))
            // Without confirmation: refused, nothing sent.
            try {
                secondOpinion(f.text, out.result, out.names, rec, CheckOptions(askBeforeCloud = true))
                fail("${f.id}: second opinion ran without confirmation")
            } catch (e: CloudDisabled) {
                assertEquals(Gate.NEEDS_CONFIRMATION, e.reason)
            }
            assertEquals("${f.id}: nothing sent before confirmation", 0, rec.cloud.size)
            // The user taps "Explain in detail" and confirms.
            secondOpinion(f.text, out.result, out.names, rec, CheckOptions(askBeforeCloud = true, userConfirmed = true))
            assertEquals("${f.id}: one cloud call after confirmation", 1, rec.cloud.size)
            assertNoPii(rec, f, "explain")
            // Remote Config switched the cloud off: even a confirmed call is refused.
            val off = Recorder(available = true, reply = reply(f, false), cloudReply = cloudReply)
            try {
                secondOpinion(f.text, out.result, out.names, off, CheckOptions(cloudEscalationEnabled = false, userConfirmed = true))
                fail("${f.id}: cloud call while disabled")
            } catch (e: CloudDisabled) {
                assertEquals(Gate.DISABLED, e.reason)
            }
            assertEquals(0, off.cloud.size)
        }
    }

    @Test
    fun onDeviceAnswerIsRejectedUnlessSourceIsOnDevice() = runBlocking {
        for (source in listOf(InferenceSourceTag.IN_CLOUD, InferenceSourceTag.UNKNOWN)) {
            for (f in fixtures) {
                val rec = Recorder(available = true, reply = reply(f, true), cloudReply = cloudReply, onDeviceSource = source)
                val out = checkMessage(f.text, rec, CheckOptions(onDeviceRetryDelayMs = 0))
                if (!callsModel(f.text)) continue
                assertEquals("${f.id}: a mismatched answer is never retried with raw text", 1, rec.onDevice.size)
                assertTrue("${f.id}: the mismatched answer was not used as on-device", out.result.source != Source.ON_DEVICE)
                assertEquals("${f.id}: falls back to the masked hybrid path", 1, rec.hybrid.size)
                assertNoPii(rec, f, "source-$source")
            }
        }
        // With the cloud switched off the mismatch ends in a rules-only verdict, nothing else sent.
        val f = piiFixtures.first()
        val rec = Recorder(available = true, reply = reply(f, true), cloudReply = cloudReply, onDeviceSource = InferenceSourceTag.IN_CLOUD)
        val out = checkMessage(f.text, rec, CheckOptions(onDeviceRetryDelayMs = 0, cloudEscalationEnabled = false))
        assertEquals(Source.RULES, out.result.source)
        assertEquals(RulesReason.MODEL_ERROR, out.result.reason)
        assertEquals(0, rec.hybrid.size + rec.cloud.size)
    }

    @Test
    fun onDeviceTimeout_rulesOnlyByDefault_maskedWhenTheAppOptsIn() = runTest {
        val f = piiFixtures.first { callsModel(it.text) }
        val hang = object : ModelAdapters {
            val hybrid = mutableListOf<String>()
            var onDevice = 0
            override suspend fun isOnDeviceAvailable() = true
            override suspend fun runOnDevice(prompt: String, schema: SchemaRef): OnDeviceText { onDevice++; awaitCancellation() }
            override suspend fun runHybrid(prompt: String, schema: SchemaRef): HybridText { hybrid.add(prompt); return HybridText(reply(f, false)) }
            override suspend fun runCloud(prompt: String, schema: SchemaRef): ModelText = error("no cloud call expected")
        }
        val out = checkMessage(f.text, hang, CheckOptions(onDeviceTimeoutMs = 1_000))
        assertEquals(RulesReason.MODEL_TIMEOUT, out.result.reason)
        assertEquals("a timeout is not retried", 1, hang.onDevice)
        assertEquals(0, hang.hybrid.size)
        val opted = checkMessage(f.text, hang, CheckOptions(onDeviceTimeoutMs = 1_000, cloudAfterTimeout = true))
        assertEquals(Source.CLOUD, opted.result.source)
        assertEquals(1, hang.hybrid.size)
        for (p in f.pii) assertTrue("timeout fallback leaked \"$p\"", !leaks(messageBlock(hang.hybrid[0]), p))
    }

    @Test
    fun shortSafeChatsAreAnsweredByTheRulesAndNeverReachAModel() = runBlocking {
        val short = fixtures.filter { it.label == "safe" && it.text.length < 40 }
        assertTrue("enough short safe fixtures", short.size >= 5)
        for (f in short) for (available in listOf(true, false)) {
            val rec = Recorder(available = available, reply = reply(f, false), cloudReply = cloudReply)
            val out = checkMessage(f.text, rec)
            assertEquals("${f.id}: source", Source.RULES, out.result.source)
            assertEquals("${f.id}: reason", RulesReason.ORDINARY, out.result.reason)
            assertEquals("${f.id}: no model calls", 0, rec.onDevice.size + rec.hybrid.size + rec.cloud.size)
        }
    }

    @Test
    fun maskingCatchesEveryFixturePiiWithoutModelNames() {
        var checked = 0
        for (f in piiFixtures) {
            val masked = maskText(f.text).masked
            for (p in f.pii) { checked++; assertTrue("${f.id}: \"$p\" survived maskText:\n$masked", !leaks(masked, p)) }
            assertTrue("${f.id}: masked text passes the upload rule", looksMaskedForUpload(masked, 5000))
        }
        assertTrue(checked >= 60)
        println("Tripwire: $checked PII values masked across ${piiFixtures.size} fixtures.")
    }
}
