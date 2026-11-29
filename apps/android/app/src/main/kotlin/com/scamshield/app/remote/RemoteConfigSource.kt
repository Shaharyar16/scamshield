package com.scamshield.app.remote

import com.google.android.gms.tasks.Task
import com.google.firebase.remoteconfig.ConfigUpdate
import com.google.firebase.remoteconfig.ConfigUpdateListener
import com.google.firebase.remoteconfig.FirebaseRemoteConfig
import com.google.firebase.remoteconfig.FirebaseRemoteConfigException
import com.google.firebase.remoteconfig.FirebaseRemoteConfigFetchThrottledException
import com.google.firebase.remoteconfig.FirebaseRemoteConfigSettings
import com.scamshield.app.check.ErrorLog
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

private const val TAG = "ScamShield.RC"

/** Await a Play services Task without an extra dependency. */
suspend fun <T> Task<T>.awaitTask(): T = suspendCancellableCoroutine { cont ->
    addOnCompleteListener { t ->
        if (t.isSuccessful) {
            @Suppress("UNCHECKED_CAST")
            cont.resume(t.result as T)
        } else {
            cont.resumeWithException(t.exception ?: IllegalStateException("Task failed"))
        }
    }
}

/**
 * Firebase Remote Config on Android (API checked with javap on firebase-config 24.0.1, BoM 35.2.0): in-app defaults
 * = remoteconfig.template.json ([REMOTE_DEFAULTS]); fetchAndActivate() once at launch; the real-time listener
 * activates later changes. Values only come down. Checks use the defaults until the first fetch lands.
 */
class RemoteConfigSource(private val scope: CoroutineScope, private val minFetchSeconds: Long) {
    private val _snapshot = MutableStateFlow(RemoteSnapshot())
    val snapshot: StateFlow<RemoteSnapshot> = _snapshot.asStateFlow()
    private var started = false
    private var realtime = false

    private val rc: FirebaseRemoteConfig by lazy { FirebaseRemoteConfig.getInstance() }

    fun start() {
        if (started) return
        started = true
        scope.launch {
            try {
                rc.setConfigSettingsAsync(FirebaseRemoteConfigSettings.Builder().setMinimumFetchIntervalInSeconds(minFetchSeconds).setFetchTimeoutInSeconds(10).build()).awaitTask()
                rc.setDefaultsAsync(HashMap<String, Any>(REMOTE_DEFAULTS)).awaitTask()
                publish(RcStatus.FETCHING)
                rc.fetchAndActivate().awaitTask()
                publish(RcStatus.SUCCESS)
            } catch (e: FirebaseRemoteConfigFetchThrottledException) {
                ErrorLog.w(TAG, "Remote Config fetch throttled", e)
                publish(RcStatus.THROTTLE)
            } catch (e: Exception) {
                ErrorLog.w(TAG, "Remote Config fetch failed; using the last values or the defaults", e)
                runCatching { publish(RcStatus.FAILURE) }
            }
            listen()
        }
    }

    private fun listen() {
        runCatching {
            rc.addOnConfigUpdateListener(object : ConfigUpdateListener {
                override fun onUpdate(configUpdate: ConfigUpdate) {
                    rc.activate().addOnCompleteListener { publish(RcStatus.SUCCESS) }
                }
                override fun onError(error: FirebaseRemoteConfigException) {
                    ErrorLog.w(TAG, "Remote Config real-time listener error", error)
                }
            })
            realtime = true
            publish(_snapshot.value.status)
        }.onFailure { ErrorLog.w(TAG, "No real-time Remote Config", it) }
    }

    private fun publish(status: RcStatus) {
        val raw = REMOTE_KEYS.associateWith { rc.getValue(it).asString() }
        val sources = REMOTE_KEYS.associateWith {
            when (rc.getValue(it).source) {
                FirebaseRemoteConfig.VALUE_SOURCE_REMOTE -> RcSource.REMOTE
                FirebaseRemoteConfig.VALUE_SOURCE_DEFAULT -> RcSource.DEFAULT
                else -> RcSource.STATIC
            }
        }
        val fetched = rc.info.fetchTimeMillis.takeIf { it > 0 }
        _snapshot.value = snapshotOf(raw, sources, status, fetched, realtime)
    }
}
