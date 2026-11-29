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
import com.scamshield.app.platform.Edition
import com.google.firebase.ai.DownloadStatus
import com.scamshield.app.BuildConfig
import com.scamshield.app.ai.FirebaseModels
import com.scamshield.app.history.HistoryFilter
import com.scamshield.app.history.buildScreenshotRecord
import com.scamshield.app.ui.HistoryUi
import com.scamshield.app.ui.NanoDownloadUi
import com.scamshield.app.ui.NavState
import com.scamshield.app.ui.PrefsUi
import com.scamshield.app.ui.Tab
import com.scamshield.core.PROMPT_VERSION
import com.scamshield.app.community.BoardCopy
import com.scamshield.app.community.CommunityController
import com.scamshield.app.community.ReportFlow
import com.scamshield.app.community.ReportSource
import com.scamshield.app.family.FamilyController
import com.scamshield.app.onboarding.OnboardingController
import com.scamshield.app.history.originValue
import com.scamshield.app.history.verdictValue
import com.scamshield.app.remote.RemoteSnapshot
import com.scamshield.app.remote.toCheckConfig
import com.scamshield.core.screenshotStamp
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Hosts the pure [CheckController] and [ScreenshotController] for the activity, the tabs, History, and the Privacy
 * switches. A check's raw text lives in memory only; History keeps a masked copy (see buildRecord). The screenshot is
 * a Bitmap in memory, dropped when the user moves on, and never kept.
 */
class CheckViewModel(app: Application) : AndroidViewModel(app) {
    private val ss = app as ScamShieldApp

    val controller = CheckController(
        adapters = ss.adapters,
        env = ss.environment,
        settings = ss.settings,
        scope = viewModelScope,
        fakeCloudNote = DebugTools.fakeCloudNote(app),
        history = ss.history,
        cloudModel = { ss.remoteConfig.snapshot.value.values.cloudModelFast },
        onScamCaught = { ss.familyAlerts.onScam(it) },
    )

    // ---- Remote Config, Scams this week, the report flow, the family circle (7f part 2) ----

    val remote: StateFlow<RemoteSnapshot> = ss.remoteConfig.snapshot

    val board = CommunityController(ss.communitySource, viewModelScope, ss.environment.online)

    /** "Going around this week" (9.4): Remote Config + the board's masked reports. Hidden for a week via DataStore. */
    val wave = com.scamshield.app.community.ScamWaveController(ss.communitySource, ss.settings, viewModelScope)

    /** "See scams this week" on the banner. */
    fun waveSeeBoard() = openCommunity()

    /** "Hide this for a week". */
    fun waveHide() = wave.hide()

    private var shareReportsNow = false
    val report = ReportFlow(
        writer = ss.reportWriter, hashes = ss.reportedHashes, scope = viewModelScope,
        online = { ss.environment.online.value }, shareReports = { shareReportsNow },
        communityEnabled = { remote.value.values.communityEnabled },
    )

    val family = FamilyController(ss.familyStore, ss.familyBackend, viewModelScope)

    // ---- First-run onboarding (7g) ----

    /** Shown on the first normal launch; a warning tap or a share bypasses it (see MainActivity) without finishing it. */
    val onboarding = OnboardingController(
        ss.settings, viewModelScope, hasTelephony = { SmsSettings.hasTelephony(app) }, incomingChecks = Edition.incomingChecks,
    )

    /** "Skip for now" and "Check a message": saved as done, then the Check tab. */
    fun finishOnboarding() {
        onboarding.finish()
        goCheck()
    }

    /** "Report a scam" on the board: check the message first, then the preview opens by itself (like the web's ?report=1). */
    private var reportAfterCheck = false

    private val reader = MlKitTextReader()

    /** The picture goes only to the ONLY_ON_DEVICE image adapter (never faked, never cloud) or to ML Kit on the phone. */
    val screenshot = ScreenshotController(ss.models, reader, ss.environment, viewModelScope, onText = controller::useScreenshotText)

    private val _thumbnail = MutableStateFlow<ImageBitmap?>(null)
    val thumbnail: StateFlow<ImageBitmap?> = _thumbnail.asStateFlow()

    private val _sms = MutableStateFlow(SmsSettingUi())
    val sms: StateFlow<SmsSettingUi> = _sms.asStateFlow()

    private val _notif = MutableStateFlow(NotifSettingUi())
    val notif: StateFlow<NotifSettingUi> = _notif.asStateFlow()

    // ---- Navigation, History, Privacy (7f) ----

    private val _nav = MutableStateFlow(NavState())
    val nav: StateFlow<NavState> = _nav.asStateFlow()

    /** Filters, the "Show filters" state and the "deleted" note: kept while the user moves between tabs. */
    private val _historyView = MutableStateFlow(HistoryUi())

