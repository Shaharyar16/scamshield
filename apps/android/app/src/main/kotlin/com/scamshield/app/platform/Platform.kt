package com.scamshield.app.platform

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.provider.Settings
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import com.scamshield.core.UiLang
import androidx.datastore.preferences.preferencesDataStore
import com.google.firebase.ai.OnDeviceModelStatus
import com.scamshield.app.ai.FirebaseModels
import com.scamshield.app.check.DeviceEnvironment
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.check.SettingsStore
import com.scamshield.app.onboarding.OnboardingStore
import com.scamshield.app.community.WaveDismissStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.map

private val Context.settingsDataStore: DataStore<Preferences> by preferencesDataStore(name = "settings")

/**
 * User settings in DataStore. Only switches; no message text is ever stored.
 * "Check incoming text messages" and "Check message notifications" stay in SharedPreferences (SmsSettings,
 * NotifSettings): the SMS receiver and the notification listener read them synchronously.
 */
class DataStoreSettings(private val store: DataStore<Preferences>) : SettingsStore, OnboardingStore, WaveDismissStore {
    constructor(context: Context) : this(context.applicationContext.settingsDataStore)

    private val askKey = booleanPreferencesKey("ask_before_cloud")
    private val largeTextKey = booleanPreferencesKey("large_text")
    private val shareReportsKey = booleanPreferencesKey("share_reports")
    private val onboardingDoneKey = booleanPreferencesKey("onboarding_done")
    private val uiLangKey = stringPreferencesKey("ui_lang")
    private val scamWaveHiddenKey = stringPreferencesKey("scam_wave_hidden")

    override val askBeforeCloud: Flow<Boolean?> = store.data.map { it[askKey] }

    /** "Larger text": the app's type at 1.2x on top of the phone's own font size. Default off. */
    val largeText: Flow<Boolean> = store.data.map { it[largeTextKey] ?: false }

    /** "Share masked scam reports with the community" (used by the report flow). Default off (QA7-P2-08): an opt-in, like the other "ask first" defaults. */
    val shareReports: Flow<Boolean> = store.data.map { it[shareReportsKey] ?: false }

    /** First-run onboarding finished or skipped (7g). Default false: shown on the first normal launch. */
    override val onboardingDone: Flow<Boolean> = store.data.map { it[onboardingDoneKey] ?: false }

    /** The UI language (Phase 9.1): "en" (default) or "ur". Unknown or unset values are English. */
    val uiLang: Flow<UiLang> = store.data.map { UiLang.of(it[uiLangKey]) ?: UiLang.DEFAULT }

    /** "Hide this for a week" (9.4): the scam-wave dismiss key (category + local week), never anything about messages. */
    override val scamWaveHidden: Flow<String?> = store.data.map { it[scamWaveHiddenKey] }

    override suspend fun setScamWaveHidden(key: String) {
        store.edit { it[scamWaveHiddenKey] = key }
    }

    suspend fun setUiLang(value: UiLang) {
        store.edit { it[uiLangKey] = value.wire }
    }

    override suspend fun setOnboardingDone(value: Boolean) {
        store.edit { it[onboardingDoneKey] = value }
    }

    override suspend fun setAskBeforeCloud(value: Boolean) {
        store.edit { it[askKey] = value }
    }

    suspend fun setLargeText(value: Boolean) {
        store.edit { it[largeTextKey] = value }
    }

    suspend fun setShareReports(value: Boolean) {
        store.edit { it[shareReportsKey] = value }
    }
}

/** Nano status from the ONLY_ON_DEVICE model's OnDeviceExtension, and connectivity from ConnectivityManager. */
class AndroidEnvironment(context: Context, private val models: FirebaseModels) : DeviceEnvironment {
    private val cm = context.applicationContext.getSystemService(ConnectivityManager::class.java)
    private val _online = MutableStateFlow(currentlyOnline())
    override val online: StateFlow<Boolean> = _online.asStateFlow()

    init {
        cm?.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) { _online.value = true }
            override fun onLost(network: Network) { _online.value = currentlyOnline() }
            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                _online.value = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            }
        })
    }

    private fun currentlyOnline(): Boolean {
        val caps = cm?.activeNetwork?.let { cm.getNetworkCapabilities(it) } ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    override suspend fun nanoStatus(): NanoStatus = when (models.modelStatus()) {
        OnDeviceModelStatus.AVAILABLE -> NanoStatus.AVAILABLE
        OnDeviceModelStatus.DOWNLOADABLE -> NanoStatus.DOWNLOADABLE
        OnDeviceModelStatus.DOWNLOADING -> NanoStatus.DOWNLOADING
        else -> NanoStatus.UNAVAILABLE
    }
}

/** System "Remove animations" (Settings > Accessibility) sets the animator duration scale to 0. */
fun animationsOff(context: Context): Boolean =
    Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
