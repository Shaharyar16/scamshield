package com.scamshield.app.platform

import android.app.Application
import androidx.compose.material3.Text
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.unit.Density
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.scamshield.app.ui.theme.LARGE_TEXT_FACTOR
import com.scamshield.app.ui.theme.ScamShieldTheme
import com.scamshield.app.ui.theme.SsType
import com.scamshield.app.ui.theme.appFontScale
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

@RunWith(AndroidJUnit4::class)
@Config(sdk = [36], application = Application::class)
class SettingsAndLargeTextTest {
    @get:Rule val tmp = TemporaryFolder()
    @get:Rule val compose = createComposeRule()

    private fun open(scope: CoroutineScope) =
        DataStoreSettings(PreferenceDataStoreFactory.create(scope = scope, produceFile = { java.io.File(tmp.root, "settings.preferences_pb") }))

    @Test fun defaultsThenPersistedAcrossARestart() = runBlocking {
        val scope1 = CoroutineScope(Dispatchers.IO + SupervisorJob())
        val first = open(scope1)
        assertNull("never set: the check screen picks the default", first.askBeforeCloud.first())
        assertFalse("larger text is off by default", first.largeText.first())
        assertFalse("sharing masked reports is off by default (opt-in)", first.shareReports.first())
        first.setAskBeforeCloud(false)
        first.setLargeText(true)
        first.setShareReports(true)
        scope1.cancel() // "app restart": a second DataStore on the same file
        kotlinx.coroutines.delay(50)

        val scope2 = CoroutineScope(Dispatchers.IO + SupervisorJob())
        val second = open(scope2)
        assertEquals(false, second.askBeforeCloud.first())
        assertTrue(second.largeText.first())
        assertTrue(second.shareReports.first())
        scope2.cancel()
    }

    @Test fun largeTextScalesOnTopOfTheSystemFontScale() {
        assertEquals(1f, appFontScale(1f, false), 0f)
        assertEquals(1.2f, appFontScale(1f, true), 0.0001f)
        assertEquals(1.3f * LARGE_TEXT_FACTOR, appFontScale(1.3f, true), 0.0001f)
    }

    @Test fun largeTextMakesTheAppTypeBigger() {
        var normalPx = 0f
        var largePx = 0f
        var seenScale = 0f
        compose.setContent {
            // The phone's own font size is 1.3x here; "Larger text" adds 1.2x on top.
            val d = LocalDensity.current
            CompositionLocalProvider(LocalDensity provides Density(d.density, 1.3f)) {
                ScamShieldTheme(largeText = false) { with(LocalDensity.current) { normalPx = SsType.body.fontSize.toPx() } }
                ScamShieldTheme(largeText = true) {
                    seenScale = LocalDensity.current.fontScale
                    with(LocalDensity.current) { largePx = SsType.body.fontSize.toPx() }
                    Text("Larger text sample")
                }
            }
        }
        compose.onNodeWithText("Larger text sample").assertExists()
        assertEquals(1.3f * 1.2f, seenScale, 0.001f)
        // Android scales big sizes non-linearly at high font scales (FontScaleConverter), so "clearly bigger" rather than exactly 1.2x.
        assertTrue("body text grows: $normalPx -> $largePx", largePx > normalPx * 1.1f && largePx <= normalPx * 1.2f + 0.5f)
    }
}
