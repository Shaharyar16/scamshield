package com.scamshield.app.history

import com.scamshield.app.check.CheckController
import com.scamshield.app.check.FIXTURES
import com.scamshield.app.check.FakeEnv
import com.scamshield.app.check.Fx
import com.scamshield.app.check.LONG_DIGITS
import com.scamshield.app.check.MemSettings
import com.scamshield.app.check.ModeTag
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.check.Phase
import com.scamshield.app.check.SpyAdapters
import com.scamshield.app.check.fx
import com.scamshield.app.check.leaks
import com.scamshield.app.debugtools.FakeCloud
import com.scamshield.core.EditSignal
import com.scamshield.core.InferenceSourceTag
import com.scamshield.core.OnDeviceText
import com.scamshield.core.ScreenshotArea
import com.scamshield.core.ScreenshotFinding
import com.scamshield.core.ScreenshotResult
import com.scamshield.core.Source
import com.scamshield.core.Verdict
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Memory History for tests: keeps the last version of each row, like the Room upsert. */
internal class MemSink : HistorySink {
    val rows = linkedMapOf<String, CheckRecord>()
    override fun save(record: CheckRecord) { rows[record.id] = record }
}

/** Every text field of a stored row (the id is a random UUID and is left out: it holds hex digit runs). */
internal fun storedText(r: CheckRecord): String = listOf(
    r.origin, r.verdict, r.category, r.source, r.maskedText, r.snippet, r.flagsJson, r.advice, r.signals, r.quickReason,
    r.callsJson, r.sentPayload, r.opinionTitle, r.opinionPayload, r.nanoStatus, r.cloudModel, r.promptVersion, r.stampSmall,
).joinToString("\n") { it.orEmpty() }

/** The History half of the privacy tripwire: no fixture PII string, and no run of 7+ digits, is ever stored. */
internal fun assertNothingPrivateStored(r: CheckRecord, f: Fx) {
    val text = storedText(r)
    for (p in f.pii) assertFalse("${f.id}: '$p' was stored in History: $text", leaks(text, p))
    assertFalse("${f.id}: a 7+ digit run was stored in History: $text", LONG_DIGITS.containsMatchIn(text.replace(Regex("[\\s-]"), "")))
}

@OptIn(ExperimentalCoroutinesApi::class)
class HistoryPrivacyTest {

    private fun TestScope.controller(adapters: SpyAdapters, sink: HistorySink, nano: NanoStatus = NanoStatus.UNAVAILABLE, ask: Boolean? = false): CheckController {
        val scope = CoroutineScope(StandardTestDispatcher(testScheduler) + SupervisorJob())
        var n = 0
        val c = CheckController(adapters, FakeEnv(nano), MemSettings(ask), scope, clock = { testScheduler.currentTime }, history = sink, newId = { "id-${++n}" })
        runCurrent()
        return c
    }

    /** An on-device answer whose reasons repeat the fixture's private values, to prove the reasons are masked too. */
    private fun leakyOnDevice(f: Fx): suspend (String) -> OnDeviceText = { prompt ->
        val base = Json.parseToJsonElement(FakeCloud.verdictJson(FakeCloud.messageOf(prompt))).jsonObject
        val flags = (base["redFlags"] as JsonArray) + JsonObject(mapOf("quote" to JsonPrimitive(f.pii.firstOrNull() ?: "x"), "reason" to JsonPrimitive("Sent by ${f.pii.joinToString(" and ")}")))
        val obj = JsonObject(base + mapOf("redFlags" to JsonArray(flags), "advice" to JsonPrimitive("Call ${f.pii.joinToString()} back? No.")))
        OnDeviceText(obj.toString(), InferenceSourceTag.ON_DEVICE)
    }

    @Test fun everyFixtureThroughEveryPathStoresOnlyMaskedText() = runTest {
        var rows = 0
        for (f in FIXTURES) {
            // 1. No Gemini Nano, no asking: masked hybrid, then "Explain in detail" (masked cloud) when not safe.
            // 2. Gemini Nano: the raw text goes on-device, and the answer quotes and repeats private values.
            // 3. Asking first: quick check kept, then "Send the masked copy".
            for (path in 1..3) {
                val sink = MemSink()
                val spy = SpyAdapters(available = path == 2).apply { if (path == 2) onDevice = leakyOnDevice(f) }
                val c = controller(spy, sink, nano = if (path == 2) NanoStatus.AVAILABLE else NanoStatus.UNAVAILABLE, ask = path == 3)
                c.setText(f.text); c.check()
                advanceUntilIdle()
                if (path == 3 && c.state.value.quickReason == com.scamshield.app.check.QuickReason.ASK_FIRST) c.askCloud()
                if (path == 3 && c.state.value.consent != null) { c.confirmConsent(); advanceUntilIdle() }
                val s = c.state.value
                if (s.phase == Phase.RESULT && s.result!!.verdict != Verdict.SAFE) { c.explain(); advanceUntilIdle() }
                if (c.state.value.consent != null) { c.confirmConsent(); advanceUntilIdle() }
                assertTrue("${f.id} path $path: one row per check", sink.rows.size <= 1)
                for (r in sink.rows.values) {
                    assertNothingPrivateStored(r, f)
                    rows++
                }
            }
        }
        assertTrue("rows were written ($rows)", rows >= FIXTURES.size * 2)
    }

