package com.scamshield.app.ui

import android.app.Application
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.scamshield.app.check.CheckController
import com.scamshield.app.check.CheckUiState
import com.scamshield.app.check.FakeEnv
import com.scamshield.app.check.MemSettings
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.check.Phase
import com.scamshield.app.check.SpyAdapters
import com.scamshield.app.check.fx
import com.scamshield.app.i18n.AppLang
import com.scamshield.app.i18n.trIn
import com.scamshield.app.read.FakeSpeech
import com.scamshield.app.read.ReadAloudController
import com.scamshield.app.ui.components.placedFlags
import com.scamshield.app.ui.theme.ScamShieldTheme
import com.scamshield.core.UiLang
import com.scamshield.core.Verdict
import com.scamshield.core.spokenSummary
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** "Read this to me" on the real Check slip (Phase 9.2), with a fake TextToSpeech. */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(AndroidJUnit4::class)
@Config(sdk = [36], qualifiers = "w411dp-h891dp-xhdpi", application = Application::class)
class ReadAloudUiTest {
    @get:Rule val compose = createComposeRule()

    @After fun english() = AppLang.set(UiLang.EN)

    /** The s01 fake-prize scam as the quick check (ask first, no Nano): a verdict on the slip. */
    private fun scamState(): CheckUiState {
        var out: CheckUiState? = null
        runTest {
            val scope = CoroutineScope(StandardTestDispatcher(testScheduler) + SupervisorJob())
            val c = CheckController(SpyAdapters(available = false), FakeEnv(NanoStatus.UNAVAILABLE), MemSettings(true), scope, clock = { 1_000L })
            runCurrent()
            c.setText(fx("s01").text)
            c.check()
            advanceUntilIdle()
            out = c.state.value
            scope.cancel()
        }
        return out!!.also { assertEquals(Verdict.SCAM, it.result!!.verdict) }
    }

    private var settings = 0
    private fun reader(e: FakeSpeech) = ReadAloudController(e, openSettings = { settings++ })

    private fun show(s: CheckUiState, ra: ReadAloudController) {
        compose.setContent {
            ScamShieldTheme { CompositionLocalProvider(LocalReadAloud provides ra) { CheckApp(s, object : CheckActions {}, fixedNow = 5_000L) } }
        }
        compose.waitForIdle()
    }

