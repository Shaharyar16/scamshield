package com.scamshield.app.check

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.scamshield.app.ScamShieldApp
import com.scamshield.app.debugtools.DebugTools

/** Hosts the pure [CheckController] for the activity. The check lives in memory only; nothing is written to disk. */
class CheckViewModel(app: Application) : AndroidViewModel(app) {
    private val ss = app as ScamShieldApp

    val controller = CheckController(
        adapters = ss.adapters,
        env = ss.environment,
        settings = ss.settings,
        scope = viewModelScope,
        fakeCloudNote = DebugTools.fakeCloudNote(app),
    )

    fun refreshDebugNote() = controller.setFakeCloudNote(DebugTools.fakeCloudNote(getApplication()))
}
