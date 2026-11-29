package com.scamshield.app.debugtools

import android.content.Context
import android.content.Intent
import android.util.Log
import com.scamshield.app.notif.NotifSettings
import com.scamshield.app.sms.SmsSettings
import com.scamshield.core.ModelAdapters

/**
 * Debug builds only (this file is in src/debug): a fake cloud, so emulator checks and tests never spend quota.
 *
 * Default: fake cloud ON. Switch it with an intent extra (remembered until changed):
 *   adb shell am start -n com.scamshield.app/.MainActivity --es fake_cloud off     (real Firebase AI Logic cloud)
 *   adb shell am start -n com.scamshield.app/.MainActivity --es fake_cloud on      (canned answers, the default)
 *   adb shell am start -n com.scamshield.app/.MainActivity --es fake_cloud limit   (every cloud call: 429 daily limit)
 *   adb shell am start -n com.scamshield.app/.MainActivity --es fake_cloud busy    (every cloud call: 429 per minute)
 * `--ez fake_cloud false|true` works too. On-device calls (ONLY_ON_DEVICE) are never faked.
 *
 * "Check incoming text messages" without tapping the switch (the permissions still have to be granted, e.g. with
 * `adb shell pm grant com.scamshield.app android.permission.RECEIVE_SMS`):
 *   adb shell am start -n com.scamshield.app/.MainActivity --ez sms_protection true
 *
 * "Check message notifications" without tapping the switch (access still has to be granted:
 * `adb shell cmd notification allow_listener com.scamshield.app/com.scamshield.app.notif.MessageNotificationListener`):
 *   adb shell am start -n com.scamshield.app/.MainActivity --ez notif_protection true
 * Debug builds also accept notifications from com.android.shell, so `adb shell cmd notification post` can test it.
 *
 * First-run onboarding again (forgets "done" and opens step 1):
 *   adb shell am start -n com.scamshield.app/.MainActivity --ez reset_onboarding true
 */
object DebugTools {
    private const val TAG = "DebugTools"
    private const val PREFS = "scamshield_debug_tools"
    private const val KEY = "fake_cloud"
    const val EXTRA = "fake_cloud"
    const val SMS_EXTRA = "sms_protection"
    const val NOTIF_EXTRA = "notif_protection"
    const val RESET_ONBOARDING_EXTRA = "reset_onboarding"
    const val WAVE_EXTRA = "wave"

    /**
     * `--es wave courier_fee` forces a scam-wave category the way Remote Config `scam_wave_category` does (web: ?wave=);
     * `--es wave auto` goes back to Remote Config. Null = the intent doesn't say.
     */
    fun waveCategory(intent: Intent?): String? = intent?.getStringExtra(WAVE_EXTRA)?.also { Log.i(TAG, "Scam wave override: $it") }

    /** True when the intent asks to show onboarding again (`--ez reset_onboarding true`). */
    fun resetOnboarding(intent: Intent?): Boolean {
        val on = intent?.getBooleanExtra(RESET_ONBOARDING_EXTRA, false) == true
        if (on) Log.i(TAG, "Onboarding reset")
        return on
    }

    fun mode(context: Context): FakeCloudMode {
        val v = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)
        return FakeCloudMode.parse(v) ?: FakeCloudMode.ON
    }

    fun adapters(context: Context, real: ModelAdapters): ModelAdapters {
        val app = context.applicationContext
        return FakeCloudAdapters(real, mode = { mode(app) })
    }

    fun onIntent(context: Context, intent: Intent?) {
        val extras = intent?.extras ?: return
        if (extras.containsKey(SMS_EXTRA)) {
            val on = intent.getBooleanExtra(SMS_EXTRA, false)
            SmsSettings.setEnabled(context, on)
            Log.i(TAG, "SMS protection switch: $on (active: ${SmsSettings.isActive(context)})")
        }
        if (extras.containsKey(NOTIF_EXTRA)) {
            val on = intent.getBooleanExtra(NOTIF_EXTRA, false)
            NotifSettings.setEnabled(context, on)
            Log.i(TAG, "Notification check switch: $on (active: ${NotifSettings.isActive(context)})")
        }
        if (!extras.containsKey(EXTRA)) return
        @Suppress("DEPRECATION")
        val raw = extras.get(EXTRA)?.toString()
        val m = FakeCloudMode.parse(raw)
        if (m == null) {
            Log.w(TAG, "Unknown fake_cloud value: $raw (use on, off, limit or busy)")
            return
        }
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, m.wire).apply()
        Log.i(TAG, "Fake cloud: ${m.wire}")
    }

    fun fakeCloudNote(context: Context): String? = when (mode(context)) {
        FakeCloudMode.OFF -> null
        FakeCloudMode.ON -> "Test build: cloud answers are made up on this phone. Nothing is sent to Gemini."
        FakeCloudMode.LIMIT -> "Test build: the cloud acts as if its daily limit is used up."
        FakeCloudMode.BUSY -> "Test build: the cloud acts as if it is busy."
    }
}
