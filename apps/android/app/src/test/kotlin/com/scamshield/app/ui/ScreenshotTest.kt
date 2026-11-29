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
import com.scamshield.app.check.Copy
import com.scamshield.app.shot.DESIGN_JSON
import com.scamshield.app.shot.ImageLoading
import com.scamshield.app.shot.RECEIPT_OCR
import com.scamshield.app.shot.ScreenshotUiState
import com.scamshield.app.shot.ShotPhase
import com.scamshield.app.sms.SmsSettingUi
import com.scamshield.core.normalizeScreenshot
import com.scamshield.core.parseJson
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import kotlinx.serialization.json.jsonObject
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

    private fun shot(
        name: String, state: CheckUiState, scrollToText: String? = null,
        sms: SmsSettingUi = SmsSettingUi(), screenshot: ScreenshotUiState = ScreenshotUiState(), thumbnail: ImageBitmap? = null,
    ) {
        dir.mkdirs()
        compose.setContent {
            ScamShieldTheme { CheckApp(state, object : CheckActions {}, fixedNow = state.startedAtMs + 4_000, sms = sms, shot = screenshot, thumbnail = thumbnail) }
        }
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
        val s = drive(ask = true) { c -> c.go(fx("s04").text); advanceUntilIdle(); c.askCloud() }
        check(s.consent != null)
        shot("consent-sheet", s)
    }

    /** Full page at phone width (the boxes come first, as on the web; the answer is below them). */
    @Test @Config(qualifiers = "w411dp-h1900dp-xhdpi") fun explainResult() {
        val s = drive { c -> c.go(fx("s04").text); advanceUntilIdle(); c.explain(); advanceUntilIdle() }
        val ready = s.opinion as OpinionUi.Ready
        shot("explain-result", s.copy(opinion = ready.copy(opinion = ready.opinion.copy(latencyMs = 2_380))))
    }

    /** The invented receipt from the web app (720 x 1480, made-up names and numbers), decoded like a shared picture. */
    private fun receipt(): ImageBitmap {
        val f = File(System.getProperty("scamshield.fixtures")!!).parentFile.resolve("../../../../apps/web/public/examples/fake-payment-example.png").canonicalFile
        return ImageLoading.decode({ f.inputStream() })!!.asImageBitmap()
    }

    /** "Check incoming text messages" just turned on: the one-line explanation before the system dialog. */
    @Test fun smsNotificationSettings() {
        val s = drive(ask = null)
        shot("sms-notification-settings", s, scrollToText = Copy.SMS_NOT_NOW, sms = SmsSettingUi(explaining = true))
    }

    /** No Gemini Nano: the words were read on the phone, checked (fake cloud, masked), payment floor applied. */
    @Test @Config(qualifiers = "w411dp-h1500dp-xhdpi") fun screenshotOcrResult() {
        val s = drive { c ->
            c.useScreenshotText(RECEIPT_OCR)
            c.check()
            advanceUntilIdle()
        }
        assertEquals(Verdict.SUSPICIOUS, s.result!!.verdict)
        check(s.payment != null)
        shot("screenshot-ocr-result", s.latency(2_640), thumbnail = receipt())
    }

    /** Gemini Nano looked at the picture on the phone (fake on-device image adapter with the design's findings). */
    @Test @Config(qualifiers = "w411dp-h1500dp-xhdpi") fun screenshotNanoResult() {
        val result = normalizeScreenshot(parseJson(DESIGN_JSON).jsonObject).copy(latencyMs = 6_400)
        val s = drive(nano = NanoStatus.AVAILABLE)
        shot("screenshot-nano-result", s, screenshot = ScreenshotUiState(ShotPhase.RESULT, result = result), thumbnail = receipt())
    }

    // ---- Urdu mode (Phase 9.1): right to left, Noto Nastaliq Urdu, core's Urdu verdict texts ----

    private fun <T> inUrdu(block: () -> T): T {
        com.scamshield.app.i18n.AppLang.set(com.scamshield.core.UiLang.UR)
        try { return block() } finally { com.scamshield.app.i18n.AppLang.set(com.scamshield.core.UiLang.EN) }
    }

    private fun shotApp(name: String, content: @androidx.compose.runtime.Composable () -> Unit) {
        dir.mkdirs()
        compose.setContent { ScamShieldTheme { content() } }
        compose.waitForIdle()
        compose.onRoot().captureRoboImage(File(dir, "$name.png").path)
    }

    @Test fun urduCheckScam() = inUrdu {
        val s = drive(nano = NanoStatus.AVAILABLE) { c -> c.go(fx("s01").text); advanceUntilIdle() }
        assertEquals(Verdict.SCAM, s.result!!.verdict)
        shot("urdu-check-scam", s.latency(2_140))
    }

    @Test fun urduConsent() = inUrdu {
        val s = drive(ask = true) { c -> c.go(fx("s04").text); advanceUntilIdle(); c.askCloud() }
        check(s.consent != null)
        shot("urdu-consent", s)
    }

    @Test fun urduPrivacy() = inUrdu {
        val s = drive(ask = true)
        val prefs = PrefsUi(lang = com.scamshield.core.UiLang.UR)
        shotApp("urdu-privacy") {
            CheckApp(s, object : CheckActions {}, fixedNow = 5_000, nav = NavState(tab = Tab.PRIVACY), prefs = prefs, history = HistoryUi())
        }
    }

    @Test fun urduOnboarding1() = inUrdu {
        val s = drive(ask = true)
        shotApp("urdu-onboarding-1") {
            CheckApp(
                s, object : CheckActions {}, fixedNow = 5_000, prefs = PrefsUi(lang = com.scamshield.core.UiLang.UR),
                onboarding = com.scamshield.app.onboarding.OnboardingUi(loaded = true, visible = true),
            )
        }
    }

    @Test fun cloudLimit() {
        val spy = SpyAdapters(available = false).apply {
            hybrid = { throw RuntimeException("[429] Quota exceeded: GenerateRequestsPerDayPerProjectPerModel-FreeTier") }
        }
        val s = drive(spy = spy) { c -> c.go(fx("s01").text); advanceUntilIdle() }
        shot("cloud-limit", s)
    }

}
