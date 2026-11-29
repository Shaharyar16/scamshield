package com.scamshield.app.check

import android.app.Application
import android.graphics.Bitmap
import android.net.Uri
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.scamshield.app.ScamShieldApp
import com.scamshield.app.debugtools.DebugTools
import com.scamshield.app.shot.ImageLoading
import com.scamshield.app.shot.MlKitTextReader
import com.scamshield.app.shot.ScreenshotController
import com.scamshield.app.shot.ShotPhase
import com.scamshield.app.notif.NotifSettingUi
import com.scamshield.app.notif.NotifSettings
import com.scamshield.app.sms.SmsSettingUi
import com.scamshield.app.sms.SmsSettings
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Hosts the pure [CheckController] and [ScreenshotController] for the activity. Checks live in memory only;
 * nothing is written to disk (the screenshot is a Bitmap in memory, dropped when the user moves on).
 */
class CheckViewModel(app: Application) : AndroidViewModel(app) {
    private val ss = app as ScamShieldApp

    val controller = CheckController(
        adapters = ss.adapters,
        env = ss.environment,
        settings = ss.settings,
        scope = viewModelScope,
        fakeCloudNote = DebugTools.fakeCloudNote(app),
    )

    private val reader = MlKitTextReader()

    /** The picture goes only to the ONLY_ON_DEVICE image adapter (never faked, never cloud) or to ML Kit on the phone. */
    val screenshot = ScreenshotController(ss.models, reader, ss.environment, viewModelScope, onText = controller::useScreenshotText)

    private val _thumbnail = MutableStateFlow<ImageBitmap?>(null)
    val thumbnail: StateFlow<ImageBitmap?> = _thumbnail.asStateFlow()

    private val _sms = MutableStateFlow(SmsSettingUi())
    val sms: StateFlow<SmsSettingUi> = _sms.asStateFlow()

    private val _notif = MutableStateFlow(NotifSettingUi())
    val notif: StateFlow<NotifSettingUi> = _notif.asStateFlow()

    init {
        refreshSms()
        refreshNotif()
        // Drop the picture once neither the screenshot screen nor its words are on screen.
        viewModelScope.launch {
            combine(screenshot.state, controller.state) { shot, s -> shot.phase == ShotPhase.IDLE && !s.fromScreenshot }
                .collect { gone -> if (gone) _thumbnail.value = null }
        }
    }

    fun refreshDebugNote() = controller.setFakeCloudNote(DebugTools.fakeCloudNote(getApplication()))

    /** A picture shared in (or picked): decode it small, off the main thread, then check it. */
    fun openImage(uri: Uri) {
        screenshot.preparing()
        viewModelScope.launch {
            val bmp: Bitmap? = withContext(Dispatchers.IO) { ImageLoading.decode(getApplication<Application>().contentResolver, uri) }
            if (bmp == null) {
                screenshot.badImage()
                return@launch
            }
            _thumbnail.value = bmp.asImageBitmap()
            screenshot.start(bmp)
        }
    }

    // ---- "Check incoming text messages" ----

    fun refreshSms() {
        val ctx = getApplication<Application>()
        val stats = SmsSettings.stats(ctx)
        _sms.update {
            it.copy(
                available = SmsSettings.hasTelephony(ctx),
                on = SmsSettings.isEnabled(ctx) && SmsSettings.permissionsGranted(ctx),
                checkedToday = stats.checkedToday,
                warnedToday = stats.warnedToday,
            )
        }
    }

    /** Returns true when the caller should show the explanation (permissions are still missing). */
    fun smsToggle(value: Boolean): Boolean {
        val ctx = getApplication<Application>()
        if (!value) {
            SmsSettings.setEnabled(ctx, false)
            _sms.update { it.copy(explaining = false, denied = false) }
            refreshSms()
            return false
        }
        if (SmsSettings.permissionsGranted(ctx)) {
            SmsSettings.setEnabled(ctx, true)
            _sms.update { it.copy(explaining = false, denied = false) }
            refreshSms()
            return false
        }
        _sms.update { it.copy(explaining = true, denied = false) }
        return true
    }

    fun smsNotNow() = _sms.update { it.copy(explaining = false) }

    /** The system dialog answered. On only when everything was granted; otherwise it stays off. */
    fun smsPermissionResult(granted: Boolean) {
        val ctx = getApplication<Application>()
        SmsSettings.setEnabled(ctx, granted)
        _sms.update { it.copy(explaining = false, denied = !granted) }
        refreshSms()
    }

    // ---- "Check message notifications" (7e) ----

    /** The real state: on only when the user turned it on AND the phone gives ScamShield notification access. */
    fun refreshNotif() {
        val ctx = getApplication<Application>()
        val enabled = NotifSettings.isEnabled(ctx)
        val access = NotifSettings.hasAccess(ctx)
        val stats = NotifSettings.stats(ctx)
        _notif.update {
            it.copy(
                on = enabled && access,
                accessMissing = enabled && !access && !it.explaining,
                cannotWarn = !NotifSettings.canWarn(ctx),
                accessLeftOn = !enabled && access && !it.explaining,
                checkedToday = stats.checkedToday,
                warnedToday = stats.warnedToday,
            )
        }
    }

    /** Off: stop at once. On: straight on if access is already there; otherwise explain first. */
    fun notifToggle(value: Boolean) {
        val ctx = getApplication<Application>()
        if (!value) {
            NotifSettings.setEnabled(ctx, false)
            _notif.update { it.copy(explaining = false) }
        } else if (NotifSettings.hasAccess(ctx) && !NotifSettings.needsPostPermission(ctx)) {
            NotifSettings.setEnabled(ctx, true)
            _notif.update { it.copy(explaining = false) }
        } else {
            _notif.update { it.copy(explaining = true) }
        }
        refreshNotif()
    }

    fun notifNotNow() {
        _notif.update { it.copy(explaining = false) }
        refreshNotif()
    }

    /** "Open notification access": the user agreed after reading the explanation. */
    fun notifContinue() {
        NotifSettings.setEnabled(getApplication(), true)
        _notif.update { it.copy(explaining = false) }
        refreshNotif()
    }

    override fun onCleared() {
        reader.close()
        super.onCleared()
    }
}
