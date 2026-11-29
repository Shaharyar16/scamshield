package com.scamshield.app.notif

import android.Manifest
import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.scamshield.app.BuildConfig
import com.scamshield.app.check.ErrorLog
import com.scamshield.app.sms.PendingSmsStore
import com.scamshield.app.sms.SmsProtection
import com.scamshield.app.sms.SmsSettings
import java.time.LocalDate

/**
 * "Check message notifications (WhatsApp and others)". Off by default. Reads the text of new message notifications
 * from [MessagingApps] only, runs stage 0 on the phone (no model, no network: the app is in the background), and
 * shows the same private "Scam warnings" notification as the SMS check. Tapping it runs the full check in the app.
 */
class MessageNotificationListener : NotificationListenerService() {
    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        sbn ?: return
        val app = applicationContext
        if (!NotifSettings.isEnabled(app)) return // switched off in the app: read nothing
        try {
            val outcome = NotifProtection.handle(app, NotifProtection.posted(sbn.packageName, sbn.notification ?: return))
            if (BuildConfig.DEBUG) Log.d(TAG, "${sbn.packageName}: $outcome")
        } catch (e: Exception) {
            ErrorLog.w(TAG, "Could not check a notification from ${sbn.packageName}", e)
        }
    }

    override fun onListenerConnected() {
        // Switched off in the app since the last bind: let the system unbind us until it is turned on again.
        if (!NotifSettings.isEnabled(applicationContext)) runCatching { requestUnbind() }.onFailure { ErrorLog.w(TAG, "requestUnbind failed", it) }
    }

    companion object {
        private const val TAG = "ScamShield.Notif"
    }
}

object NotifProtection {
    private const val NOTIFICATION_TAG = "notif"

    fun component(context: Context) = ComponentName(context, MessageNotificationListener::class.java)

    /** The parts of a posted notification the checker needs. Text stays in memory only. */
    fun posted(packageName: String, n: Notification): PostedMessage {
        val extras = n.extras
        val style = runCatching { NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(n) }
            .onFailure { ErrorLog.w("ScamShield.Notif", "MessagingStyle could not be read", it) }.getOrNull()
        val messages = style?.messages.orEmpty().map { m ->
            // A message without a sender is the phone owner's own reply (MessagingStyle convention).
            StyledMessage(m.text?.toString().orEmpty(), fromUser = m.person == null)
        }
        return PostedMessage(
            packageName = packageName,
            isGroupSummary = n.flags and Notification.FLAG_GROUP_SUMMARY != 0,
            isOngoing = n.flags and (Notification.FLAG_ONGOING_EVENT or Notification.FLAG_FOREGROUND_SERVICE) != 0,
            messages = messages,
            lines = extras?.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)?.mapNotNull { it?.toString() }.orEmpty(),
            bigText = extras?.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString(),
            text = extras?.getCharSequence(Notification.EXTRA_TEXT)?.toString(),
        )
    }

    fun checker(context: Context): NotificationChecker {
        val app = context.applicationContext
        return NotificationChecker(
            isActive = { NotifSettings.isActive(app) },
            ownPackage = app.packageName,
            allowShell = BuildConfig.DEBUG,
            warn = { text, warning, sub -> SmsProtection.postWarning(app, text, warning, sub, NOTIFICATION_TAG, SmsProtection.ORIGIN_NOTIFICATION) },
            record = { warned -> NotifSettings.record(app, warned) },
        )
    }

    fun handle(context: Context, p: PostedMessage): NotifOutcome = checker(context).onPosted(p)

    /** Straight to ScamShield's switch in "Notification access" where the phone has that screen; else the list. */
    fun accessSettingsIntent(context: Context): Intent =
        if (Build.VERSION.SDK_INT >= 30) {
            Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
                .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, component(context).flattenToString())
        } else {
            Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
        }

    /** Ask the system to bind the listener again after it was switched back on (it unbinds itself when off). */
    fun rebind(context: Context) {
        runCatching { NotificationListenerService.requestRebind(component(context)) }
            .onFailure { ErrorLog.w("ScamShield.Notif", "requestRebind failed", it) }
    }
}

/**
 * The switch and today's counts (SharedPreferences: a flag and numbers only, never text or senders).
 * Active only when the user turned it on AND gave ScamShield notification access.
 */
object NotifSettings {
    private const val PREFS = "scamshield_notif"
    private const val KEY_ENABLED = "enabled"
    private const val KEY_DAY = "stats_day"
    private const val KEY_CHECKED = "stats_checked"
    private const val KEY_WARNED = "stats_warned"

    private fun prefs(context: Context) = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun isEnabled(context: Context): Boolean = prefs(context).getBoolean(KEY_ENABLED, false)

    fun setEnabled(context: Context, value: Boolean) {
        prefs(context).edit().putBoolean(KEY_ENABLED, value).apply()
        if (!value) RecentMessages.clear()
        if (!value && !SmsSettings.isEnabled(context)) PendingSmsStore.get(context).clear()
        if (value) NotifProtection.rebind(context)
    }

    /** The user allowed ScamShield in the phone's "Notification access" screen. */
    fun hasAccess(context: Context): Boolean =
        NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName)

    /** Warnings can be shown (POST_NOTIFICATIONS on Android 13+, and notifications not blocked for the app). */
    fun canWarn(context: Context): Boolean =
        (Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) &&
            NotificationManagerCompat.from(context).areNotificationsEnabled()

    fun needsPostPermission(context: Context): Boolean =
        Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED

    fun isActive(context: Context): Boolean = isEnabled(context) && hasAccess(context)

    data class Stats(val checkedToday: Int, val warnedToday: Int)

    @Synchronized
    fun record(context: Context, warned: Boolean, today: LocalDate = LocalDate.now()) {
        val p = prefs(context)
        val day = today.toString()
        val sameDay = p.getString(KEY_DAY, null) == day
        p.edit()
            .putString(KEY_DAY, day)
            .putInt(KEY_CHECKED, (if (sameDay) p.getInt(KEY_CHECKED, 0) else 0) + 1)
            .putInt(KEY_WARNED, (if (sameDay) p.getInt(KEY_WARNED, 0) else 0) + if (warned) 1 else 0)
            .apply()
    }

    fun stats(context: Context, today: LocalDate = LocalDate.now()): Stats {
        val p = prefs(context)
        val sameDay = p.getString(KEY_DAY, null) == today.toString()
        return Stats(if (sameDay) p.getInt(KEY_CHECKED, 0) else 0, if (sameDay) p.getInt(KEY_WARNED, 0) else 0)
    }
}

/** The "Check message notifications" row on screen. */
data class NotifSettingUi(
    /** This version has the notification check at all (false in the lite version, see platform/Edition.kt). */
    val available: Boolean = true,
    /** Switched on AND notification access granted. */
    val on: Boolean = false,
    /** The explanation is showing (before the phone's "Notification access" screen). */
    val explaining: Boolean = false,
    /** Turned on, but the user came back without allowing notification access. */
    val accessMissing: Boolean = false,
    /** On, but warnings can't be shown (notifications blocked for ScamShield). */
    val cannotWarn: Boolean = false,
    /** Off in the app, but the phone still gives ScamShield notification access (it reads nothing). */
    val accessLeftOn: Boolean = false,
    val checkedToday: Int = 0,
    val warnedToday: Int = 0,
)
