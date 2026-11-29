package com.scamshield.app

import android.app.Application
import android.util.Log
import com.scamshield.app.check.ErrorLog
import com.google.firebase.FirebaseApp
import com.scamshield.app.ai.FirebaseModels
import com.scamshield.app.debugtools.DebugTools
import com.scamshield.app.platform.AndroidEnvironment
import com.scamshield.app.platform.DataStoreSettings
import com.scamshield.app.history.HistoryDatabase
import com.scamshield.app.history.HistoryRepository
import com.scamshield.core.ModelAdapters

class ScamShieldApp : Application() {
    /** Firebase AI Logic adapters for core. Models are created lazily on first use; nothing is called at start-up. */
    val models: FirebaseModels by lazy { FirebaseModels() }

    /** What the check screen uses. Debug builds wrap the cloud side in a fake (DebugTools); release builds use [models]. */
    val adapters: ModelAdapters by lazy { DebugTools.adapters(this, models) }

    val environment: AndroidEnvironment by lazy { AndroidEnvironment(this, models) }
    val settings: DataStoreSettings by lazy { DataStoreSettings(this) }

    /** Past checks, masked, on this phone only (Room). Opened on first use. */
    val history: HistoryRepository by lazy { HistoryRepository(HistoryDatabase.open(this).dao()) }

    override fun onCreate() {
        super.onCreate()
        // Debug builds log every caught error (no silent failures while testing). Release builds log nothing.
        if (BuildConfig.DEBUG) ErrorLog.sink = { tag, msg, e -> Log.w(tag, msg, e) }
        // google-services.json is applied by the plugin; FirebaseInitProvider usually initialises the default app already.
        val app = FirebaseApp.initializeApp(this) ?: FirebaseApp.getInstance()
        AppCheckSetup.install(this, app)
    }
}
