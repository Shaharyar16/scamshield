package com.scamshield.app.debugtools

import android.content.Context
import android.content.Intent
import com.scamshield.core.ModelAdapters

/** Release builds: no fake cloud, ever. Every cloud call is real (and masked by core). */
@Suppress("UNUSED_PARAMETER")
object DebugTools {
    fun adapters(context: Context, real: ModelAdapters): ModelAdapters = real
    fun onIntent(context: Context, intent: Intent?) = Unit
    fun fakeCloudNote(context: Context): String? = null
    /** Release builds can't reset onboarding from an intent. */
    fun resetOnboarding(intent: Intent?): Boolean = false
    /** Release builds follow Remote Config only. */
    fun waveCategory(intent: Intent?): String? = null
}
