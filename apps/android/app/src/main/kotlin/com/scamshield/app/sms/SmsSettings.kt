package com.scamshield.app.sms

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat
import java.time.LocalDate

/**
 * "Check incoming text messages": the switch and today's counts, in SharedPreferences (the receiver reads them
 * synchronously). Only a flag and numbers: no message text, no sender.
 */
object SmsSettings {
    private const val PREFS = "scamshield_sms"
    private const val KEY_ENABLED = "enabled"
    private const val KEY_DAY = "stats_day"
    private const val KEY_CHECKED = "stats_checked"
    private const val KEY_WARNED = "stats_warned"
    private const val KEY_TOTAL_CHECKED = "stats_total_checked"
    private const val KEY_TOTAL_WARNED = "stats_total_warned"

    private fun prefs(context: Context) = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** What the user chose. Protection is only active when the permissions are granted too ([isActive]). */
    fun isEnabled(context: Context): Boolean = prefs(context).getBoolean(KEY_ENABLED, false)

    fun setEnabled(context: Context, value: Boolean) {
        prefs(context).edit().putBoolean(KEY_ENABLED, value).apply()
        // Warnings from message notifications (7e) use the same store; keep it while that is on.
        if (!value && !com.scamshield.app.notif.NotifSettings.isEnabled(context)) PendingSmsStore.get(context).clear()
    }

    /** Permissions the feature needs, asked for at the moment the switch is turned on. */
    fun requiredPermissions(): Array<String> =
        if (Build.VERSION.SDK_INT >= 33) arrayOf(Manifest.permission.RECEIVE_SMS, Manifest.permission.POST_NOTIFICATIONS)
        else arrayOf(Manifest.permission.RECEIVE_SMS)

    fun permissionsGranted(context: Context): Boolean =
        requiredPermissions().all { ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED }

    fun canReceiveSms(context: Context): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED

    /** On only when the user turned it on AND the phone lets us read new texts. */
    fun isActive(context: Context): Boolean = isEnabled(context) && canReceiveSms(context)

    fun hasTelephony(context: Context): Boolean =
        context.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY_MESSAGING) ||
            context.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY)

    data class Stats(val checkedToday: Int, val warnedToday: Int, val checkedTotal: Int, val warnedTotal: Int)

    /** Count one checked text (kept on the phone for history/popup-style stats later). */
    @Synchronized
    fun record(context: Context, warned: Boolean, today: LocalDate = LocalDate.now()) {
        val p = prefs(context)
        val day = today.toString()
        val sameDay = p.getString(KEY_DAY, null) == day
        val checked = (if (sameDay) p.getInt(KEY_CHECKED, 0) else 0) + 1
        val warn = (if (sameDay) p.getInt(KEY_WARNED, 0) else 0) + if (warned) 1 else 0
        p.edit()
            .putString(KEY_DAY, day)
            .putInt(KEY_CHECKED, checked)
            .putInt(KEY_WARNED, warn)
            .putInt(KEY_TOTAL_CHECKED, p.getInt(KEY_TOTAL_CHECKED, 0) + 1)
            .putInt(KEY_TOTAL_WARNED, p.getInt(KEY_TOTAL_WARNED, 0) + if (warned) 1 else 0)
            .apply()
    }

    fun stats(context: Context, today: LocalDate = LocalDate.now()): Stats {
        val p = prefs(context)
        val sameDay = p.getString(KEY_DAY, null) == today.toString()
        return Stats(
            checkedToday = if (sameDay) p.getInt(KEY_CHECKED, 0) else 0,
            warnedToday = if (sameDay) p.getInt(KEY_WARNED, 0) else 0,
            checkedTotal = p.getInt(KEY_TOTAL_CHECKED, 0),
            warnedTotal = p.getInt(KEY_TOTAL_WARNED, 0),
        )
    }
}

/** The "Check incoming text messages" row on screen. */
data class SmsSettingUi(
    /** The phone can receive text messages at all (hidden on tablets without telephony), and this is the full version. */
    val available: Boolean = true,
    /** Switched on AND the permissions are granted. */
    val on: Boolean = false,
    /** The one-line explanation is showing (before the system permission dialog). */
    val explaining: Boolean = false,
    /** The permissions were refused. */
    val denied: Boolean = false,
    val checkedToday: Int = 0,
    val warnedToday: Int = 0,
)
