package com.scamshield.app.ui

import android.app.Application
import android.content.Intent
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.scamshield.app.check.CheckController
import com.scamshield.app.check.CheckUiState
import com.scamshield.app.check.FIXTURES
import com.scamshield.app.check.FakeEnv
import com.scamshield.app.check.MemSettings
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.check.Phase
import com.scamshield.app.check.SpyAdapters
import com.scamshield.app.check.askFamilyMessageFor
import com.scamshield.app.check.fx
import com.scamshield.app.community.WaveUi
import com.scamshield.app.i18n.AppLang
import com.scamshield.app.ui.theme.ScamShieldTheme
import com.scamshield.core.ASK_FAMILY_STRINGS
import com.scamshield.core.SCAM_WAVE_STRINGS
import com.scamshield.core.ScamCategory
import com.scamshield.core.ScamWave
import com.scamshield.core.ScamWaveReason
import com.scamshield.core.UiLang
import com.scamshield.core.Verdict
import com.scamshield.core.buildAskFamilyMessage
import com.scamshield.core.scamWaveText
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** "Ask family before you pay" (9.3) on the result slip and the "Going around this week" banner (9.4) on Check. */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(AndroidJUnit4::class)
@Config(sdk = [36], qualifiers = "w411dp-h891dp-xhdpi", application = Application::class)
class AskFamilyAndWaveUiTest {
    @get:Rule val compose = createComposeRule()

    @After fun english() = AppLang.set(UiLang.EN)

    private fun drive(nano: NanoStatus = NanoStatus.AVAILABLE, block: suspend TestScope.(CheckController) -> Unit): CheckUiState {
        var out: CheckUiState? = null
        runTest {
            val scope = CoroutineScope(StandardTestDispatcher(testScheduler) + SupervisorJob())
            val c = CheckController(SpyAdapters(available = nano == NanoStatus.AVAILABLE), FakeEnv(nano), MemSettings(false), scope, clock = { 1_000L })
            runCurrent()
            block(c)
            out = c.state.value
            scope.cancel()
        }
        return out!!
    }

    private fun checked(id: String, nano: NanoStatus = NanoStatus.AVAILABLE) = drive(nano) { c -> c.setText(fx(id).text); c.check(); advanceUntilIdle() }

    private var shown: androidx.compose.runtime.MutableState<Triple<CheckUiState, WaveUi?, CheckActions>>? = null

    /** setContent once per test; later calls swap the state. */
    private fun show(s: CheckUiState, wave: WaveUi? = null, actions: CheckActions = object : CheckActions {}) {
        val v = Triple(s, wave, actions)
        val st = shown
        if (st == null) {
            val holder = androidx.compose.runtime.mutableStateOf(v)
            shown = holder
            compose.setContent { val (a, w, act) = holder.value; ScamShieldTheme { CheckApp(a, act, fixedNow = 5_000L, wave = w) } }
        } else {
            st.value = v
        }
        compose.waitForIdle()
    }

    private fun count(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().size

    @Test fun scamResultSharesOnlyTheMaskedSummaryThroughTheShareSheet() {
        val s = checked("s01")
        val r = s.result!!
        assertEquals(Verdict.SCAM, r.verdict)
        show(s)
        val button = ASK_FAMILY_STRINGS.getValue(UiLang.EN).BUTTON
        compose.onNodeWithText(button).performScrollTo().performClick()
        val chooser = shadowOf(ApplicationProvider.getApplicationContext<Application>()).nextStartedActivity
        assertNotNull("the share sheet opened", chooser)
        assertEquals(Intent.ACTION_CHOOSER, chooser.action)
        @Suppress("DEPRECATION") val send = chooser.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)!!
        assertEquals(Intent.ACTION_SEND, send.action)
        assertEquals("text/plain", send.type)
        val text = send.getStringExtra(Intent.EXTRA_TEXT)!!
        assertEquals(buildAskFamilyMessage(s.text, r.verdict, r.category, s.names, UiLang.EN, s.hidden)!!.text, text)
        assertTrue(text.startsWith("ScamShield says a message I got is a scam"))
        for (p in fx("s01").pii) assertFalse("leaks $p", text.contains(p, ignoreCase = true))
        assertFalse("never the raw message", text.contains(s.text))
    }

