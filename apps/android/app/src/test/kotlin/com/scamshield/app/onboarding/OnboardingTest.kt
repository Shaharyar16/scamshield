package com.scamshield.app.onboarding

import android.app.Application
import android.content.Intent
import android.net.Uri
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.scamshield.app.check.CheckUiState
import com.scamshield.app.check.Copy
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.notif.NotifSettingUi
import com.scamshield.app.platform.DataStoreSettings
import com.scamshield.app.sms.SmsProtection
import com.scamshield.app.sms.SmsSettingUi
import com.scamshield.app.ui.CheckActions
import com.scamshield.app.ui.CheckApp
import com.scamshield.app.ui.theme.ScamShieldTheme
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** "Done" in memory, shared between two controllers = two launches of the app. */
private class MemOnboardingStore(initial: Boolean = false) : OnboardingStore {
    val flow = MutableStateFlow(initial)
    override val onboardingDone = flow
    override suspend fun setOnboardingDone(value: Boolean) { flow.value = value }
}

@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(AndroidJUnit4::class)
@Config(sdk = [36], application = Application::class)
class OnboardingTest {
    @get:Rule val tmp = TemporaryFolder()
    @get:Rule val compose = createComposeRule()

    private fun TestScope.controller(store: OnboardingStore, telephony: Boolean = true) =
        OnboardingController(store, CoroutineScope(UnconfinedTestDispatcher(testScheduler)), hasTelephony = { telephony })

    // ---- first-launch routing ----

    @Test fun firstLaunchShowsStepOneAfterTheFlagIsRead() = runTest {
        val store = MemOnboardingStore(false)
        val o = controller(store)
        assertFalse("nothing decided before the flag is read (plain paper, no flash of Check)", o.ui.value.loaded)
        o.load(); advanceUntilIdle()
        assertTrue(o.ui.value.loaded)
        assertTrue(o.ui.value.visible)
        assertEquals(OnbStep.WHAT, o.ui.value.step)
        assertFalse(o.ui.value.fromMore)
    }

    @Test fun laterLaunchesGoStraightToCheck() = runTest {
        val o = controller(MemOnboardingStore(true))
        o.load(); advanceUntilIdle()
        assertTrue(o.ui.value.loaded)
        assertFalse(o.ui.value.visible)
    }

    @Test fun nextAndBackWalkTheStepsWithOnePermissionAtATime() = runTest {
        val o = controller(MemOnboardingStore())
        o.load(); advanceUntilIdle()
        val seen = mutableListOf(o.ui.value.step)
        repeat(5) { o.next(); seen += o.ui.value.step }
        assertEquals(listOf(OnbStep.WHAT, OnbStep.NANO, OnbStep.SMS, OnbStep.NOTIF, OnbStep.DONE, OnbStep.DONE), seen)
        assertEquals(listOf(1, 2, 3, 3, 4), OnbStep.entries.map { it.number })
        val back = mutableListOf<OnbStep>()
        while (o.back()) back += o.ui.value.step
        assertEquals(listOf(OnbStep.NOTIF, OnbStep.SMS, OnbStep.NANO, OnbStep.WHAT), back)
        assertTrue("Back on step 1 of a first launch is left to the system (the app closes; onboarding stays unfinished)", o.ui.value.visible)
    }

    @Test fun noTelephonySkipsTheTextMessagePart() = runTest {
        val o = controller(MemOnboardingStore(), telephony = false)
        o.load(); advanceUntilIdle()
        o.next(); o.next()
        assertEquals(OnbStep.NOTIF, o.ui.value.step)
        o.back()
        assertEquals(OnbStep.NANO, o.ui.value.step)
    }

    @Test fun reopenedFromMoreBackOnStepOneCloses() = runTest {
        val store = MemOnboardingStore(true)
        val o = controller(store)
        o.load(); advanceUntilIdle()
        o.openFromMore()
        assertTrue(o.ui.value.visible && o.ui.value.fromMore && o.ui.value.step == OnbStep.WHAT)
        assertTrue(o.back())
        assertFalse(o.ui.value.visible)
        assertTrue("still done", store.flow.value)
    }

    // ---- skip and persistence ----

