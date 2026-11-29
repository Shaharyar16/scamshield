package com.scamshield.app

import android.app.Application
import android.util.Log
import com.scamshield.app.check.ErrorLog
import com.google.firebase.FirebaseApp
import com.scamshield.app.ai.FirebaseModels
import com.scamshield.app.community.FirebaseSession
import com.scamshield.app.community.FirestoreCommunitySource
import com.scamshield.app.community.FirestoreReportWriter
import com.scamshield.app.community.PrefsReportedHashes
import com.scamshield.app.debugtools.DebugTools
import com.scamshield.app.family.FamilyAlertSender
import com.scamshield.app.family.FirestoreFamilyBackend
import com.scamshield.app.family.PrefsFamilyStore
import com.scamshield.app.platform.AndroidEnvironment
import com.scamshield.app.platform.DataStoreSettings
import com.scamshield.app.history.HistoryDatabase
import com.scamshield.app.history.HistoryRepository
import com.scamshield.app.remote.RemoteConfigSource
import com.scamshield.core.ModelAdapters
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import com.scamshield.app.i18n.AppLang
import com.scamshield.core.UiLang

class ScamShieldApp : Application() {
    /** Process-wide work that must outlive a screen (family alert writes from the SMS receiver, Remote Config). */
    val appScope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    /** Remote Config: in-app defaults = remoteconfig.template.json; fetched and activated at launch. */
    val remoteConfig: RemoteConfigSource by lazy { RemoteConfigSource(appScope, minFetchSeconds = if (BuildConfig.DEBUG) 60 else 3600) }

    /** Firebase AI Logic adapters for core. Models are created lazily on first use; nothing is called at start-up. */
    val models: FirebaseModels by lazy {
        FirebaseModels(fastModel = { remoteConfig.snapshot.value.values.cloudModelFast }, deepModel = { remoteConfig.snapshot.value.values.cloudModelDeep })
    }

    /** What the check screen uses. Debug builds wrap the cloud side in a fake (DebugTools); release builds use [models]. */
    val adapters: ModelAdapters by lazy { DebugTools.adapters(this, models) }

    val environment: AndroidEnvironment by lazy { AndroidEnvironment(this, models) }
    val settings: DataStoreSettings by lazy { DataStoreSettings(this) }

    /** Past checks, masked, on this phone only (Room). Opened on first use. */
    val history: HistoryRepository by lazy { HistoryRepository(HistoryDatabase.open(this).dao()) }

    /** Anonymous Auth, signed in on the first Firestore write that needs a uid. */
    val session: FirebaseSession by lazy { FirebaseSession() }
    val communitySource by lazy { FirestoreCommunitySource() }
    val reportWriter by lazy { FirestoreReportWriter(session) }
    val reportedHashes by lazy { PrefsReportedHashes(this) }

    val familyStore by lazy { PrefsFamilyStore(this) }
    val familyBackend by lazy { FirestoreFamilyBackend(session) { environment.online.value } }

    /** Masked family alerts (paused or not linked = nothing). Used by the check screen, the SMS receiver and the listener. */
    val familyAlerts: FamilyAlertSender by lazy { FamilyAlertSender(familyStore, familyBackend, appScope) }

    override fun onCreate() {
        super.onCreate()
        // Debug builds log every caught error (no silent failures while testing). Release builds log nothing.
        if (BuildConfig.DEBUG) ErrorLog.sink = { tag, msg, e -> Log.w(tag, msg, e) }
        // google-services.json is applied by the plugin; FirebaseInitProvider usually initialises the default app already.
        val app = FirebaseApp.initializeApp(this) ?: FirebaseApp.getInstance()
        AppCheckSetup.install(this, app)
        // UI language (Phase 9.1): read once before the first frame or notification, so neither flashes English, then
        // follow later changes (the switch also sets it directly, for an instant switch).
        AppLang.set(runCatching { runBlocking { settings.uiLang.first() } }.getOrDefault(UiLang.DEFAULT))
        appScope.launch { settings.uiLang.collect { AppLang.set(it) } }
    }
}
