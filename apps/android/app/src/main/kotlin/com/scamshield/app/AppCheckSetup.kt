package com.scamshield.app

import android.content.Context
import android.content.pm.ApplicationInfo
import android.util.Log
import com.google.firebase.Firebase
import com.google.firebase.FirebaseApp
import com.google.firebase.appcheck.appCheck
import com.google.firebase.appcheck.debug.DebugAppCheckProviderFactory

/**
 * App Check for sideloaded and emulator builds: the debug provider with a pre-registered token, so a fresh
 * install works without anyone copying a token from logcat (Play Integrity needs a Play Store install).
 *
 * How firebase-appcheck-debug 20.1.0 resolves its secret (verified with javap on
 * com.google.firebase.appcheck.debug.internal.DebugAppCheckProvider / StorageHelper), first match wins:
 *   1. an InternalDebugSecretProvider component (none registered here);
 *   2. the string resource `firebase_app_check_debug_token`, only when the app is debuggable
 *      (FLAG_DEBUGGABLE; a release build logs a security warning and ignores it);
 *   3. SharedPreferences "com.google.firebase.appcheck.debug.store.<FirebaseApp.persistenceKey>",
 *      key "com.google.firebase.appcheck.debug.DEBUG_SECRET";
 *   4. a random UUID, saved to (3) and printed to logcat for manual registration.
 * The debug build sets (2) with resValue from the gitignored appcheck-debug.properties. The same token is also
 * pre-seeded into (3) before the factory is installed. (3) is read whether or not the app is debuggable, so the
 * non-debuggable "judge" sideload build (7i) gets its registered token this way. Plain release builds have an empty
 * token: nothing is seeded and the SDK falls back to (4).
 */
object AppCheckSetup {
    private const val TAG = "AppCheckSetup"
    private const val PREFS_TEMPLATE = "com.google.firebase.appcheck.debug.store.%s"
    private const val DEBUG_SECRET_KEY = "com.google.firebase.appcheck.debug.DEBUG_SECRET"

    fun install(context: Context, app: FirebaseApp) {
        val debuggable = (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
        val token = BuildConfig.APPCHECK_DEBUG_TOKEN
        if (token.isNotEmpty()) {
            val prefs = context.getSharedPreferences(PREFS_TEMPLATE.format(app.persistenceKey), Context.MODE_PRIVATE)
            if (prefs.getString(DEBUG_SECRET_KEY, null) != token) prefs.edit().putString(DEBUG_SECRET_KEY, token).apply()
            Log.i(TAG, "App Check: using the registered debug token from the build") // never log the token itself
        } else if (debuggable) {
            Log.w(TAG, "App Check: no APPCHECK_DEBUG_TOKEN configured; the SDK will print a new debug token to register")
        }
        Firebase.appCheck.installAppCheckProviderFactory(DebugAppCheckProviderFactory.getInstance())
    }
}
