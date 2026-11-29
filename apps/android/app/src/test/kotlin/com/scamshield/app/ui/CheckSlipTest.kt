package com.scamshield.app.ui

import android.app.Application
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.assertIsDisplayed
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.scamshield.app.check.CheckController
import com.scamshield.app.check.CheckUiState
import com.scamshield.app.check.Copy
import com.scamshield.app.check.FIXTURES
import com.scamshield.app.check.FakeEnv
import com.scamshield.app.check.MemSettings
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.check.OpinionUi
import com.scamshield.app.check.QuickReason
import com.scamshield.app.check.SpyAdapters
import com.scamshield.app.check.fx
import com.scamshield.app.community.ReportCopy
import com.scamshield.app.history.CheckOrigin
import com.scamshield.app.ui.theme.ScamShieldTheme
import com.scamshield.core.Source
import com.scamshield.core.Verdict
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * QA round 7: what the verdict slip offers (one primary action, the report words, provenance after a second opinion).
 * The states come from the real CheckController with fake adapters (no network).
 */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(AndroidJUnit4::class)
@Config(sdk = [36], qualifiers = "w411dp-h891dp-xhdpi", application = Application::class)
class CheckSlipTest {
    @get:Rule val compose = createComposeRule()

    private fun drive(ask: Boolean? = true, block: suspend TestScope.(CheckController) -> Unit): CheckUiState {
        var out: CheckUiState? = null
        runTest {
            val scope = CoroutineScope(StandardTestDispatcher(testScheduler) + SupervisorJob())
            val c = CheckController(SpyAdapters(available = false), FakeEnv(NanoStatus.UNAVAILABLE), MemSettings(ask), scope, clock = { 1_000L })
            runCurrent()
            block(c)
            out = c.state.value
            scope.cancel()
        }
        return out!!
    }

    private fun show(s: CheckUiState) {
        compose.setContent { ScamShieldTheme { CheckApp(s, object : CheckActions {}, fixedNow = 5_000L) } }
        compose.waitForIdle()
    }

    private fun count(text: String) = compose.onAllNodesWithText(text, substring = false).fetchSemanticsNodes().size

    @Test fun checkFirstQuickResultHasOneCloudButtonAndNoScamReport() {
        val s = FIXTURES.asSequence().map { f -> drive { c -> c.setText(f.text); c.check(); advanceUntilIdle() } }
            .first { it.result?.verdict == Verdict.SUSPICIOUS && it.quickReason == QuickReason.ASK_FIRST }
        assertNull("the sheet waits for the tap", s.consent)
        show(s)
        compose.onAllNodesWithText(Copy.ASK_CLOUD).assertCountEquals(1)
        assertEquals("no second dark cloud button", 0, count(Copy.EXPLAIN))
        assertEquals("a check-first message is not called a scam", 0, count(ReportCopy.BUTTON))
        assertEquals(1, count(ReportCopy.BUTTON_MESSAGE))
    }

    @Test fun scamQuickResultReportsAScam() {
        val s = drive { c -> c.setText(fx("s01").text); c.check(); advanceUntilIdle() }
        assertEquals(Verdict.SCAM, s.result!!.verdict)
        assertEquals(QuickReason.ASK_FIRST, s.quickReason)
        show(s)
        compose.onAllNodesWithText(Copy.ASK_CLOUD).assertCountEquals(1)
        assertEquals(0, count(Copy.EXPLAIN))
        assertEquals(1, count(ReportCopy.BUTTON))
    }

    @Test fun anOpenedSampleShowsTheVerdictFirstAndNoReport() {
        val s = drive { c -> c.checkShared(fx("s03").text, CheckOrigin.SAMPLE); advanceUntilIdle() }
        assertNull("never the sheet in front of the verdict", s.consent)
        show(s)
        compose.onNodeWithText(Copy.ASK_CLOUD).assertIsDisplayed()
        assertEquals(0, count(ReportCopy.BUTTON) + count(ReportCopy.BUTTON_MESSAGE))
    }

    @Test fun afterASecondOpinionTheSlipNoLongerSaysQuickCheckOnly() {
        val s = drive { c ->
            c.setText(fx("s04").text); c.check(); advanceUntilIdle()
            c.explain(); advanceUntilIdle()
            c.confirmConsent(); advanceUntilIdle()
            c.back()
        }
        assertEquals(Source.RULES, s.result!!.source)
        assertTrue(s.opinion is OpinionUi.Ready)
        show(s)
        assertEquals(0, count(Copy.QUICK_ONLY_TITLE))
        assertEquals(0, count(Copy.ASK_CLOUD))
        assertEquals(0, count("Quick check only"))
        assertEquals(1, count(Copy.OPINION_DONE_TITLE))
        assertEquals(1, count(Copy.READ_OPINION))
        assertEquals("no false \"0 bytes\"", 0, count("0 bytes"))
    }
}
