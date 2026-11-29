package com.scamshield.app.notif

import android.Manifest
import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.scamshield.app.check.FIXTURES
import com.scamshield.app.check.LONG_DIGITS
import com.scamshield.app.check.fx
import com.scamshield.app.check.leaks
import com.scamshield.app.sms.PendingSmsStore
import com.scamshield.app.sms.SMS_PUBLIC_TITLE
import com.scamshield.app.sms.SmsProtection
import com.scamshield.app.sms.SmsSettings
import com.scamshield.app.sms.SmsWarning
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * 7e: the message-notification check. Allowlist, extraction from real Notification objects (MessagingStyle,
 * BigText, Inbox, plain), duplicates (reposts and the same text by SMS), the stage-0 warn decision on every fixture,
 * and "switched off = nothing at all". Robolectric for the real Notification / NotificationManager parts.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [36], application = Application::class)
class NotificationListenerTest {
    private val app: Application = ApplicationProvider.getApplicationContext()
    private val nm: NotificationManager get() = app.getSystemService(NotificationManager::class.java)
    private val wa = "com.whatsapp"

    private var now = 1_000_000L
    private val warned = mutableListOf<Triple<String, SmsWarning, String>>()
    private val records = mutableListOf<Boolean>()
    private var active = true

    private fun checker(allowShell: Boolean = false, warnResult: Boolean = true) = NotificationChecker(
        isActive = { active },
        ownPackage = app.packageName,
        allowShell = allowShell,
        warn = { t, w, s -> warned += Triple(t, w, s); warnResult },
        record = { records += it },
        clock = { now },
    )

    @Before fun setUp() {
        RecentMessages.clear()
        PendingSmsStore.get(app).clear()
        nm.cancelAll()
        warned.clear(); records.clear(); active = true
    }

    private fun messaging(vararg msgs: Pair<String?, String>, group: Boolean = false): Notification {
        val me = Person.Builder().setName("Me").build()
        val style = NotificationCompat.MessagingStyle(me).setConversationTitle("Chat").setGroupConversation(group)
        for ((who, text) in msgs) style.addMessage(text, now, who?.let { Person.Builder().setName(it).build() })
        return NotificationCompat.Builder(app, "x").setSmallIcon(android.R.drawable.ic_dialog_info).setStyle(style).build()
    }

