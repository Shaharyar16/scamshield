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
import com.scamshield.app.check.FakeEnv
import com.scamshield.app.check.MemSettings
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.check.SpyAdapters
import com.scamshield.app.check.fx
import com.scamshield.app.community.WaveUi
import com.scamshield.app.i18n.AppLang
import com.scamshield.app.ui.theme.ScamShieldTheme
import com.scamshield.core.ASK_FAMILY_STRINGS
import com.scamshield.core.ScamCategory
import com.scamshield.core.ScamWave
import com.scamshield.core.ScamWaveReason
import com.scamshield.core.UiLang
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
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * JVM screenshots of the scam-wave banner (9.4) and the "Ask family before you pay" button (9.3), en + ur:
 *   apps/android/gradlew.bat :app:testFullDebugUnitTest -Pscreenshots --tests "*WaveAndFamilyShotsTest*"
 * writes docs/screenshots/android-{wave,askfamily}-{en,ur}.png. Skipped in normal test runs.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], qualifiers = "w411dp-h891dp-xhdpi", application = Application::class)
class WaveAndFamilyShotsTest {
    @get:Rule val compose = createComposeRule()

    private val dir = File(System.getProperty("scamshield.screenshotDir") ?: "build/screenshots").parentFile!!

    @Before fun onlyWhenAsked() = assumeTrue("run with -Pscreenshots", System.getProperty("scamshield.screenshots") == "true")

    @After fun english() = AppLang.set(UiLang.EN)

    private fun drive(block: suspend TestScope.(CheckController) -> Unit): CheckUiState {
        var out: CheckUiState? = null
        runTest {
            val scope = CoroutineScope(StandardTestDispatcher(testScheduler) + SupervisorJob())
            val c = CheckController(SpyAdapters(available = true), FakeEnv(NanoStatus.AVAILABLE), MemSettings(false), scope, clock = { 1_000L })
            runCurrent()
            block(c)
            out = c.state.value
            scope.cancel()
        }
        return out!!
    }

    private fun shot(name: String, s: CheckUiState, wave: WaveUi? = null, scrollTo: String? = null) {
        dir.mkdirs()
        compose.setContent { ScamShieldTheme { CheckApp(s, object : CheckActions {}, fixedNow = s.startedAtMs + 4_000, wave = wave) } }
        compose.waitForIdle()
        if (scrollTo != null) compose.onNodeWithText(scrollTo).performScrollTo()
        compose.onRoot().captureRoboImage(File(dir, "android-$name.png").path)
    }

    private val wave = WaveUi(ScamWave(ScamCategory.COURIER_FEE, 4, 1, ScamWaveReason.COMPUTED), "courier_fee:0")

    private fun scam() = drive { c -> c.setText(fx("s01").text); c.check(); advanceUntilIdle() }.let { it.copy(result = it.result?.copy(latencyMs = 2_140)) }

    @Test fun waveEn() = shot("wave-en", drive { }, wave)

    @Test fun waveUr() { AppLang.set(UiLang.UR); shot("wave-ur", drive { }, wave) }

    @Test fun askFamilyEn() = shot("askfamily-en", scam(), scrollTo = ASK_FAMILY_STRINGS.getValue(UiLang.EN).BUTTON)

    @Test fun askFamilyUr() { AppLang.set(UiLang.UR); shot("askfamily-ur", scam(), scrollTo = ASK_FAMILY_STRINGS.getValue(UiLang.UR).BUTTON) }
}