    @Test fun skipForNowOnAnyStepIsSavedAndNotShownAgain() = runTest {
        for (steps in 0..4) {
            val store = MemOnboardingStore(false)
            val first = controller(store)
            first.load(); advanceUntilIdle()
            repeat(steps) { first.next() }
            first.finish(); advanceUntilIdle()
            assertFalse(first.ui.value.visible)
            assertTrue("skip on step ${first.ui.value.step} is saved", store.flow.value)
            val relaunch = controller(store)
            relaunch.load(); advanceUntilIdle()
            assertFalse("not shown on the next launch", relaunch.ui.value.visible)
        }
    }

    @Test fun onboardingDoneIsPersistedInDataStoreAcrossARestart() = runBlocking {
        fun open(scope: CoroutineScope) =
            DataStoreSettings(PreferenceDataStoreFactory.create(scope = scope, produceFile = { java.io.File(tmp.root, "settings.preferences_pb") }))
        val s1 = CoroutineScope(Dispatchers.IO + SupervisorJob())
        val first = open(s1)
        assertFalse("not done on a fresh install", first.onboardingDone.first())
        first.setOnboardingDone(true)
        s1.cancel()
        kotlinx.coroutines.delay(50)
        val s2 = CoroutineScope(Dispatchers.IO + SupervisorJob())
        val second = open(s2)
        assertTrue(second.onboardingDone.first())
        // The debug reset puts it back.
        second.setOnboardingDone(false)
        assertFalse(second.onboardingDone.first())
        s2.cancel()
    }

    @Test fun debugResetForgetsDoneAndStartsAtStepOne() = runTest {
        val store = MemOnboardingStore(true)
        val o = controller(store)
        o.load(); advanceUntilIdle()
        o.reset(); advanceUntilIdle()
        assertFalse(store.flow.value)
        assertTrue(o.ui.value.visible)
        assertEquals(OnbStep.WHAT, o.ui.value.step)
    }

    // ---- deep links bypass onboarding without finishing it ----

    @Test fun deepLinkOnFirstLaunchGoesStraightToTheCheckAndOnboardingWaitsForLater() = runTest {
        val store = MemOnboardingStore(false)
        val o = controller(store)
        o.bypass() // MainActivity.onCreate: the SMS warning tap / share, before the flag is read
        assertTrue("decided at once: the check shows, no paper screen", o.ui.value.loaded)
        o.load(); advanceUntilIdle()
        assertFalse(o.ui.value.visible)
        assertFalse("not marked done", store.flow.value)
        val nextLaunch = controller(store)
        nextLaunch.load(); advanceUntilIdle()
        assertTrue("shown on the next normal launch", nextLaunch.ui.value.visible)
    }

    @Test fun deepLinkWhileOnboardingIsOpenHidesItButKeepsItUnfinished() = runTest {
        val store = MemOnboardingStore(false)
        val o = controller(store)
        o.load(); advanceUntilIdle()
        o.next()
        o.bypass() // onNewIntent: a warning tapped while onboarding was on screen
        assertFalse(o.ui.value.visible)
        assertFalse(store.flow.value)
    }