    val history: StateFlow<HistoryUi> = combine(ss.history.records, _historyView) { rows, v -> v.copy(records = rows, loaded = true) }
        .stateIn(viewModelScope, SharingStarted.Eagerly, HistoryUi(loaded = false))

    private val _download = MutableStateFlow(NanoDownloadUi())
    private var downloadJob: Job? = null

    val prefs: StateFlow<PrefsUi> = combine(ss.settings.largeText, ss.settings.shareReports, _download, ss.settings.uiLang) { large, share, d, lang ->
        PrefsUi(largeText = large, shareReports = share, download = d, appVersion = BuildConfig.VERSION_NAME, lang = lang)
    }.stateIn(viewModelScope, SharingStarted.Eagerly, PrefsUi(appVersion = BuildConfig.VERSION_NAME))

    fun selectTab(tab: Tab) {
        if (_nav.value.community) board.stop()
        if (tab != Tab.HISTORY) dismissUndo()
        _nav.update { NavState(tab = tab) }
    }

    fun openCommunity() {
        _nav.update { it.copy(tab = Tab.MORE, community = true, hood = false, family = false) }
        board.open()
    }

    fun closeCommunity() {
        board.stop()
        _nav.update { it.copy(community = false) }
    }

    fun openFamily() = _nav.update { it.copy(tab = Tab.MORE, family = true, hood = false, community = false) }
    fun closeFamily() = _nav.update { it.copy(family = false) }

    /** "Report this scam" on the check slip: masked on the phone from the text still in memory. */
    fun reportCurrent() {
        val s = controller.state.value
        val r = s.result ?: return
        if (r.verdict == com.scamshield.core.Verdict.SAFE) return
        report.open(ReportSource.Live(s.text, s.names, s.hidden, r.category, r.language, s.origin))
    }

    /** "Report this scam" on a past check: its masked text (History never kept the raw message). */
    fun reportRecord(id: String) {
        val rec = history.value.records.firstOrNull { it.id == id } ?: return
        if (rec.verdictValue == com.scamshield.core.Verdict.SAFE || rec.maskedText.isBlank()) return
        report.open(ReportSource.Past(rec.id, rec.maskedText, com.scamshield.core.ScamCategory.of(rec.category) ?: com.scamshield.core.ScamCategory.OTHER, rec.originValue))
    }

    /** "Report a scam" on the board: go to Check; the preview opens after the next non-safe result. */
    fun reportFromBoard() {
        board.stop()
        selectTab(Tab.CHECK)
        controller.checkAnother()
        controller.showNotice(BoardCopy.REPORT_HINT)
        reportAfterCheck = true
    }

    fun reportOpenPrivacy() {
        report.close()
        selectTab(Tab.PRIVACY)
    }

    fun reportSeeBoard() {
        report.close()
        openCommunity()
    }

    /** Share, SMS and notification taps land on Check, whatever tab was open. */
    fun goCheck() = selectTab(Tab.CHECK)

    fun openRecord(id: String) = _nav.update { it.copy(tab = Tab.HISTORY, recordId = id) }
    fun closeRecord() = _nav.update { it.copy(recordId = null) }
    fun openHood() = _nav.update { it.copy(tab = Tab.MORE, hood = true) }
    fun closeHood() = _nav.update { it.copy(hood = false) }

    private val undo = com.scamshield.app.history.DeleteWithUndo(delete = { ss.history.delete(it) }, restore = { ss.history.save(it) })

    /** One row: deleted at once, with "Check deleted. Undo" on the list (QA7-P2-03). */
    fun deleteRecord(id: String) {
        val rec = history.value.records.firstOrNull { it.id == id }
        if (rec != null) undo.delete(rec) else ss.history.delete(id)
        closeRecord()
        _historyView.update { it.copy(undoDeleted = rec != null) }
    }

    fun undoDelete() {
        undo.undo()
        _historyView.update { it.copy(undoDeleted = false) }
    }

    fun dismissUndo() {
        undo.dismiss()
        _historyView.update { it.copy(undoDeleted = false) }
    }

    fun askDeleteAll() {
        if (history.value.records.isNotEmpty()) _nav.update { it.copy(confirmDeleteAll = true) }
    }

    fun cancelDeleteAll() = _nav.update { it.copy(confirmDeleteAll = false) }

    fun confirmDeleteAll() {
        undo.dismiss()
        ss.history.deleteAll()
        _nav.update { it.copy(confirmDeleteAll = false, recordId = null) }
        _historyView.update { HistoryUi(deleted = true) }
    }

    fun setHistoryFilter(f: HistoryFilter) = _historyView.update { it.copy(filter = f, deleted = false) }
    fun toggleFilters() = _historyView.update { it.copy(filtersOpen = !it.filtersOpen) }

