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
import androidx.datastore.preferences.preferencesDataStore
import com.google.firebase.ai.OnDeviceModelStatus
import com.scamshield.app.ai.FirebaseModels
import com.scamshield.app.check.DeviceEnvironment
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.check.SettingsStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.map

private val Context.settingsDataStore: DataStore<Preferences> by preferencesDataStore(name = "settings")

/** User settings in DataStore. Only switches; no message text is ever stored. */
class DataStoreSettings(context: Context) : SettingsStore {
    private val store = context.applicationContext.settingsDataStore
    private val askKey = booleanPreferencesKey("ask_before_cloud")

    override val askBeforeCloud: Flow<Boolean?> = store.data.map { it[askKey] }

    override suspend fun setAskBeforeCloud(value: Boolean) {
        store.edit { it[askKey] = value }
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
