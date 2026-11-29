package com.scamshield.app.sms

import android.Manifest
import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.provider.Telephony
import androidx.core.app.NotificationCompat
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.scamshield.app.MainActivity
import com.scamshield.app.check.FIXTURES
import com.scamshield.app.check.LONG_DIGITS
import com.scamshield.app.check.fx
import com.scamshield.app.check.leaks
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
import java.io.ByteArrayOutputStream

/**
 * The SMS receiver end to end on Robolectric: real SMS-DELIVER PDUs (multipart too) -> stage 0 -> notification.
 * Checks the lock-screen version, the PendingIntent (explicit, immutable, id only) and "switched off = nothing".
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [36], application = Application::class)
class SmsReceiverTest {
    private val app: Application = ApplicationProvider.getApplicationContext()
    private val nm: NotificationManager get() = app.getSystemService(NotificationManager::class.java)
    private val sender = "+923110000482"

    @Before fun setUp() {
        com.scamshield.app.notif.RecentMessages.clear()
        PendingSmsStore.get(app).clear()
        nm.cancelAll()
    }

    private fun grant() = shadowOf(app).grantPermissions(Manifest.permission.RECEIVE_SMS, Manifest.permission.POST_NOTIFICATIONS)

    private fun on() { grant(); SmsSettings.setEnabled(app, true) }

    /** One PDU holds 70 UCS-2 characters (67 with the concatenation header), like a real phone network. */
    private fun deliver(text: String, from: String = sender) {
        val pdus: Array<Any> = if (text.length > 70) Pdu.multipart(from, text, (text.length + 66) / 67).toTypedArray() else arrayOf(Pdu.deliver(from, text))
        val intent = Intent(Telephony.Sms.Intents.SMS_RECEIVED_ACTION).putExtra("pdus", pdus).putExtra("format", "3gpp")
        SmsReceiver().onReceive(app, intent)
    }

    private fun posted(): List<Notification> = shadowOf(nm).allNotifications

    @Test fun pdusAreParsedAndMultipartIsJoined() {
        val long = fx("s01").text
        val intent = Intent(Telephony.Sms.Intents.SMS_RECEIVED_ACTION)
            .putExtra("pdus", Pdu.multipart(sender, long, (long.length + 66) / 67).toTypedArray<Any>()).putExtra("format", "3gpp")
        val msgs = SmsReceiver.readMessages(intent)
        assertEquals(1, msgs.size)
        assertEquals(long, msgs.single().body)
        assertEquals(sender, msgs.single().sender)
    }

    @Test fun everyFixtureWarnsOrStaysSilentAndTheLockScreenShowsNothingOfIt() {
        on()
        for (f in FIXTURES) {
            nm.cancelAll()
            PendingSmsStore.get(app).clear()
            deliver(f.text)
            val n = posted()
            if (f.label == "safe") { assertTrue("${f.id}: ordinary message, no notification", n.isEmpty()); continue }
            assertEquals("${f.id}: one warning", 1, n.size)
            val w = n.single()
            assertEquals(SmsProtection.CHANNEL_ID, w.channelId)
            assertEquals(NotificationCompat.VISIBILITY_PRIVATE, w.visibility)
            val pub = w.publicVersion
            assertNotNull("${f.id}: lock-screen version", pub)
            val pubText = listOf(pub.extras.getCharSequence(Notification.EXTRA_TITLE), pub.extras.getCharSequence(Notification.EXTRA_TEXT),
                pub.extras.getCharSequence(Notification.EXTRA_SUB_TEXT), pub.extras.getCharSequence(Notification.EXTRA_BIG_TEXT)).joinToString(" ") { it?.toString().orEmpty() }
            assertEquals(SMS_PUBLIC_TITLE, pub.extras.getCharSequence(Notification.EXTRA_TITLE).toString())
            assertNull(pub.extras.getCharSequence(Notification.EXTRA_TEXT))
            assertFalse("${f.id}: no number on the lock screen", Regex("[0-9]").containsMatchIn(pubText))
            // The private version: category words and a masked sender label; never the message or the number.
            val priv = listOf(Notification.EXTRA_TITLE, Notification.EXTRA_TEXT, Notification.EXTRA_SUB_TEXT, Notification.EXTRA_BIG_TEXT)
                .joinToString(" ") { w.extras.getCharSequence(it)?.toString().orEmpty() }
            for (p in f.pii) assertFalse("${f.id}: '$p' in the notification", leaks(priv, p) || leaks(pubText, p))
            assertFalse("${f.id}: long number in the notification", LONG_DIGITS.containsMatchIn(priv))
            assertFalse("${f.id}: sender number", priv.contains("0000482") || priv.contains(sender))
            assertFalse("${f.id}: message text", priv.contains(f.text.take(16)))
            assertEquals("From a number ending in 82", w.extras.getCharSequence(Notification.EXTRA_SUB_TEXT).toString())
        }
    }

    @Test fun tappingOpensTheCheckScreenWithOnlyAnIdAndTheStoreHoldsTheText() {
        on()
        val text = fx("s01").text
        deliver(text)
        val pi: PendingIntent = posted().single().contentIntent
        val sp = shadowOf(pi)
        assertTrue("activity", sp.isActivity)
        assertTrue("immutable", sp.flags and PendingIntent.FLAG_IMMUTABLE != 0)
        val i = sp.savedIntent
        assertEquals(MainActivity::class.java.name, i.component!!.className)
        assertEquals(app.packageName, i.component!!.packageName)
        assertEquals(SmsProtection.ACTION_CHECK_SMS, i.action)
        assertEquals("only the id (and where it came from) travels in the intent", setOf(SmsProtection.EXTRA_SMS_ID, SmsProtection.EXTRA_ORIGIN), i.extras!!.keySet())
        assertEquals(SmsProtection.ORIGIN_SMS, i.getStringExtra(SmsProtection.EXTRA_ORIGIN))
        val id = i.getStringExtra(SmsProtection.EXTRA_SMS_ID)
        assertFalse(id!!.contains(text.take(10)))
        assertEquals(text, PendingSmsStore.get(app).take(id))
        assertNull("taken once", PendingSmsStore.get(app).take(id))
    }

    @Test fun nothingHappensWhenSwitchedOffOrWithoutPermission() {
        val scam = fx("s01").text
        // Permission granted, switch off.
        grant(); SmsSettings.setEnabled(app, false)
        deliver(scam)
        assertTrue(posted().isEmpty())
        // Switch on, permission missing.
        shadowOf(app).denyPermissions(Manifest.permission.RECEIVE_SMS)
        SmsSettings.setEnabled(app, true)
        assertFalse(SmsSettings.isActive(app))
        val before = SmsSettings.stats(app).checkedTotal
        deliver(scam)
        assertTrue(posted().isEmpty())
        assertEquals("not even counted", before, SmsSettings.stats(app).checkedTotal)
        assertEquals("nothing stored", 0, PendingSmsStore.get(app).size())
    }

    @Test fun checksAreCountedLocally() {
        on()
        val before = SmsSettings.stats(app)
        deliver("ok see you at 5")
        deliver(fx("s01").text)
        val after = SmsSettings.stats(app)
        assertEquals(before.checkedToday + 2, after.checkedToday)
        assertEquals(before.warnedToday + 1, after.warnedToday)
    }

    @Test fun storeRejectsIdsThatAreNotItsOwn() {
        val store = PendingSmsStore.get(app)
        val id = store.put("hello")
        assertNull(store.take("../shared_prefs/scamshield_sms.xml"))
        assertNull(store.take(null))
        assertEquals("hello", store.take(id))
    }
}