    @Test fun onScamAndCheckFirstOnlyNeverOnSafeInEnglishAndUrdu() {
        val safe = FIXTURES.filter { it.label == "safe" }.take(3).map { f -> drive { c -> c.setText(f.text); c.check(); advanceUntilIdle() } }
        for (s in safe) {
            assertEquals(Verdict.SAFE, s.result!!.verdict)
            assertNull(askFamilyMessageFor(s, s.result!!, UiLang.EN, unchecked = false))
        }
        show(safe.first())
        assertEquals(0, count(ASK_FAMILY_STRINGS.getValue(UiLang.EN).BUTTON))

        val checkFirst = FIXTURES.filter { it.label == "suspicious" }.asSequence().map { f -> drive { c -> c.setText(f.text); c.check(); advanceUntilIdle() } }
            .first { it.result?.verdict == Verdict.SUSPICIOUS && it.quickReason == null }
        val msg = askFamilyMessageFor(checkFirst, checkFirst.result!!, UiLang.EN, unchecked = false)!!
        assertTrue(msg.text.startsWith("ScamShield says to check a message I got first."))

        AppLang.set(UiLang.UR)
        show(checked("s01"))
        val ur = ASK_FAMILY_STRINGS.getValue(UiLang.UR).BUTTON
        compose.onNodeWithText(ur).performScrollTo()
        assertEquals(1, count(ur))
    }

    @Test fun notOfferedOnANotCheckedYetSlip() {
        // No Nano, ask first: the quick verdict is shown with "Check with Gemini in the cloud"; a scam quick check is
        // still a verdict (stamp), a "not checked yet" slip has none.
        val s = checked("s01", NanoStatus.UNAVAILABLE)
        assertNull(askFamilyMessageFor(s, s.result!!, UiLang.EN, unchecked = true))
    }

    private val wave = ScamWave(ScamCategory.COURIER_FEE, 4, 1, ScamWaveReason.COMPUTED)

    @Test fun waveBannerOnTheEmptyCheckScreenWithBothLinks() {
        var seeBoard = 0
        var hide = 0
        val actions = object : CheckActions {
            override fun onWaveSeeBoard() { seeBoard++ }
            override fun onWaveHide() { hide++ }
        }
        val empty = drive { }
        assertEquals(Phase.EDITING, empty.phase)
        show(empty, WaveUi(wave, "courier_fee:2967"), actions)
        val t = scamWaveText(wave, UiLang.EN)
        compose.onNodeWithText(t.title).assertExists()
        compose.onNodeWithText("${t.body} ${t.nextStep}").assertExists()
        compose.onNodeWithText(SCAM_WAVE_STRINGS.getValue(UiLang.EN).SEE_BOARD).performClick()
        compose.onNodeWithText(SCAM_WAVE_STRINGS.getValue(UiLang.EN).DISMISS).performClick()
        assertEquals(1, seeBoard)
        assertEquals(1, hide)
        // Not on a result, and not when there is no wave.
        show(checked("s01"), WaveUi(wave, "k"))
        assertEquals(0, count(t.title))
    }

    @Test fun waveBannerInUrdu() {
        AppLang.set(UiLang.UR)
        show(drive { }, WaveUi(wave, "k"))
        compose.onNodeWithText(scamWaveText(wave, UiLang.UR).title).assertExists()
        compose.onNodeWithText(SCAM_WAVE_STRINGS.getValue(UiLang.UR).DISMISS).assertExists()
    }

    /** 9.2b: Under the hood shows the learned check's score per check, as information only (no n-grams). */
    @Test fun underTheHoodShowsTheLearnedLine() {
        val s = checked("s01")
        val r = s.result!!
        val learned = r.learned!!
        assertTrue(!learned.used)
        val row = com.scamshield.app.history.buildRecord(
            com.scamshield.app.history.HistoryInput("id", 1_000, com.scamshield.app.history.CheckOrigin.TYPED, s.text, r, s.names, s.hidden, null,
                emptyList(), null, NanoStatus.AVAILABLE, "m", "v"),
        )
        compose.setContent { ScamShieldTheme { HoodScreen(listOf(row), s, PrefsUi(), object : CheckActions {}) } }
        compose.waitForIdle()
        val line = "Learned check (on this device): score ${"%.2f".format(java.util.Locale.US, learned.score)}, not used for the verdict"
        compose.onNode(androidx.compose.ui.test.hasScrollToNodeAction()).performScrollToNode(androidx.compose.ui.test.hasText(line))
        compose.onNodeWithText(line).assertExists()
        for (t in learned.top) assertEquals("n-gram not shown: ${t.text}", 0, compose.onAllNodesWithText(t.text.trim(), substring = false).fetchSemanticsNodes().size)
    }
}