    @Test fun warningTapsAndSharesAreCheckIntentsALauncherTapIsNot() {
        assertTrue(isCheckIntent(Intent(SmsProtection.ACTION_CHECK_SMS).putExtra(SmsProtection.EXTRA_SMS_ID, "00000000-0000-4000-8000-000000000000")))
        assertTrue(isCheckIntent(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "Your parcel is held. Pay Rs 150.")))
        assertTrue(isCheckIntent(Intent(Intent.ACTION_SEND).setType("image/png").putExtra(Intent.EXTRA_STREAM, Uri.parse("content://media/external/images/media/1"))))
        assertFalse(isCheckIntent(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)))
        assertFalse(isCheckIntent(Intent().putExtra("reset_onboarding", true)))
        assertFalse(isCheckIntent(null))
    }

    // ---- permission states reflected after returning ----

    @Test fun permissionStatesComeFromTheRealSettingState() {
        assertEquals(SmsPermState.ASK, smsPermState(SmsSettingUi()))
        assertEquals(SmsPermState.ON, smsPermState(SmsSettingUi(on = true)))
        assertEquals(SmsPermState.DENIED, smsPermState(SmsSettingUi(denied = true)))
        assertEquals(NotifPermState.ASK, notifPermState(NotifSettingUi()))
        assertEquals(NotifPermState.ON, notifPermState(NotifSettingUi(on = true)))
        assertEquals(NotifPermState.ACCESS_MISSING, notifPermState(NotifSettingUi(accessMissing = true)))
        assertEquals(NotifPermState.CANNOT_WARN, notifPermState(NotifSettingUi(on = true, cannotWarn = true)))
    }

    /** The screens with a real controller and fake permission states: what the user sees after coming back. */
    @Test fun screensReflectNanoAndPermissionStatesAndSkipGoesToCheck() = runTest {
        val store = MemOnboardingStore(false)
        val o = controller(store)
        o.load(); advanceUntilIdle()
        val sms = MutableStateFlow(SmsSettingUi())
        val notif = MutableStateFlow(NotifSettingUi())
        var smsAsked = 0
        var notifAsked = 0
        var skipped = 0
        val actions = object : CheckActions {
            override fun onOnbNext() = o.next()
            override fun onOnbBack() { o.back() }
            override fun onOnbSkip() { skipped++; o.finish() }
            override fun onOnbSmsAllow() { smsAsked++ }
            override fun onOnbNotifAllow() { notifAsked++ }
        }
        compose.setContent {
            val ui by o.ui.collectAsState()
            val s by sms.collectAsState()
            val n by notif.collectAsState()
            ScamShieldTheme {
                CheckApp(CheckUiState(nano = NanoStatus.UNAVAILABLE, askBeforeCloud = true), actions, sms = s, notif = n, onboarding = ui)
            }
        }
        compose.onNodeWithText(OnbCopy.WHAT_TITLE).assertExists()
        compose.onNodeWithText("Step 1 of 4").assertExists()
        compose.onNodeWithText(OnbCopy.NEXT).performClick()

        // Step 2 on a phone without Gemini Nano: the honest line and the "Ask before" switch, on.
        compose.onNodeWithText(OnbCopy.NANO_NO).assertExists()
        compose.onNodeWithText(Copy.ASK_SETTING, substring = true).performScrollTo().assertIsOn()
        compose.onNodeWithText(OnbCopy.NEXT).performClick()

        // Step 3, part 1: asking, then the real result after the system dialog.
        compose.onNodeWithText(OnbCopy.SMS_ALLOW).performClick()
        assertEquals(1, smsAsked)
        compose.onNodeWithText(OnbCopy.NOT_NOW).assertExists()
        sms.value = SmsSettingUi(denied = true)
        compose.onNodeWithText(OnbCopy.SMS_DENIED).assertExists()
        compose.onNodeWithText(OnbCopy.SMS_OPEN_SETTINGS).assertExists()
        sms.value = SmsSettingUi(on = true)
        compose.onNodeWithText(OnbCopy.SMS_ON).assertExists()
        compose.onNodeWithText(OnbCopy.NEXT).performClick()

        // Step 3, part 2: notification access.
        compose.onNodeWithText(OnbCopy.NOTIF_TITLE).assertExists()
        compose.onNodeWithText(OnbCopy.NOTIF_ALLOW).performScrollTo().performClick()
        assertEquals(1, notifAsked)
        notif.value = NotifSettingUi(accessMissing = true)
        compose.onNodeWithText(OnbCopy.NOTIF_MISSING).performScrollTo().assertExists()
        notif.value = NotifSettingUi(on = true)
        compose.onNodeWithText(OnbCopy.NOTIF_ON).performScrollTo().assertExists()
        compose.onNodeWithText(OnbCopy.NEXT).performClick()

        // Done: the summary shows the real states.
        compose.onNodeWithText(OnbCopy.DONE_TITLE).assertExists()
        compose.onNodeWithText(OnbCopy.DONE_CHECK).assertExists()
        compose.onNodeWithText(OnbCopy.BACK).performClick()
        compose.onNodeWithText(OnbCopy.SKIP).performClick()
        advanceUntilIdle()
        assertEquals(1, skipped)
        assertTrue(store.flow.value)
        compose.onNodeWithText(OnbCopy.WHAT_TITLE).assertDoesNotExist()
        compose.onNodeWithText(Copy.CHECK).assertExists() // the Check screen is back
    }
}
