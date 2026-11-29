package com.scamshield.app.i18n

import android.Manifest
import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import android.provider.Telephony
import androidx.compose.material3.Text
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.LayoutDirection
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.scamshield.app.check.CheckUiState
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.sms.PendingSmsStore
import com.scamshield.app.sms.SMS_CHANNEL_NAME
import com.scamshield.app.sms.SMS_PUBLIC_TITLE
import com.scamshield.app.sms.SmsProtection
import com.scamshield.app.sms.SmsReceiver
import com.scamshield.app.sms.SmsSettings
import com.scamshield.app.sms.triageSms
import com.scamshield.app.ui.CheckActions
import com.scamshield.app.ui.CheckApp
import com.scamshield.app.ui.PrefsUi
import com.scamshield.app.ui.Tab
import com.scamshield.app.ui.NavState
import com.scamshield.app.ui.theme.ScamShieldTheme
import com.scamshield.app.ui.theme.SsType
import com.scamshield.core.UiLang
import com.scamshield.core.Verdict
import com.scamshield.core.labelsFor
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * Urdu mode (Phase 9.1) on Robolectric: the layout turns right to left, the switch is live, notifications posted
 * afterwards are in Urdu (title, text, lock-screen version, channel name), and English stays the default.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [36], application = Application::class)
class UrduUiTest {
    @get:Rule val compose = createComposeRule()
    private val app: Application = ApplicationProvider.getApplicationContext()
    private val nm: NotificationManager get() = app.getSystemService(NotificationManager::class.java)

    @Before fun setUp() {
        AppLang.set(UiLang.EN)
        com.scamshield.app.notif.RecentMessages.clear()
        PendingSmsStore.get(app).clear()
        nm.cancelAll()
    }

    @After fun english() = AppLang.set(UiLang.EN)

    @Test fun layoutDirectionFollowsTheLanguageLive() {
        val seen = mutableListOf<LayoutDirection>()
        compose.setContent {
            ScamShieldTheme {
                val dir = LocalLayoutDirection.current
                seen += dir
                Text(tr("tab.check") + " " + dir.name)
            }
        }
        compose.onNodeWithText("Check Ltr").assertExists()
        AppLang.set(UiLang.UR)
        compose.waitForIdle()
        compose.onNodeWithText(Strings.UR.getValue("tab.check") + " Rtl").assertExists()
        assertEquals(LayoutDirection.Rtl, seen.last())
        AppLang.set(UiLang.EN)
        compose.waitForIdle()
        compose.onNodeWithText("Check Ltr").assertExists()
    }

    @Test fun theSwitchOnPrivacyChangesTheWholeAppWithoutARestart() {
        val actions = object : CheckActions {
            override fun onLanguage(lang: UiLang) = AppLang.set(lang)
        }
        compose.setContent {
            ScamShieldTheme {
                CheckApp(CheckUiState(nano = NanoStatus.UNAVAILABLE), actions, nav = NavState(tab = Tab.PRIVACY), prefs = PrefsUi(lang = AppLang.current))
            }
        }
        compose.onNodeWithText("Language").assertExists()
        compose.onNodeWithContentDescription("English").assertIsSelected()
        compose.onNodeWithContentDescription("Urdu, اردو").performClick()
        compose.waitForIdle()
        assertEquals(UiLang.UR, AppLang.current)
        // The page title, the bottom bar and the switch itself are now Urdu.
        compose.onNodeWithText(Strings.UR.getValue("privacy.title")).assertExists()
        compose.onNodeWithText(Strings.UR.getValue("tab.history")).assertExists()
        compose.onNodeWithText(Strings.UR.getValue("lang.label")).assertExists()
        compose.onNodeWithContentDescription(Strings.UR.getValue("lang.urA11y")).assertIsSelected()
        // Urdu text uses the bundled Nastaliq face with the taller line height.
        assertEquals(com.scamshield.app.ui.theme.NastaliqUrdu, SsType.body.fontFamily)
        assertEquals(SsType.body.fontSize.value * 2.0f, SsType.body.lineHeight.value, 0.01f)
    }

