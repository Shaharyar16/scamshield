package com.scamshield.app.sms

import android.app.Notification
import android.app.NotificationChannel
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.scamshield.app.MainActivity
import com.scamshield.app.ScamShieldApp
import com.scamshield.app.history.backgroundRecord
import com.scamshield.app.history.CheckOrigin
import com.scamshield.app.family.ScamCaught
import com.scamshield.app.family.alertSiteFor
import com.scamshield.core.Source
import com.scamshield.app.R
import com.scamshield.app.sample.SampleCopy
import com.scamshield.app.sample.SampleResult
import com.scamshield.app.notif.RecentMessages
import com.scamshield.core.Verdict

/** One incoming text, with its parts already joined (multipart SMS arrive as several PDUs). */
data class IncomingSms(val sender: String?, val body: String)

/**
 * SMS_RECEIVED (declared in the manifest, protected by BROADCAST_SMS so only the system can send it).
 * Runs stage 0 only, on the spot: no network, no model, nothing leaves the phone.
 */
class SmsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
        val app = context.applicationContext
        if (!SmsSettings.isActive(app)) return // switched off, or no permission: do nothing at all
        val messages = runCatching { readMessages(intent) }.getOrElse { Log.w(TAG, "Could not read the SMS", it); return }
        SmsProtection.handle(app, messages)
    }

    companion object {
        private const val TAG = "SmsReceiver"

        /** Parts of one multipart message come in order; join them per sender. */
        fun readMessages(intent: Intent): List<IncomingSms> {
            val parts = Telephony.Sms.Intents.getMessagesFromIntent(intent)?.filterNotNull().orEmpty()
            val bySender = LinkedHashMap<String?, StringBuilder>()
            for (p in parts) bySender.getOrPut(p.displayOriginatingAddress) { StringBuilder() }.append(p.displayMessageBody.orEmpty())
            return bySender.map { (sender, body) -> IncomingSms(sender, body.toString()) }
        }
    }
}

object SmsProtection {
    /**
     * QA7-P2-06: v2 makes a sound and pops up (IMPORTANCE_HIGH with the default notification sound). A channel's sound
     * and importance can't be changed after it is created, so the first, silent "scam_warnings" channel is deleted.
     */
    const val CHANNEL_ID = "scam_warnings_v2"
    const val OLD_CHANNEL_ID = "scam_warnings"
    const val ACTION_CHECK_SMS = "com.scamshield.app.action.CHECK_SMS"
    const val EXTRA_SMS_ID = "com.scamshield.app.extra.SMS_ID"
    const val EXTRA_ORIGIN = "com.scamshield.app.extra.ORIGIN"
    const val ORIGIN_SMS = "sms"
    const val ORIGIN_NOTIFICATION = "notification"
    /** "Try it with a sample scam" (7g2): labelled "Sample message"; never a family alert or a report. */
    const val ORIGIN_SAMPLE = "sample"
    private const val NOTIFICATION_TAG = "sms"
    const val SAMPLE_TAG = "sample"
    /** Same cap as text shared into the app. */
    private const val MAX_CHARS = 8_000

    /** Stage 0 for each message; a warning notification for scam / check-first ones. Returns the warnings posted. */
    fun handle(context: Context, messages: List<IncomingSms>): List<SmsWarning> {
        if (!SmsSettings.isActive(context)) return emptyList()
        val posted = mutableListOf<SmsWarning>()
        for (m in messages) {
            val text = m.body.take(MAX_CHARS)
            if (text.isBlank()) continue
            val warning = triageSms(text)
            SmsSettings.record(context, warned = warning != null)
            if (warning == null) continue // ordinary message: no notification
            // The messaging app's own notification of this text may already have been warned about (7e).
            if (!RecentMessages.claimSmsWarning(text)) continue
            if (postWarning(context, text, warning, maskedSenderLabel(m.sender), NOTIFICATION_TAG)) posted += warning
        }
        return posted
    }

    /**
     * "Try it with a sample scam": the invented [text] goes through the same steps as a real text: the same stage-0
     * [triageSms], then [postWarning] (pending store, masked History row, the real "Scam warnings" notification).
     * Works with "Check incoming text messages" off and without RECEIVE_SMS (nothing is read from the phone).
     * Differences, on purpose: labelled "Sample message" in both notification versions; not counted as a text
     * message; no SMS/notification dedupe (no other source sees it); never a family alert ([backgroundScamCaught]).
     */
    fun sendSample(context: Context, text: String): SampleResult {
        val warning = triageSms(text.take(MAX_CHARS)) ?: return SampleResult.NOT_WARNED
        if (!canShowWarnings(context)) return SampleResult.BLOCKED
        return if (postWarning(context, text.take(MAX_CHARS), warning, SampleCopy.LABEL, SAMPLE_TAG, ORIGIN_SAMPLE)) SampleResult.POSTED else SampleResult.BLOCKED
    }

    /** Notifications allowed for the app and the "Scam warnings" channel not switched off. */
    fun canShowWarnings(context: Context): Boolean {
        val nm = NotificationManagerCompat.from(context)
        if (!nm.areNotificationsEnabled()) return false
        ensureChannel(context)
        val ch = context.getSystemService(NotificationManager::class.java)?.getNotificationChannel(CHANNEL_ID) ?: return true
        return ch.importance != NotificationManager.IMPORTANCE_NONE
    }