    private fun count(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().size

    @Test fun readsWhatTheSlipShowsThenStops() {
        val s = scamState()
        val e = FakeSpeech()
        val ra = reader(e)
        show(s, ra)
        compose.onNodeWithText("Read this to me").performScrollTo().performClick()
        compose.waitForIdle()
        val r = s.result!!
        val want = spokenSummary(checkSpeech(s, r, placedFlags(s.text, r.redFlags), UiLang.EN), UiLang.EN).sentences
        assertEquals(want, e.texts)
        assertEquals("This looks like a scam.", e.texts[0])
        assertEquals("quick check: the small stamp line as shown", "Quick check.", e.texts[1])
        assertTrue("warning signs read", e.texts.contains("Warning signs:"))
        assertTrue(e.texts.any { it.startsWith("One: ") })
        compose.onNodeWithText("Stop reading").performClick()
        compose.waitForIdle()
        assertNull(ra.ui.reading)
        assertTrue(e.stops >= 1)
        assertEquals(1, count("Read this to me"))
    }

    @Test fun leavingTheResultStopsReading() {
        val s = scamState()
        val e = FakeSpeech()
        val ra = reader(e)
        var state by mutableStateOf(s)
        compose.setContent {
            ScamShieldTheme { CompositionLocalProvider(LocalReadAloud provides ra) { CheckApp(state, object : CheckActions {}, fixedNow = 5_000L) } }
        }
        compose.onNodeWithText("Read this to me").performScrollTo().performClick()
        compose.waitForIdle()
        assertEquals(true, ra.ui.reading?.startsWith("check@"))
        val stops = e.stops
        state = s.copy(phase = Phase.EDITING, result = null, text = "") // "Check another message"
        compose.waitForIdle()
        assertNull("a new check stops the reading", ra.ui.reading)
        assertTrue(e.stops > stops)
    }

    @Test fun noUrduVoiceShowsTheCalmNoteWithEnglishAndSettings() {
        val s = scamState()
        AppLang.set(UiLang.UR)
        val e = FakeSpeech(voiceList = listOf(FakeSpeech.EN_LOCAL))
        val ra = reader(e)
        show(s, ra)
        compose.onNodeWithText(trIn(UiLang.UR, "read.button")).performScrollTo().performClick()
        compose.waitForIdle()
        assertTrue(e.spoken.isEmpty())
        assertEquals(1, count(trIn(UiLang.UR, "read.noUrdu")))
        assertEquals("No Urdu voice is installed on this phone. You can add one in your phone’s settings.", trIn(UiLang.EN, "read.noUrdu"))
        compose.onNodeWithText(trIn(UiLang.UR, "read.openSettings")).performScrollTo().performClick()
        assertEquals(1, settings)
        compose.onNodeWithText(trIn(UiLang.UR, "read.inEnglish")).performScrollTo().performClick()
        compose.waitForIdle()
        val r = s.result!!
        assertEquals(spokenSummary(checkSpeech(s, r, placedFlags(s.text, r.redFlags), UiLang.EN), UiLang.EN).sentences, e.texts)
        assertEquals("the note goes once English is reading", 0, count(trIn(UiLang.UR, "read.noUrdu")))
        assertEquals(1, count(trIn(UiLang.UR, "read.stop")))
    }

    @Test fun urduVoiceReadsUrdu() {
        val s = scamState()
        AppLang.set(UiLang.UR)
        val e = FakeSpeech(voiceList = listOf(FakeSpeech.EN_LOCAL, FakeSpeech.UR_LOCAL))
        val ra = reader(e)
        show(s, ra)
        compose.onNodeWithText(trIn(UiLang.UR, "read.button")).performScrollTo().performClick()
        compose.waitForIdle()
        assertEquals(FakeSpeech.UR_LOCAL, e.used)
        assertEquals("یہ فراڈ لگتا ہے۔", e.texts[0])
        assertEquals("فوری جانچ۔", e.texts[1])
        assertTrue(e.texts.contains("خطرے کی نشانیاں:"))
    }

    @Test fun screenshotAndSecondOpinionSpeech() {
        val shot = com.scamshield.core.ScreenshotResult(
            Verdict.SCAM, com.scamshield.core.EditSignal.LOOKS_EDITED, 0.8,
            listOf(com.scamshield.core.ScreenshotFinding("The time 14:72 is not real", "Edited receipts often get this wrong.", com.scamshield.core.ScreenshotArea.TIME)),
            "Check your own balance first", 1200,
        )
        assertEquals(
            listOf(
                "Check first.", "Looks edited.", "Check your own balance first.",
                "Do this instead: open your own wallet or bank app and check your balance. A screenshot is never proof of payment.",
                "Warning signs:", "One: The time 14:72 is not real. Edited receipts often get this wrong.",
            ),
            spokenSummary(screenshotSpeech(shot, UiLang.EN), UiLang.EN).sentences,
        )
        val ur = spokenSummary(screenshotSpeech(shot, UiLang.UR), UiLang.UR).sentences
        assertEquals("پہلے تصدیق کریں۔", ur[0])
        assertTrue(ur.any { it.startsWith(trIn(UiLang.UR, "check.shotDoInsteadLead")) })

        val op = com.scamshield.core.SecondOpinion(
            verdict = Verdict.SCAM, confidence = 0.95, category = com.scamshield.core.ScamCategory.FAKE_PRIZE,
            title = "This is a fake prize scam", explanation = "Ayesha, no real draw asks for a fee.", steps = listOf("Delete it", "Block 0311 0000482"),
            reportTo = emptyList(), maskedPayload = "", latencyMs = 900,
        )
        val local = spokenSummary(opinionSpeech(op), UiLang.EN).sentences
        assertEquals(listOf("What to do:", "One: Delete it.", "Two: Block 0311 0000482."), local.takeLast(3))
        // An online-only voice: the unmasked answer is masked again on the phone first.
        val online = spokenSummary(opinionSpeech(op), UiLang.EN, com.scamshield.core.SpokenOptions(online = true, names = listOf("Ayesha"))).text
        assertTrue(online, !online.contains("Ayesha") && !online.contains("0000482") && online.contains("a name") && online.contains("a number"))
    }

    @Test fun hiddenWhenThePhoneHasNoSpeechEngine() {
        val s = scamState()
        var ra by mutableStateOf<ReadAloudController?>(reader(FakeSpeech(engine = false)))
        compose.setContent {
            ScamShieldTheme { CompositionLocalProvider(LocalReadAloud provides ra) { CheckApp(s, object : CheckActions {}, fixedNow = 5_000L) } }
        }
        compose.waitForIdle()
        assertEquals(0, count("Read this to me"))
        // And with no reader at all (tests and previews).
        ra = null
        compose.waitForIdle()
        assertEquals(0, count("Read this to me"))
        // Control: with an engine the same slip has the button.
        ra = reader(FakeSpeech())
        compose.waitForIdle()
        assertEquals(1, count("Read this to me"))
    }
}