    fun setLargeText(value: Boolean) { viewModelScope.launch { ss.settings.setLargeText(value) } }

    /** English / اردو: applied at once (the whole UI recomposes, right to left for Urdu), then saved. */
    fun setLanguage(lang: com.scamshield.core.UiLang) {
        com.scamshield.app.i18n.AppLang.set(lang)
        viewModelScope.launch { ss.settings.setUiLang(lang) }
    }
    fun setShareReports(value: Boolean) { viewModelScope.launch { ss.settings.setShareReports(value) } }

    /**
     * "Download Gemini Nano": only offered when AICore says DOWNLOADABLE. AICore owns the model (one per phone, shared
     * by all apps); this only asks for it and shows the progress. No user data is involved.
     */
    fun downloadNano() {
        if (_download.value.running) return
        val flow = ss.models.downloadNano()
        if (flow == null) {
            _download.value = NanoDownloadUi(failed = true)
            return
        }
        downloadJob = viewModelScope.launch {
            _download.value = NanoDownloadUi(running = true)
            try {
                flow.collect { st ->
                    when (st) {
                        is DownloadStatus.DownloadStarted -> _download.update { it.copy(bytesTotal = st.bytesToDownload) }
                        is DownloadStatus.DownloadInProgress -> _download.update { it.copy(bytesDone = st.totalBytesDownloaded) }
                        is DownloadStatus.DownloadCompleted -> _download.value = NanoDownloadUi()
                        is DownloadStatus.DownloadFailed -> {
                            ErrorLog.w("ScamShield.Nano", "Gemini Nano download failed", st.exception)
                            _download.value = NanoDownloadUi(failed = true)
                        }
                        else -> Unit
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                ErrorLog.w("ScamShield.Nano", "Gemini Nano download failed", e)
                _download.value = NanoDownloadUi(failed = true)
            } finally {
                _download.update { it.copy(running = false) }
                controller.refreshNano()
            }
        }
    }

    init {
        onboarding.load()
        refreshSms()
        refreshNotif()
        viewModelScope.launch { ss.settings.shareReports.collect { shareReportsNow = it } }
        viewModelScope.launch {
            ss.environment.online.collect {
                report.setOnline(it)
                if (it) wave.retryIfFailed()
            }
        }
        // Remote Config changes apply from the next check on, without a release.
        viewModelScope.launch {
            remote.collect { snap ->
                controller.applyConfig(snap.values.toCheckConfig(controller.currentConfig))
                board.setEnabled(snap.values.communityEnabled)
                wave.setConfig(snap.values.scamWave, snap.values.communityEnabled)
                controller.setCommunityEnabled(snap.values.communityEnabled)
                if (!snap.values.communityEnabled) report.close()
            }
        }
        viewModelScope.launch {
            controller.state.collect { s ->
                val r = s.result
                if (!reportAfterCheck || s.phase != Phase.RESULT || r == null || s.consent != null) return@collect
                reportAfterCheck = false
                if (r.verdict != com.scamshield.core.Verdict.SAFE) reportCurrent()
            }
        }
        // A Gemini Nano screenshot check is a check too: keep its masked findings (never the picture) in History.
        viewModelScope.launch {
            screenshot.state.map { it.result }.distinctUntilChanged().collect { r ->
                if (r == null) return@collect
                val record = runCatching {
                    buildScreenshotRecord(
                        UUID.randomUUID().toString(), System.currentTimeMillis(), r, screenshotStamp(r.editSignal).small,
                        controller.state.value.nano, FirebaseModels.CLOUD_MODEL, PROMPT_VERSION,
                    )
                }.onFailure { ErrorLog.w("ScamShield.History", "Screenshot row not built", it) }.getOrNull()
                if (record != null) ss.history.save(record)
            }
        }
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
                available = Edition.incomingChecks && SmsSettings.hasTelephony(ctx),
                on = SmsSettings.isEnabled(ctx) && SmsSettings.permissionsGranted(ctx),
                checkedToday = stats.checkedToday,
                warnedToday = stats.warnedToday,
            )
        }
    }

    /** Returns true when the caller should show the explanation (permissions are still missing). */
    fun smsToggle(value: Boolean): Boolean {
        if (!Edition.incomingChecks) return false // lite: no RECEIVE_SMS to ask for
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
        if (!Edition.incomingChecks) return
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
                available = Edition.incomingChecks,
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
        if (!Edition.incomingChecks) return // lite: no notification listener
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
        if (!Edition.incomingChecks) return
        NotifSettings.setEnabled(getApplication(), true)
        _notif.update { it.copy(explaining = false) }
        refreshNotif()
    }

    override fun onCleared() {
        reader.close()
        super.onCleared()
    }
}