    private fun bigText(title: String, text: String): Notification =
        NotificationCompat.Builder(app, "x").setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title).setContentText(text.take(20)).setStyle(NotificationCompat.BigTextStyle().bigText(text)).build()

    // ---- allowlist ----

    @Test fun onlyListedMessagingAppsAreRead() {
        for ((pkg, label) in MessagingApps.ALLOWED) assertEquals(label, MessagingApps.label(pkg, allowShell = false))
        assertEquals("WhatsApp", MessagingApps.label("com.whatsapp", false))
        assertNull(MessagingApps.label("com.android.chrome", false))
        assertNull(MessagingApps.label("com.google.android.gm", false))
        assertNull("shell only in debug builds", MessagingApps.label(MessagingApps.SHELL, allowShell = false))
        assertNotNull(MessagingApps.label(MessagingApps.SHELL, allowShell = true))

        val scam = fx("s01").text
        assertEquals(NotifOutcome.NOT_ALLOWED, checker().onPosted(PostedMessage("com.android.chrome", text = scam)))
        assertEquals(NotifOutcome.NOT_ALLOWED, checker(allowShell = false).onPosted(PostedMessage(MessagingApps.SHELL, text = scam)))
        assertEquals(NotifOutcome.WARNED, checker(allowShell = true).onPosted(PostedMessage(MessagingApps.SHELL, text = scam)))
        assertEquals("nothing from other apps is counted", listOf(true), records)
    }

    @Test fun summariesOngoingAndOwnNotificationsAreIgnored() {
        val scam = fx("s01").text
        val c = checker()
        assertEquals(NotifOutcome.IGNORED, c.onPosted(PostedMessage(wa, isGroupSummary = true, text = scam)))
        assertEquals(NotifOutcome.IGNORED, c.onPosted(PostedMessage(wa, isOngoing = true, text = scam)))
        assertEquals(NotifOutcome.IGNORED, c.onPosted(PostedMessage(app.packageName, text = scam)))
        assertEquals(NotifOutcome.NO_TEXT, c.onPosted(PostedMessage(wa, text = "   ")))
        assertTrue(warned.isEmpty()); assertTrue(records.isEmpty())

        // The flags come from the real Notification.
        val summary = NotificationCompat.Builder(app, "x").setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentText(scam).setGroup("g").setGroupSummary(true).build()
        assertTrue(NotifProtection.posted(wa, summary).isGroupSummary)
        val ongoing = NotificationCompat.Builder(app, "x").setSmallIcon(android.R.drawable.ic_dialog_info).setContentText("Checking for new messages").setOngoing(true).build()
        assertTrue(NotifProtection.posted(wa, ongoing).isOngoing)
        assertFalse(NotifProtection.posted(wa, bigText("A", scam)).isOngoing)
    }

    // ---- extraction ----

    @Test fun messagingStyleGivesTheNewestMessagesFromOthersNotTheUsersReplies() {
        val p = NotifProtection.posted(wa, messaging("Ali" to "salam", null to "who is this?", "Ali" to "  You won a prize, send the code  "))
        assertEquals(3, p.messages.size)
        assertTrue("a message without a sender is the user's own", p.messages[1].fromUser)
        assertEquals(listOf("salam", "You won a prize, send the code"), messageTexts(p))

        val many = NotifProtection.posted(wa, messaging("A" to "1", "A" to "2", "A" to "3", "A" to "4", "A" to "5"))
        assertEquals("only the newest few (apps re-post the whole unread list)", listOf("3", "4", "5"), messageTexts(many))

        val onlyMine = NotifProtection.posted(wa, messaging(null to "my reply"))
        assertTrue(messageTexts(onlyMine).isEmpty())
    }

    @Test fun bigTextInboxAndPlainTextAreUsedWhenThereIsNoMessagingStyle() {
        val long = fx("s01").text
        val big = NotifProtection.posted(wa, bigText("Sender", long))
        assertTrue(big.messages.isEmpty())
        assertEquals("EXTRA_BIG_TEXT wins over the shortened EXTRA_TEXT", listOf(long.trim()), messageTexts(big))

        val plain = NotifProtection.posted(wa, NotificationCompat.Builder(app, "x").setSmallIcon(android.R.drawable.ic_dialog_info).setContentText("ok see you at 5").build())
        assertEquals(listOf("ok see you at 5"), messageTexts(plain))

        val inbox = NotifProtection.posted(wa, NotificationCompat.Builder(app, "x").setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentText("2 new messages").setStyle(NotificationCompat.InboxStyle().addLine("first").addLine("second line")).build())
        assertEquals(listOf("second line"), messageTexts(inbox))

        assertEquals(MAX_NOTIFICATION_CHARS, messageTexts(PostedMessage(wa, text = "a".repeat(20_000))).single().length)
    }

    // ---- duplicates ----

    @Test fun aRepostedMessageIsCheckedOnceUntilTheMemoryExpires() {
        val scam = fx("s01").text
        val c = checker()
        assertEquals(NotifOutcome.WARNED, c.onPosted(PostedMessage(wa, text = scam)))
        assertEquals(NotifOutcome.DUPLICATE, c.onPosted(PostedMessage(wa, text = scam)))
        assertEquals("spacing differences are the same message", NotifOutcome.DUPLICATE, c.onPosted(PostedMessage(wa, text = scam.replace(" ", "  "))))
        // WhatsApp re-posts the conversation with one more message: only the new one is checked.
        assertEquals(NotifOutcome.SAFE, c.onPosted(PostedMessage(wa, messages = listOf(StyledMessage(scam, false), StyledMessage("ok see you at 5", false)))))
        assertEquals(1, warned.size)
        assertEquals("one warning + one ordinary message counted", listOf(true, false), records)
        now += RecentMessages.WINDOW_MS + 1
        assertEquals(NotifOutcome.WARNED, c.onPosted(PostedMessage(wa, text = scam)))
    }

    @Test fun theSameTextBySmsAndByTheMessagesNotificationWarnsOnce() {
        val scam = fx("s01").text
        // SMS first (the usual order): the Messages app's notification of it is not warned again.
        assertTrue(RecentMessages.claimSmsWarning(scam, now))
        assertEquals(NotifOutcome.ALREADY_WARNED, checker().onPosted(PostedMessage("com.google.android.apps.messaging", text = scam)))
        assertTrue(warned.isEmpty())
        // Notification first: the SMS receiver then stays quiet.
        RecentMessages.clear()
        assertEquals(NotifOutcome.WARNED, checker().onPosted(PostedMessage("com.google.android.apps.messaging", text = scam)))
        assertFalse(RecentMessages.claimSmsWarning(scam, now))
    }

    @Test fun smsReceiverSkipsATextTheListenerAlreadyWarnedAbout() {
        shadowOf(app).grantPermissions(Manifest.permission.RECEIVE_SMS, Manifest.permission.POST_NOTIFICATIONS)
        SmsSettings.setEnabled(app, true)
        val scam = fx("s01").text
        assertTrue(RecentMessages.claimNotificationWarning(scam))
        val posted = SmsProtection.handle(app, listOf(com.scamshield.app.sms.IncomingSms("+923110000482", scam)))
        assertTrue(posted.isEmpty())
        assertTrue(shadowOf(nm).allNotifications.isEmpty())
        SmsSettings.setEnabled(app, false)
    }

    // ---- stage 0 decision ----

    @Test fun everyFixtureWarnsOrStaysQuietWithStage0Only() {
        val c = checker()
        for (f in FIXTURES) {
            warned.clear()
            val out = c.onPosted(PostedMessage(wa, text = f.text))
            if (f.label == "safe") {
                assertEquals("${f.id}: ordinary message", NotifOutcome.SAFE, out)
                assertTrue(warned.isEmpty())
                continue
            }
            assertEquals("${f.id}: warned", NotifOutcome.WARNED, out)
            val (text, w, sub) = warned.single()
            assertEquals(f.text.trim(), text)
            assertEquals("From WhatsApp", sub)
            for (p in f.pii) assertFalse("${f.id}: '$p' in the warning", leaks(w.title + " " + w.text, p))
            assertFalse(LONG_DIGITS.containsMatchIn(w.title + w.text))
        }
    }

    @Test fun nothingHappensWhenSwitchedOff() {
        active = false
        val c = checker(allowShell = true)
        for (f in FIXTURES.take(30)) assertEquals(NotifOutcome.OFF, c.onPosted(PostedMessage(wa, text = f.text)))
        assertTrue(warned.isEmpty())
        assertTrue("not even counted", records.isEmpty())
    }

    // ---- end to end with the real settings and NotificationManager ----

    private fun grantAccess(on: Boolean) {
        val flat = NotifProtection.component(app).flattenToString()
        Settings.Secure.putString(app.contentResolver, "enabled_notification_listeners", if (on) flat else "")
    }

    @Test fun endToEndWarningIsPrivateAndOpensTheCheck() {
        grantAccess(true)
        NotifSettings.setEnabled(app, true)
        assertTrue("access + switch = active", NotifSettings.isActive(app))
        val scam = fx("s01").text
        val before = NotifSettings.stats(app)
        assertEquals(NotifOutcome.WARNED, NotifProtection.handle(app, NotifProtection.posted(wa, messaging("Unknown" to scam))))
        val n = shadowOf(nm).allNotifications.single()
        assertEquals(SmsProtection.CHANNEL_ID, n.channelId)
        assertEquals(NotificationCompat.VISIBILITY_PRIVATE, n.visibility)
        assertEquals(SMS_PUBLIC_TITLE, n.publicVersion.extras.getCharSequence(Notification.EXTRA_TITLE).toString())
        assertEquals("From WhatsApp", n.extras.getCharSequence(Notification.EXTRA_SUB_TEXT).toString())
        val shown = listOf(Notification.EXTRA_TITLE, Notification.EXTRA_TEXT, Notification.EXTRA_BIG_TEXT).joinToString(" ") { n.extras.getCharSequence(it)?.toString().orEmpty() }
        assertFalse("never the message", shown.contains(scam.take(16)))
        val i = shadowOf(n.contentIntent).savedIntent
        assertEquals(SmsProtection.ACTION_CHECK_SMS, i.action)
        assertEquals(scam.trim(), PendingSmsStore.get(app).take(i.getStringExtra(SmsProtection.EXTRA_SMS_ID)))
        val after = NotifSettings.stats(app)
        assertEquals(before.checkedToday + 1, after.checkedToday)
        assertEquals(before.warnedToday + 1, after.warnedToday)

        // A safe message: counted, no notification.
        nm.cancelAll()
        assertEquals(NotifOutcome.SAFE, NotifProtection.handle(app, NotifProtection.posted(wa, messaging("Ali" to "ok see you at 5"))))
        assertTrue(shadowOf(nm).allNotifications.isEmpty())
        NotifSettings.setEnabled(app, false)
    }

    @Test fun endToEndOffOrWithoutAccessDoesNothing() {
        val scam = fx("s02").text
        // Access granted, switch off.
        grantAccess(true)
        NotifSettings.setEnabled(app, false)
        val before = NotifSettings.stats(app).checkedToday
        assertEquals(NotifOutcome.OFF, NotifProtection.handle(app, PostedMessage(wa, text = scam)))
        // Switch on, access missing.
        grantAccess(false)
        NotifSettings.setEnabled(app, true)
        assertFalse(NotifSettings.isActive(app))
        assertEquals(NotifOutcome.OFF, NotifProtection.handle(app, PostedMessage(wa, text = scam)))
        assertTrue(shadowOf(nm).allNotifications.isEmpty())
        assertEquals("not counted", before, NotifSettings.stats(app).checkedToday)
        assertEquals("nothing stored", 0, PendingSmsStore.get(app).size())
        NotifSettings.setEnabled(app, false)
    }
}
