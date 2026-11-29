package com.scamshield.app.ui

import android.app.Application
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.scamshield.app.check.CheckUiState
import com.scamshield.app.check.Copy
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.i18n.AppLang
import com.scamshield.app.i18n.Strings
import com.scamshield.app.i18n.tr
import com.scamshield.app.notif.NotifSettingUi
import com.scamshield.app.onboarding.OnbCopy
import com.scamshield.app.onboarding.OnbStep
import com.scamshield.app.onboarding.OnboardingController
import com.scamshield.app.onboarding.OnboardingStore
import com.scamshield.app.sms.SmsSettingUi
import com.scamshield.app.ui.theme.ScamShieldTheme
import com.scamshield.core.UiLang
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * The lite version (no SMS or notification access, platform/Edition.kt), with the states the lite app produces:
 * SmsSettingUi(available = false), NotifSettingUi(available = false), OnboardingController(incomingChecks = false).
 * Runs in both flavors (pure UI state); LiteManifestTest (src/testLite) checks the lite build itself.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(AndroidJUnit4::class)
@Config(sdk = [36], application = Application::class)
class LiteEditionUiTest {
    @get:Rule val compose = createComposeRule()

    private class Mem : OnboardingStore {
        val flow = MutableStateFlow(false)
        override val onboardingDone = flow
        override suspend fun setOnboardingDone(value: Boolean) { flow.value = value }
    }

    private val liteSms = SmsSettingUi(available = false)
    private val liteNotif = NotifSettingUi(available = false)

    @After fun english() = AppLang.set(UiLang.EN)

    @Test fun liteCopyIsOneCalmLineInEnglishAndUrdu() {
        assertEquals("Warnings for incoming texts are in the full version (install it from a computer).", Strings.EN["privacy.liteIncoming"])
        assertEquals("آنے والے پیغامات کی وارننگز مکمل ورژن میں ہیں (اسے کمپیوٹر سے انسٹال کریں)۔", Strings.UR["privacy.liteIncoming"])
        assertEquals("Copy or share a message into ScamShield to check it.", Strings.EN["onb.doneBodyLite"])
    }

    @Test fun litePrivacyShowsTheOneLineInsteadOfBothSwitches() {
        compose.setContent {
            ScamShieldTheme {
                CheckApp(CheckUiState(nano = NanoStatus.UNAVAILABLE), object : CheckActions {}, nav = NavState(tab = Tab.PRIVACY),
                    sms = liteSms, notif = liteNotif)
            }
        }
        compose.onNodeWithText(tr("privacy.liteIncoming")).performScrollTo().assertExists()
        compose.onNodeWithText(Copy.SMS_SETTING).assertDoesNotExist()
        compose.onNodeWithText(Copy.NOTIF_SETTING).assertDoesNotExist()
        // The other choices are still there.
        compose.onNodeWithText(tr("privacy.large")).performScrollTo().assertExists()
    }

    @Test fun litePrivacyInUrdu() {
        AppLang.set(UiLang.UR)
        compose.setContent {
            ScamShieldTheme {
                CheckApp(CheckUiState(nano = NanoStatus.UNAVAILABLE), object : CheckActions {}, nav = NavState(tab = Tab.PRIVACY),
                    sms = liteSms, notif = liteNotif, prefs = PrefsUi(lang = UiLang.UR))
            }
        }
        compose.onNodeWithText(Strings.UR.getValue("privacy.liteIncoming")).performScrollTo().assertExists()
        compose.onNodeWithText(Strings.UR.getValue("check.notifSetting")).assertDoesNotExist()
    }

    @Test fun fullPrivacyStillHasBothSwitches() {
        compose.setContent {
            ScamShieldTheme {
                CheckApp(CheckUiState(nano = NanoStatus.UNAVAILABLE), object : CheckActions {}, nav = NavState(tab = Tab.PRIVACY))
            }
        }
        compose.onNodeWithText(Copy.SMS_SETTING).performScrollTo().assertExists()
        compose.onNodeWithText(Copy.NOTIF_SETTING).performScrollTo().assertExists()
        compose.onNodeWithText(tr("privacy.liteIncoming")).assertDoesNotExist()
    }

    @Test fun liteOnboardingSkipsTheTextAndNotificationStep() = runTest {
        val o = OnboardingController(Mem(), CoroutineScope(UnconfinedTestDispatcher(testScheduler)), incomingChecks = false)
        o.load(); advanceUntilIdle()
        val seen = mutableListOf(o.ui.value.step)
        repeat(3) { o.next(); seen += o.ui.value.step }
        assertEquals(listOf(OnbStep.WHAT, OnbStep.NANO, OnbStep.DONE, OnbStep.DONE), seen)
        assertEquals(3, o.ui.value.stepCount)
        assertEquals(3, o.ui.value.stepNumber)
        o.back()
        assertEquals("Back from Done goes to step 2", OnbStep.NANO, o.ui.value.step)
        o.openFromMore()
        assertEquals(3, o.ui.value.stepCount)
    }

    @Test fun liteOnboardingScreensSayThreeStepsAndNoWarningRows() = runTest {
        val o = OnboardingController(Mem(), CoroutineScope(UnconfinedTestDispatcher(testScheduler)), incomingChecks = false)
        o.load(); advanceUntilIdle()
        val actions = object : CheckActions {
            override fun onOnbNext() = o.next()
            override fun onOnbBack() { o.back() }
        }
        compose.setContent {
            val ui by o.ui.collectAsState()
            ScamShieldTheme {
                CheckApp(CheckUiState(nano = NanoStatus.UNAVAILABLE), actions, sms = liteSms, notif = liteNotif, onboarding = ui)
            }
        }
        compose.onNodeWithText("Step 1 of 3").assertExists()
        compose.onNodeWithText(OnbCopy.NEXT).performClick()
        compose.onNodeWithText("Step 2 of 3").assertExists()
        compose.onNodeWithText(OnbCopy.NEXT).performClick()
        compose.onNodeWithText("Step 3 of 3").assertExists()
        compose.onNodeWithText(OnbCopy.DONE_TITLE).assertExists()
        compose.onNodeWithText(OnbCopy.DONE_BODY_LITE).assertExists()
        compose.onNodeWithText(OnbCopy.SMS_TITLE).assertDoesNotExist()
        compose.onNodeWithText(OnbCopy.NOTIF_TITLE).assertDoesNotExist()
        compose.onNodeWithText(tr("onb.sumNotif")).assertDoesNotExist()
        compose.onNodeWithText(tr("onb.sumSms")).assertDoesNotExist()
    }
}
