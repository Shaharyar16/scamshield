package com.scamshield.app.check

import com.scamshield.app.ai.SecondOpinionOutput
import com.scamshield.app.ai.VerdictOutput
import com.scamshield.app.debugtools.FakeCloud
import com.scamshield.app.debugtools.FakeCloudAdapters
import com.scamshield.app.debugtools.FakeCloudMode
import com.scamshield.core.InferenceSourceTag
import com.scamshield.core.ModelAdapters
import com.scamshield.core.OnDeviceText
import com.scamshield.core.SchemaRef
import com.scamshield.core.Source
import com.scamshield.core.Verdict
import com.scamshield.core.detectNames
import com.scamshield.core.maskText
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class CheckControllerTest {

    private fun TestScope.controller(
        adapters: ModelAdapters,
        nano: NanoStatus = NanoStatus.UNAVAILABLE,
        ask: Boolean? = false,
        online: Boolean = true,
        env: FakeEnv = FakeEnv(nano, online),
        settings: MemSettings = MemSettings(ask),
    ): CheckController {
        // A foreground test dispatcher (advanceUntilIdle skips backgroundScope work). Collectors only suspend, so idle is reached.
        val scope = CoroutineScope(StandardTestDispatcher(testScheduler) + SupervisorJob())
        val c = CheckController(adapters, env, settings, scope, clock = { testScheduler.currentTime })
        runCurrent()
        return c
    }

    private fun CheckController.typeAndCheck(text: String) { setText(text); check() }

    @Test fun quickLookShowsAtOnceThenUpgradesToTheOnDeviceVerdict() = runTest {
        val answer = CompletableDeferred<OnDeviceText>()
        val spy = SpyAdapters(available = true).apply { onDevice = { answer.await() } }
        val c = controller(spy, nano = NanoStatus.AVAILABLE, ask = null)
        assertFalse("ask defaults off when Nano is available", c.state.value.askBeforeCloud)
        val s01 = fx("s01")
        c.typeAndCheck(s01.text)
        runCurrent()
        val checking = c.state.value
        assertEquals(Phase.CHECKING, checking.phase)
        assertNotNull("stage-0 quick look is shown instantly", checking.quick)
        assertEquals(Source.RULES, checking.quick!!.source)
        assertEquals(Stage.ON_DEVICE, checking.stage)
        assertNull(checking.result)

        answer.complete(OnDeviceText(FakeCloud.verdictJson(s01.text), InferenceSourceTag.ON_DEVICE))
        advanceUntilIdle()
        val done = c.state.value
        assertEquals(Phase.RESULT, done.phase)
        assertEquals(Source.ON_DEVICE, done.result!!.source)
        assertEquals(Verdict.SCAM, done.result!!.verdict)
        assertNull(done.result!!.sentToCloud)
        assertNull(done.quickReason)
        assertEquals(1, spy.onDevicePrompts.size)
        assertTrue("nothing went to a cloud-capable adapter", spy.hybridPrompts.isEmpty() && spy.cloudPrompts.isEmpty())
    }

    @Test fun nanoUnavailableMasksOnThePhoneThenUsesTheHybridModel() = runTest {
        val spy = SpyAdapters(available = false)
        val c = controller(spy, ask = false)
        val s04 = fx("s04")
        c.typeAndCheck(s04.text)
        assertEquals("set as the check starts", Stage.CLOUD_VERDICT, c.state.value.stage)
        advanceUntilIdle()
        val r = c.state.value.result!!
        assertEquals(Source.CLOUD, r.source)
        assertEquals(1, spy.hybridPrompts.size)
        assertTrue(spy.onDevicePrompts.isEmpty())
        assertNoPii(spy.hybridPrompts[0], s04)
        assertEquals("sentToCloud is exactly the masked block", FakeCloud.messageOf(spy.hybridPrompts[0]), r.sentToCloud)
        assertTrue(r.sentToCloud!!.contains("[PHONE_1]"))
        // Red flags are unmasked on the phone: their quotes are in the original message.
        for (f in r.redFlags) assertTrue(f.quote, s04.text.lowercase().contains(f.quote.lowercase()))
    }

    @Test fun askBeforeCloudDefaultsOnWithoutNanoAndDecliningSendsNothing() = runTest {
        val spy = SpyAdapters(available = false)
        val c = controller(spy, ask = null)
        assertTrue("ask defaults ON when Nano isn't available", c.state.value.askBeforeCloud)
        val s04 = fx("s04")
        c.typeAndCheck(s04.text)
        advanceUntilIdle()
        val s = c.state.value
        assertEquals(Phase.RESULT, s.phase)
        assertEquals(QuickReason.ASK_FIRST, s.quickReason)
        // QA7-P1-04: the quick verdict comes first; the sheet opens only from "Check with Gemini in the cloud (masked)".
        assertNull("the sheet never opens by itself", s.consent)
        assertTrue(spy.hybridPrompts.isEmpty())
        c.askCloud()
        val consent = c.state.value.consent!!
        assertEquals(ConsentPurpose.CHECK, consent.purpose)
        assertEquals("the sheet shows exactly what core would send", maskText(s04.text, detectNames(s04.text)).masked, consent.masked)
        for (p in s04.pii) assertFalse(leaks(consent.masked, p))

        c.declineConsent()
        advanceUntilIdle()
        assertNull(c.state.value.consent)
        assertEquals(QuickReason.ASK_FIRST, c.state.value.quickReason)

        // Explain asks again; declining that sends nothing either.
        c.explain()
        advanceUntilIdle()
        assertEquals(ConsentPurpose.EXPLAIN, c.state.value.consent?.purpose)
        c.declineConsent()
        advanceUntilIdle()
        assertEquals(OpinionUi.Idle, c.state.value.opinion)
        assertTrue("no cloud call without consent", spy.hybridPrompts.isEmpty() && spy.cloudPrompts.isEmpty())
    }

    @Test fun acceptingTheSheetSendsExactlyThePreviewedMaskedText() = runTest {
        val spy = SpyAdapters(available = false)
        val c = controller(spy, ask = true)
        val s04 = fx("s04")
        c.typeAndCheck(s04.text)
        advanceUntilIdle()
        c.askCloud()
        val preview = c.state.value.consent!!.masked
        c.confirmConsent()
        advanceUntilIdle()
        assertEquals(1, spy.hybridPrompts.size)
        assertEquals(preview, FakeCloud.messageOf(spy.hybridPrompts[0]))
        assertEquals(Source.CLOUD, c.state.value.result!!.source)

        // Explain: the sheet is skipped only when its masked text is identical to the one already approved.
        c.explain()
        advanceUntilIdle()
        val s = c.state.value
        if (s.consent != null) { c.confirmConsent(); advanceUntilIdle() }
        assertTrue(c.state.value.opinion is OpinionUi.Ready)
        assertEquals(1, spy.cloudPrompts.size)
        assertNoPii(spy.cloudPrompts[0], s04)
    }

    @Test fun hidingAWordInTheSheetMasksItToo() = runTest {
        val spy = SpyAdapters(available = false)
        val c = controller(spy, ask = true)
        val text = "Salam, this is Kamran from the Jazz office. Your SIM will be blocked today. Send your CNIC and the code we sent to keep it."
        c.typeAndCheck(text)
        advanceUntilIdle()
        c.askCloud()
        val word = "Kamran"
        c.toggleHide(word)
        val consent = c.state.value.consent!!
        assertFalse(consent.masked.contains(word))
        assertTrue(word in consent.residual)
        c.confirmConsent()
        advanceUntilIdle()
        assertFalse(FakeCloud.messageOf(spy.hybridPrompts.single()).contains(word))
    }

    @Test fun dailyLimit429ShowsTheLimitStateAndKeepsTheQuickResult() = runTest {
        val spy = SpyAdapters(available = false).apply {
            hybrid = { throw RuntimeException("[429] Quota exceeded for metric: GenerateRequestsPerDayPerProjectPerModel-FreeTier") }
        }
        val c = controller(spy, ask = false)
        c.typeAndCheck(fx("s01").text)
        advanceUntilIdle()
        val s = c.state.value
        assertEquals(Phase.RESULT, s.phase)
        assertEquals(QuickReason.CLOUD_LIMIT, s.quickReason)
        assertEquals(Source.RULES, s.result!!.source)
        assertEquals("the quick result is kept", s.quick!!.verdict, s.result!!.verdict)
        assertEquals("no retry loop", 1, spy.hybridPrompts.size)
        assertNull(s.consent)
    }

    @Test fun perMinute429IsBusyNotTheDailyLimit() = runTest {
        val spy = SpyAdapters(available = false).apply { hybrid = { throw FakeRateLimit() } }
        val c = controller(spy, ask = false)
        c.typeAndCheck(fx("s03").text)
        advanceUntilIdle()
        assertEquals(QuickReason.CLOUD_BUSY, c.state.value.quickReason)
        assertEquals(1, spy.hybridPrompts.size)
    }

    @Test fun explainSendsOnlyMaskedTextAndUnmasksOnThePhone() = runTest {
        val spy = SpyAdapters(available = false)
        val c = controller(spy, ask = false)
        val s04 = fx("s04")
        c.typeAndCheck(s04.text)
        advanceUntilIdle()
        c.explain()
        assertEquals(Screen.EXPLAIN, c.state.value.screen)
        assertTrue(c.state.value.opinion is OpinionUi.Loading)
        advanceUntilIdle()
        val ready = c.state.value.opinion as OpinionUi.Ready
        val sent = FakeCloud.messageOf(spy.cloudPrompts.single())
        assertNoPii(spy.cloudPrompts.single(), s04)
        assertEquals("the blue box shows exactly what was sent", sent, ready.opinion.maskedPayload)
        assertTrue(sent.contains("[PERSON_1]"))
        // The fake cloud answers with placeholders; core swapped the real name back in on the phone.
        val all = (ready.opinion.steps + ready.opinion.explanation).joinToString(" ")
        assertTrue(all, all.contains("Bilal"))
        assertFalse(all, all.contains("[PERSON_"))
        assertEquals(ready.redaction.masked, ready.opinion.maskedPayload)
    }

    @Test fun explainDailyLimitKeepsTheFirstResult() = runTest {
        val spy = SpyAdapters(available = false).apply { cloud = { throw RuntimeException("429 RESOURCE_EXHAUSTED: per day quota") } }
        val c = controller(spy, ask = false)
        c.typeAndCheck(fx("s04").text)
        advanceUntilIdle()
        val first = c.state.value.result
        c.explain()
        advanceUntilIdle()
        val op = c.state.value.opinion as OpinionUi.Failed
        assertEquals(OpinionError.LIMIT, op.error)
        assertEquals(first, c.state.value.result)
        assertEquals(1, spy.cloudPrompts.size)
    }

    @Test fun offlineGivesTheQuickCheckAndNoCalls() = runTest {
        val spy = SpyAdapters(available = false)
        val c = controller(spy, ask = false, online = false)
        c.typeAndCheck(fx("s04").text)
        advanceUntilIdle()
        assertEquals(QuickReason.OFFLINE, c.state.value.quickReason)
        assertNull(c.state.value.consent)
        c.explain()
        advanceUntilIdle()
        assertEquals(OpinionError.OFFLINE, (c.state.value.opinion as OpinionUi.Failed).error)
        assertTrue(spy.hybridPrompts.isEmpty() && spy.cloudPrompts.isEmpty())
    }

    @Test fun ordinaryChatIsInstantWithNoModelCall() = runTest {
        val spy = SpyAdapters(available = true)
        val c = controller(spy, nano = NanoStatus.AVAILABLE)
        c.typeAndCheck(fx("n01").text)
        advanceUntilIdle()
        val s = c.state.value
        assertEquals(Phase.RESULT, s.phase)
        assertEquals(Source.RULES, s.result!!.source)
        assertEquals(Verdict.SAFE, s.result!!.verdict)
        assertNull(s.quickReason)
        assertTrue(spy.onDevicePrompts.isEmpty() && spy.hybridPrompts.isEmpty())
    }

    @Test fun stopWaitingKeepsTheQuickLook() = runTest {
        val spy = SpyAdapters(available = true).apply { onDevice = { CompletableDeferred<OnDeviceText>().await() } }
        val c = controller(spy, nano = NanoStatus.AVAILABLE)
        c.typeAndCheck(fx("s03").text)
        runCurrent()
        c.stopWaiting()
        advanceUntilIdle()
        val s = c.state.value
        assertEquals(Phase.RESULT, s.phase)
        assertEquals(QuickReason.STOPPED, s.quickReason)
        assertEquals(s.quick, s.result)
    }

    @Test fun theSettingIsPersistedAndWins() = runTest {
        val settings = MemSettings(null)
        val c = controller(SpyAdapters(), settings = settings)
        assertTrue(c.state.value.askBeforeCloud)
        c.setAskBeforeCloud(false)
        runCurrent()
        assertEquals(false, settings.flow.value)
        assertFalse(c.state.value.askBeforeCloud)
    }

    /** QA7-P1-04: an opened warning, a share or a sample shows the quick verdict first; the sheet waits for the tap. */
    @Test fun openedWarningsSharesAndSamplesShowTheVerdictBeforeAnyCloudQuestion() = runTest {
        for (origin in listOf(com.scamshield.app.history.CheckOrigin.SMS, com.scamshield.app.history.CheckOrigin.SHARED, com.scamshield.app.history.CheckOrigin.SAMPLE)) {
            val spy = SpyAdapters(available = false)
            val c = controller(spy, ask = null)
            c.checkShared(fx("s03").text, origin)
            advanceUntilIdle()
            val s = c.state.value
            assertEquals(Phase.RESULT, s.phase)
            assertTrue("the quick verdict is on screen", s.result!!.verdict != Verdict.SAFE)
            assertEquals(QuickReason.ASK_FIRST, s.quickReason)
            assertNull("$origin: no sheet in front of the verdict", s.consent)
            assertTrue(spy.hybridPrompts.isEmpty() && spy.cloudPrompts.isEmpty())
            c.askCloud()
            assertEquals(ConsentPurpose.CHECK, c.state.value.consent?.purpose)
            assertTrue("still nothing sent before Send", spy.hybridPrompts.isEmpty())
        }
    }

    @Test fun sharedTextStartsAFreshCheck() = runTest {
        val spy = SpyAdapters(available = false)
        val c = controller(spy, ask = false)
        c.checkShared("  ${fx("s06").text}  ")
        advanceUntilIdle()
        assertEquals(fx("s06").text, c.state.value.text)
        assertEquals(Phase.RESULT, c.state.value.phase)
    }

    /** App-level tripwire: every fixture through check + explain with Nano unavailable and no asking. */
    @Test fun noFixturePiiReachesTheCloudThroughTheController() = runTest {
        for (f in FIXTURES) {
            val spy = SpyAdapters(available = false)
            val c = controller(spy, ask = false)
            c.typeAndCheck(f.text)
            advanceUntilIdle()
            if (c.state.value.phase == Phase.RESULT && c.state.value.result!!.verdict != Verdict.SAFE) {
                c.explain()
                advanceUntilIdle()
            }
            for (p in spy.hybridPrompts + spy.cloudPrompts) assertNoPii(p, f)
            c.checkAnother()
        }
    }

    @Test fun fakeCloudAnswersAreSchemaValidForEveryFixture() {
        val strict = Json { ignoreUnknownKeys = false }
        for (f in FIXTURES) {
            val masked = maskText(f.text).masked
            val v = strict.decodeFromString(VerdictOutput.serializer(), FakeCloud.verdictJson(masked))
            assertTrue(v.redFlags.size <= 4)
            val o = strict.decodeFromString(SecondOpinionOutput.serializer(), FakeCloud.secondOpinionJson(masked))
            assertTrue(o.steps.isNotEmpty() && o.title.isNotBlank())
        }
    }

    @Test fun fakeCloudModesNeverReachTheRealCloud() = runTest {
        val real = SpyAdapters(available = false)
        var mode = FakeCloudMode.ON
        val fake = FakeCloudAdapters(real, mode = { mode }, hybridDelayMs = 0, cloudDelayMs = 0)
        fake.runHybrid("x", SchemaRef.VERDICT)
        fake.runCloud("x", SchemaRef.SECOND_OPINION)
        mode = FakeCloudMode.LIMIT
        assertEquals(CloudFailure.DAILY_LIMIT, classifyCloudError(runCatching { fake.runCloud("x", SchemaRef.SECOND_OPINION) }.exceptionOrNull()!!))
        mode = FakeCloudMode.BUSY
        assertEquals(CloudFailure.BUSY, classifyCloudError(runCatching { fake.runHybrid("x", SchemaRef.VERDICT) }.exceptionOrNull()!!))
        assertTrue(real.hybridPrompts.isEmpty() && real.cloudPrompts.isEmpty())
        mode = FakeCloudMode.OFF
        fake.runHybrid("x", SchemaRef.VERDICT)
        assertEquals(1, real.hybridPrompts.size)
    }

    @Test fun cloudErrorsAreClassifiedLikeTheWeb() {
        assertEquals(CloudFailure.DAILY_LIMIT, classifyCloudError(RuntimeException("Quota exceeded: GenerateRequestsPerDayPerProjectPerModel")))
        assertEquals(CloudFailure.BUSY, classifyCloudError(RuntimeException("HTTP 429 Too Many Requests")))
        assertEquals(CloudFailure.BUSY, classifyCloudError(IllegalStateException("wrapped", RuntimeException("RESOURCE_EXHAUSTED"))))
        assertEquals(CloudFailure.OTHER, classifyCloudError(RuntimeException("Unable to resolve host")))
    }
}

private class FakeRateLimit : RuntimeException("[429] Resource exhausted: rate limit per minute")
