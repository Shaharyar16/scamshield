package com.scamshield.app.sample

import android.content.Context

/** The next sample's position, so the rotation continues after the app is closed (SharedPreferences `scamshield_sample`). */
class PrefsSampleIndexStore(context: Context) : SampleIndexStore {
    private val prefs = context.applicationContext.getSharedPreferences("scamshield_sample", Context.MODE_PRIVATE)
    override fun get(): Int = prefs.getInt(KEY, 0)
    override fun set(value: Int) { prefs.edit().putInt(KEY, value).apply() }

    private companion object { const val KEY = "next" }
}