/** Builds 3GPP SMS-DELIVER PDUs (UCS-2, so any fixture text survives), with a concatenation header for multipart. */
internal object Pdu {
    private fun address(number: String): ByteArray {
        val intl = number.startsWith("+")
        val digits = number.filter { it.isDigit() }
        val out = ByteArrayOutputStream()
        out.write(digits.length)
        out.write(if (intl) 0x91 else 0x81)
        val padded = if (digits.length % 2 == 1) digits + "F" else digits
        for (i in padded.indices step 2) {
            val lo = padded[i].digitToInt(16)
            val hi = padded[i + 1].digitToInt(16)
            out.write((hi shl 4) or lo)
        }
        return out.toByteArray()
    }

    private val SCTS = byteArrayOf(0x62, 0x11, 0x92.toByte(), 0x01, 0x00, 0x00, 0x00) // 26-11-29 10:00:00

    private fun pdu(from: String, body: ByteArray, udh: ByteArray?): ByteArray {
        val out = ByteArrayOutputStream()
        out.write(0x00) // no SMSC
        out.write(if (udh != null) 0x44 else 0x04) // SMS-DELIVER, no more messages, UDHI
        out.write(address(from))
        out.write(0x00) // PID
        out.write(0x08) // DCS: UCS-2
        out.write(SCTS)
        val ud = (udh ?: ByteArray(0)) + body
        out.write(ud.size)
        out.write(ud)
        return out.toByteArray()
    }

    fun deliver(from: String, text: String): ByteArray = pdu(from, text.toByteArray(Charsets.UTF_16BE), null)

    fun multipart(from: String, text: String, parts: Int): List<ByteArray> {
        val chunks = text.chunked((text.length + parts - 1) / parts)
        return chunks.mapIndexed { i, c ->
            pdu(from, c.toByteArray(Charsets.UTF_16BE), byteArrayOf(0x05, 0x00, 0x03, 0x2A, chunks.size.toByte(), (i + 1).toByte()))
        }
    }
}
