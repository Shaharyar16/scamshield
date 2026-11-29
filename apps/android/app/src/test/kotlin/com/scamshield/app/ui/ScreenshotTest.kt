package com.scamshield.app.ui

import android.app.Application
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performScrollTo
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.github.takahirom.roborazzi.captureRoboImage
import com.scamshield.app.check.CheckController
import com.scamshield.app.check.CheckUiState
import com.scamshield.app.check.FIXTURES
import com.scamshield.app.check.FakeEnv
import com.scamshield.app.check.MemSettings
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.check.OpinionUi
import com.scamshield.app.check.Phase
import com.scamshield.app.check.SpyAdapters
import com.scamshield.app.check.fx
import com.scamshield.app.ui.theme.ScamShieldTheme
import com.scamshield.core.InferenceSourceTag
import com.scamshield.core.OnDeviceText
import com.scamshield.core.Verdict
import com.scamshield.core.analyzeHeuristics
import com.scamshield.core.modelCanChangeVerdict
import kotlinx.coroutines.CompletableDeferred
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
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * JVM screenshots of the phone screens (Robolectric native graphics + Roborazzi), at a 411 x 891 dp phone.
 * The states come from the real CheckController driven by fake adapters (no network, no quota).
 *
 *   apps/android/gradlew.bat :app:testDebugUnitTest -Pscreenshots --tests "*ScreenshotTest*"
 *
 * writes docs/screenshots/android/<screen>-<state>.png. Skipped in normal test runs.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], qualifiers = "w411dp-h891dp-xhdpi", application = Application::class)
class ScreenshotTest {
    @get:Rule val compose = createComposeRule()

    private val dir = File(System.getProperty("scamshield.screenshotDir") ?: "build/screenshots")

    @Before fun onlyWhenAsked() = assumeTrue("run with -Pscreenshots", System.getProperty("scamshield.screenshots") == "true")

    private fun drive(
        nano: NanoStatus = NanoStatus.UNAVAILABLE,
        ask: Boolean? = false,
        spy: SpyAdapters = SpyAdapters(available = nano == NanoStatus.AVAILABLE),
        block: suspend TestScope.(CheckController) -> Unit = {},
    ): CheckUiState {
        var out: CheckUiState? = null
        runTest {
            val scope = CoroutineScope(StandardTestDispatcher(testScheduler) + SupervisorJob())
            val c = CheckController(spy, FakeEnv(nano), MemSettings(ask), scope, clock = { 1_000L })
            runCurrent()
            block(c)
            out = c.state.value
            scope.cancel()
        }
        return out!!
    }

    private fun shot(name: String, state: CheckUiState, scrollToText: String? = null) {
        dir.mkdirs()
        compose.setContent { ScamShieldTheme { CheckApp(state, object : CheckActions {}, fixedNow = state.startedAtMs + 4_000) } }
        compose.waitForIdle()
        if (scrollToText != null) compose.onNodeWithText(scrollToText, substring = true).performScrollTo()
        compose.onRoot().captureRoboImage(File(dir, "$name.png").path)
    }

    private fun CheckController.go(text: String) { setText(text); check() }

    private fun CheckUiState.latency(ms: Long) = copy(result = result?.copy(latencyMs = ms))

    @Test fun checkEmpty() = shot("check-empty", drive(ask = null))

    @Test fun checkChecking() {
        val spy = SpyAdapters(available = false).apply { hybrid = { CompletableDeferred<Nothing>().await() } }
        val s = drive(spy = spy) { c -> c.go(fx("s04").text); runCurrent() }
        assertEquals(Phase.CHECKING, s.phase)
        shot("check-checking", s)
    }

    /** BISP prize fixture, read by Gemini Nano on the phone (fake on-device adapter). */
    @Test fun checkScam() {
        val s = drive(nano = NanoStatus.AVAILABLE) { c -> c.go(fx("s01").text); advanceUntilIdle() }
        assertEquals(Verdict.SCAM, s.result!!.verdict)
        shot("check-scam", s.latency(2_140))
    }

    /** A "check first" message on a phone without Nano: masked on the phone, then the (fake) cloud. */
    @Test fun checkCheckFirst() {
        val s = FIXTURES.filter { it.label == "suspicious" }.asSequence().map { f ->
            drive { c -> c.go(f.text); advanceUntilIdle() }
        }.first { it.result?.verdict == Verdict.SUSPICIOUS && it.result!!.redFlags.isNotEmpty() && it.quickReason == null }
        shot("check-checkfirst", s.latency(3_420))
    }

    /** A safe verdict from the model (a message the quick check alone can't clear). */
    @Test fun checkSafe() {
        val f = FIXTURES.first { it.label == "safe" && analyzeHeuristics(it.text).let { h -> h.needsModel && modelCanChangeVerdict(h) } }
        val spy = SpyAdapters(available = true).apply {
            onDevice = {
                OnDeviceText(
                    """{"verdict":"safe","confidence":0.9,"category":"none","redFlags":[],"advice":"Looks like a normal message.","names":[],"language":"en"}""",
                    InferenceSourceTag.ON_DEVICE,
                )
            }
        }
        val s = drive(nano = NanoStatus.AVAILABLE, spy = spy) { c -> c.go(f.text); advanceUntilIdle() }
        assertEquals(Verdict.SAFE, s.result!!.verdict)
        shot("check-safe", s.latency(1_860))
    }

    @Test fun consentSheet() {
        val s = drive(ask = true) { c -> c.go(fx("s04").text); advanceUntilIdle() }
        check(s.consent != null)
        shot("consent-sheet", s)
    }

    /** Full page at phone width (the boxes come first, as on the web; the answer is below them). */
    @Test @Config(qualifiers = "w411dp-h1900dp-xhdpi") fun explainResult() {
        val s = drive { c -> c.go(fx("s04").text); advanceUntilIdle(); c.explain(); advanceUntilIdle() }
        val ready = s.opinion as OpinionUi.Ready
        shot("explain-result", s.copy(opinion = ready.copy(opinion = ready.opinion.copy(latencyMs = 2_380))))
    }

    @Test fun cloudLimit() {
        val spy = SpyAdapters(available = false).apply {
            hybrid = { throw RuntimeException("[429] Quota exceeded: GenerateRequestsPerDayPerProjectPerModel-FreeTier") }
        }
        val s = drive(spy = spy) { c -> c.go(fx("s01").text); advanceUntilIdle() }
        shot("cloud-limit", s)
    }

}