    /**
     * A scam caught in the background (stage 0): the family circle gets a MASKED alert (built by core on the phone;
     * paused or not linked = nothing). A WhatsApp notification is site "whatsapp"; anything else "web" (see alertSiteFor).
     */
    private fun familyAlert(context: Context, text: String, warning: SmsWarning, subText: String?, origin: String) {
        val caught = backgroundScamCaught(text, warning, subText, origin) ?: return
        val app = context.applicationContext as? ScamShieldApp ?: return
        runCatching { app.familyAlerts.onScam(caught) }.onFailure { Log.w("SmsProtection", "Family alert failed", it) }
    }

    /** "From WhatsApp" / "WhatsApp سے" (with the Urdu slot isolates) -> "WhatsApp…", for [alertSiteFor]. */
    private fun appOfSubText(subText: String?): String? {
        val s = subText?.replace(Regex("[⁦-⁩]"), "")?.removePrefix("From ") ?: return null
        return if (s.contains("WhatsApp")) s.substring(s.indexOf("WhatsApp")) else s
    }

    /** What a background warning hands to the family circle: scams only, and never for a sample message. */
    fun backgroundScamCaught(text: String, warning: SmsWarning, subText: String?, origin: String): ScamCaught? {
        if (warning.verdict != Verdict.SCAM || origin == ORIGIN_SAMPLE) return null
        val o = if (origin == ORIGIN_NOTIFICATION) CheckOrigin.NOTIFICATION else CheckOrigin.SMS
        return ScamCaught(text, warning.verdict, warning.category, Source.RULES, emptyList(), alertSiteFor(o, appOfSubText(subText)), o)
    }

    fun ensureChannel(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java) ?: return
        if (nm.getNotificationChannel(OLD_CHANNEL_ID) != null) nm.deleteNotificationChannel(OLD_CHANNEL_ID)
        // An existing channel keeps the user's own sound and importance; this only renames it in the UI language.
        nm.getNotificationChannel(CHANNEL_ID)?.let { ch ->
            if (ch.name != SMS_CHANNEL_NAME || ch.description != SMS_CHANNEL_DESCRIPTION) {
                ch.name = SMS_CHANNEL_NAME
                ch.description = SMS_CHANNEL_DESCRIPTION
                nm.createNotificationChannel(ch)
            }
            return
        }
        val ch = NotificationChannel(CHANNEL_ID, SMS_CHANNEL_NAME, NotificationManager.IMPORTANCE_HIGH).apply {
            description = SMS_CHANNEL_DESCRIPTION
            lockscreenVisibility = Notification.VISIBILITY_PRIVATE
            setSound(
                RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
                AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build(),
            )
            enableVibration(true)
        }
        nm.createNotificationChannel(ch)
    }

    /** Opens the Check screen with the message behind [id]. Explicit component, immutable, carries only the id. */
    fun contentIntent(context: Context, id: String, origin: String = ORIGIN_SMS): PendingIntent {
        val open = Intent(context, MainActivity::class.java)
            .setAction(ACTION_CHECK_SMS)
            .putExtra(EXTRA_SMS_ID, id)
            // "sms" or "notification", for History. No message text, no number.
            .putExtra(EXTRA_ORIGIN, origin)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
        return PendingIntent.getActivity(context, id.hashCode(), open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    /** The warning: category words only. On the lock screen only "ScamShield found a message to check". */
    fun build(context: Context, id: String, warning: SmsWarning, senderLabel: String?, origin: String = ORIGIN_SMS): Notification {
        val color = context.getColor(if (warning.verdict == Verdict.SCAM) R.color.stamp_red else R.color.amber_ink)
        // A sample is labelled in both versions: title prefix + "Sample message" sub-text (the lock screen too).
        val sample = origin == ORIGIN_SAMPLE
        val public = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_shield)
            .setColor(color)
            .setContentTitle(if (sample) SampleCopy.TITLE_PREFIX + SMS_PUBLIC_TITLE else SMS_PUBLIC_TITLE)
            .apply { if (sample) setSubText(SampleCopy.LABEL) }
            .build()
        return NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_shield)
            .setColor(color)
            .setContentTitle(if (sample) SampleCopy.TITLE_PREFIX + warning.title else warning.title)
            .setContentText(warning.text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(warning.text))
            .apply { if (sample) setSubText(SampleCopy.LABEL) else if (senderLabel != null) setSubText(senderLabel) }
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(public)
            .setContentIntent(contentIntent(context, id, origin))
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .build()
    }

    /**
     * Keeps [text] in the app-private store (the warning carries only its id) and shows the warning. Shared by the
     * SMS receiver and the notification listener. False when notifications are blocked (nothing is kept then).
     */
    fun postWarning(context: Context, text: String, warning: SmsWarning, subText: String?, tag: String, origin: String = ORIGIN_SMS): Boolean {
        val nm = NotificationManagerCompat.from(context)
        if (!nm.areNotificationsEnabled()) return false
        ensureChannel(context)
        val id = PendingSmsStore.get(context).put(text)
        return try {
            nm.notify(tag, id.hashCode(), build(context, id, warning, subText, origin))
            // History: the warning's quick check, masked (the same row is updated when the user opens the warning).
            (context.applicationContext as? ScamShieldApp)?.history?.save(backgroundRecord(id, text, origin, System.currentTimeMillis()))
            familyAlert(context, text, warning, subText, origin)
            true
        } catch (e: SecurityException) {
            Log.w("SmsProtection", "POST_NOTIFICATIONS was revoked", e)
            PendingSmsStore.get(context).take(id)
            false
        }
    }
}