    @Test fun maskedHybridRowCarriesTheTraceAndTheExactPayload() = runTest {
        val sink = MemSink()
        val spy = SpyAdapters(available = false)
        val c = controller(spy, sink)
        val s04 = fx("s04")
        c.setText(s04.text); c.check()
        advanceUntilIdle()
        val first = sink.rows.values.single()
        assertEquals(Source.CLOUD.wire, first.source)
        assertEquals(CheckOrigin.TYPED.wire, first.origin)
        val call = first.calls.single()
        assertEquals("runHybrid", call.adapter)
        assertEquals(ModeTag.PREFER_ON_DEVICE, call.mode)
        assertEquals(InferenceSourceTag.IN_CLOUD, call.source)
        assertEquals(spy.hybridPrompts.single().toByteArray().size, call.bytesSent)
        assertEquals(c.state.value.result!!.sentToCloud, first.sentPayload)
        assertEquals(Route.HYBRID_CLOUD, first.route())
        assertTrue(first.maskedText.contains("[PERSON_1]") || first.maskedText.contains("[PHONE_1]"))

        c.explain()
        advanceUntilIdle()
        val second = sink.rows.values.single()
        assertEquals("the second opinion updates the same row", first.id, second.id)
        assertEquals(2, second.stage)
        assertEquals(listOf(ModeTag.PREFER_ON_DEVICE, ModeTag.ONLY_IN_CLOUD), second.calls.map { it.mode })
        assertNotNull(second.opinionTitle)
        assertNotNull(second.opinionPayload)
        assertEquals(Route.CLOUD, second.route())
        assertTrue(second.bytesSent > first.bytesSent)
        // Search runs over masked text: a real name finds nothing, a word from the message does.
        assertFalse(second.matches("Bilal"))
        assertTrue(listOf(second).filtered(HistoryFilter(query = "ammi")).isNotEmpty())
    }

    @Test fun onDeviceRowSendsNothing() = runTest {
        val sink = MemSink()
        val c = controller(SpyAdapters(available = true), sink, nano = NanoStatus.AVAILABLE)
        c.setText(fx("s01").text); c.check()
        advanceUntilIdle()
        val r = sink.rows.values.single()
        assertEquals(Source.ON_DEVICE.wire, r.source)
        assertEquals(0L, r.bytesSent)
        assertEquals(null, r.sentPayload)
        val call = r.calls.single()
        assertEquals(ModeTag.ONLY_ON_DEVICE, call.mode)
        assertEquals(InferenceSourceTag.ON_DEVICE, call.source)
        assertEquals(Route.ON_DEVICE, r.route())
        assertEquals(NanoStatus.AVAILABLE.name, r.nanoStatus)
    }

    @Test fun consentReRunUpdatesTheSameRowAndSharedOriginIsKept() = runTest {
        val sink = MemSink()
        val c = controller(SpyAdapters(available = false), sink, ask = true)
        c.checkShared(fx("s04").text)
        advanceUntilIdle()
        val quick = sink.rows.values.single()
        assertEquals(Source.RULES.wire, quick.source)
        assertEquals("ASK_FIRST", quick.quickReason)
        assertEquals(CheckOrigin.SHARED.wire, quick.origin)
        assertEquals(Route.RULES, quick.route())
        c.askCloud()
        c.confirmConsent()
        advanceUntilIdle()
        val sent = sink.rows.values.single()
        assertEquals(quick.id, sent.id)
        assertEquals(quick.createdAt, sent.createdAt)
        assertEquals(Source.CLOUD.wire, sent.source)
        assertEquals(CheckOrigin.SHARED.wire, sent.origin)
        // A new check is a new row.
        c.checkAnother(); c.setText(fx("n01").text); c.check()
        advanceUntilIdle()
        assertEquals(2, sink.rows.size)
        assertEquals(CheckOrigin.TYPED.wire, sink.rows.values.last().origin)
    }

    @Test fun smsAndNotificationOriginsAreKept() = runTest {
        val sink = MemSink()
        val c = controller(SpyAdapters(available = false), sink)
        c.checkShared(fx("s01").text, CheckOrigin.SMS)
        advanceUntilIdle()
        c.checkShared(fx("s03").text, CheckOrigin.NOTIFICATION)
        advanceUntilIdle()
        assertEquals(listOf("sms", "notification"), sink.rows.values.map { it.origin })
        assertEquals(CheckOrigin.SMS, sink.rows.values.first().originValue)
    }