    @Test fun aWarningPostedInUrduIsUrduEverywhereIncludingTheLockScreenAndTheChannel() {
        shadowOf(app).grantPermissions(Manifest.permission.RECEIVE_SMS, Manifest.permission.POST_NOTIFICATIONS)
        SmsSettings.setEnabled(app, true)
        // Created in English first (an existing install), then renamed when a warning is posted in Urdu.
        SmsProtection.ensureChannel(app)
        assertEquals("Scam warnings", nm.getNotificationChannel(SmsProtection.CHANNEL_ID).name.toString())

        AppLang.set(UiLang.UR)
        val text = "Congratulations! Your number has won Rs 50,000 in the BISP lucky draw. Send your CNIC and the code to 0311 0000482 now."
        val intent = android.content.Intent(Telephony.Sms.Intents.SMS_RECEIVED_ACTION)
            .putExtra("pdus", arrayOf<Any>(com.scamshield.app.sms.Pdu.deliver("+923110000482", text))).putExtra("format", "3gpp")
        SmsReceiver().onReceive(app, intent)

        val w = shadowOf(nm).allNotifications.single()
        val warning = triageSms(text)!!
        assertEquals(Verdict.SCAM, warning.verdict)
        assertEquals(Strings.UR.getValue("warn.fake_prize.scam"), w.extras.getCharSequence(Notification.EXTRA_TITLE).toString())
        assertEquals(Strings.UR.getValue("warn.fake_prize.text") + " " + Strings.UR.getValue("warn.tap"), w.extras.getCharSequence(Notification.EXTRA_TEXT).toString())
        assertTrue(w.extras.getCharSequence(Notification.EXTRA_SUB_TEXT).toString().contains("82"))
        assertEquals(Strings.UR.getValue("warn.publicTitle"), w.publicVersion.extras.getCharSequence(Notification.EXTRA_TITLE).toString())
        assertEquals(SMS_PUBLIC_TITLE, Strings.UR.getValue("warn.publicTitle"))
        assertEquals(SMS_CHANNEL_NAME, nm.getNotificationChannel(SmsProtection.CHANNEL_ID).name.toString())
        assertEquals(Strings.UR.getValue("warn.channelName"), nm.getNotificationChannel(SmsProtection.CHANNEL_ID).name.toString())
        // Nothing of the message (or its number) is in it, in Urdu as in English.
        val all = listOf(Notification.EXTRA_TITLE, Notification.EXTRA_TEXT, Notification.EXTRA_SUB_TEXT).joinToString(" ") { w.extras.getCharSequence(it)?.toString().orEmpty() }
        assertFalse(all.contains("0000482") || all.contains("BISP") || all.contains("Congratulations"))
    }

    @Test fun englishIsTheDefaultForScreensAndNotifications() {
        assertEquals(UiLang.EN, AppLang.current)
        assertEquals(LayoutDirection.Ltr, if (AppLang.rtl) LayoutDirection.Rtl else LayoutDirection.Ltr)
        assertEquals("ScamShield found a message to check", SMS_PUBLIC_TITLE)
        assertEquals("Scam warnings", SMS_CHANNEL_NAME)
        val w = triageSms("Congratulations! Your number has won Rs 50,000 in the BISP lucky draw. Send your CNIC now.")!!
        assertEquals("This looks like a fake prize message", w.title)
        assertEquals("Don’t share any code or pay a fee. Tap to see why.", w.text)
        assertEquals("Scam", L.verdictStamp(Verdict.SCAM))
        assertEquals(labelsFor(UiLang.EN).categoryLabel(w.category), L.categoryLabel(w.category))
        assertEquals(com.scamshield.app.ui.theme.Bitter, SsType.h1.fontFamily)
    }
}