    @Test fun stoppedAndQuickCheckOnlyAreSavedToo() = runTest {
        val sink = MemSink()
        val never = kotlinx.coroutines.CompletableDeferred<com.scamshield.core.HybridText>()
        val spy = SpyAdapters(available = false).apply { hybrid = { never.await() } }
        val c = controller(spy, sink)
        c.setText(fx("s01").text); c.check()
        runCurrent()
        c.stopWaiting()
        advanceUntilIdle()
        assertEquals("STOPPED", sink.rows.values.single().quickReason)
    }

    @Test fun backgroundWarningRowsAreMaskedAndOpeningUpdatesThem() = runTest {
        for ((i, f) in FIXTURES.withIndex()) assertNothingPrivateStored(backgroundRecord("bg$i", f.text, "sms", 1), f)
        val sink = MemSink()
        val s04 = fx("s04")
        sink.save(backgroundRecord("pending-1", s04.text, "notification", 1))
        val c = controller(SpyAdapters(available = false), sink)
        c.checkShared(s04.text, CheckOrigin.NOTIFICATION, recordId = "pending-1")
        advanceUntilIdle()
        val row = sink.rows.values.single()
        assertEquals("pending-1", row.id)
        assertEquals(Source.CLOUD.wire, row.source)
        assertEquals(CheckOrigin.NOTIFICATION.wire, row.origin)
        // The next check is a new row.
        c.checkAnother(); c.setText(fx("s01").text); c.check()
        advanceUntilIdle()
        assertEquals(2, sink.rows.size)
    }

    @Test fun screenshotRowKeepsNoPictureAndMasksFindings() {
        val result = ScreenshotResult(
            verdict = Verdict.SCAM, editSignal = EditSignal.LOOKS_EDITED, confidence = 0.8,
            findings = listOf(ScreenshotFinding("Odd time", "Sent to Bilal Ahmed at 0321 0000917 at 14:72", ScreenshotArea.entries.first())),
            advice = "Open your own banking app to check.", latencyMs = 900,
        )
        val r = buildScreenshotRecord("s", 1, result, "Looks edited", NanoStatus.AVAILABLE, "m", "v7")
        val text = storedText(r)
        assertFalse(text, text.contains("0321"))
        assertFalse(text, LONG_DIGITS.containsMatchIn(text.replace(Regex("[\\s-]"), "")))
        assertEquals(Verdict.SUSPICIOUS.wire, r.verdict)
        assertEquals("", r.maskedText)
        assertEquals("runOnDeviceImage", r.calls.single().adapter)
        assertEquals(0L, r.bytesSent)
    }

    @Test fun unmaskableTextIsNotKept() {
        val r = buildRecord(
            HistoryInput(
                id = "x", createdAt = 0, origin = CheckOrigin.TYPED, text = "Call 0321 0000917 now", names = emptyList(), hidden = emptyList(),
                result = com.scamshield.core.CheckResult(
                    Verdict.SCAM, 0.9, com.scamshield.core.ScamCategory.OTHER,
                    listOf(com.scamshield.core.RedFlag("0321 0000917", "Number 03210000917 asks for money")), "Ring 0321-0000917", com.scamshield.core.Language.EN,
                    Source.RULES, 1, emptyList(), 0,
                ),
                quickReason = null, calls = emptyList(), opinion = null, nano = NanoStatus.UNAVAILABLE, cloudModel = "m", promptVersion = "v7",
            ),
        )
        val text = storedText(r)
        assertFalse(text, text.contains("0000917"))
        // The quote is the masked placeholder now, so it can still be underlined in the masked message.
        assertTrue(r.flags.isEmpty() || r.flags.all { it.quote.isEmpty() || r.maskedText.contains(it.quote) })
    }

    @Test fun scrubAndSnippet() {
        assertEquals("Ref [number hidden] ok", scrubLongDigits("Ref 1234 5678 ok"))
        assertEquals("Rs 25,000 on 12-11", scrubLongDigits("Rs 25,000 on 12-11"))
        val long = "Dear [PERSON_1] ".repeat(20) + "[PHONE_1]"
        val r = buildRecord(
            HistoryInput(
                "y", 0, CheckOrigin.TYPED, long.replace("[PERSON_1]", "friend").replace("[PHONE_1]", "ok"),
                com.scamshield.core.CheckResult(Verdict.SAFE, 0.9, com.scamshield.core.ScamCategory.NONE, emptyList(), "Fine", com.scamshield.core.Language.EN, Source.RULES, 1, emptyList(), 0),
                emptyList(), emptyList(), null, emptyList(), null, NanoStatus.UNAVAILABLE, "m", "v7",
            ),
        )
        assertTrue(r.snippet.length <= SNIPPET_CHARS)
        assertTrue(r.snippet.endsWith("…"))
    }
}
