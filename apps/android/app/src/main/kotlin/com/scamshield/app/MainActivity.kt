package com.scamshield.app

import androidx.compose.runtime.CompositionLocalProvider
import com.scamshield.app.read.AndroidSpeechEngine
import com.scamshield.app.read.ReadAloudController
import com.scamshield.app.ui.LocalReadAloud

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import com.scamshield.app.check.CheckViewModel
import com.scamshield.app.check.Copy
import com.scamshield.app.debugtools.DebugTools
import com.scamshield.app.check.ErrorLog
import com.scamshield.app.notif.NotifProtection
import com.scamshield.app.notif.NotifSettings
import android.Manifest
import android.content.ActivityNotFoundException
import com.scamshield.app.shot.ShareInput
import com.scamshield.app.sms.PendingSmsStore
import com.scamshield.app.sms.SmsProtection
import com.scamshield.app.sms.SmsSettings
import com.scamshield.app.platform.Edition
import com.scamshield.app.onboarding.isCheckIntent
import com.scamshield.app.ui.CheckActions
import com.scamshield.app.ui.CheckApp
import com.scamshield.app.ui.Tab
import com.scamshield.app.history.CheckOrigin
import com.scamshield.app.history.HistoryFilter
import com.scamshield.app.ui.theme.ScamShieldTheme
import com.scamshield.app.community.BoardFilter
import com.scamshield.core.ReportSite
import com.scamshield.app.sample.PrefsSampleIndexStore
import com.scamshield.app.sample.SampleCopy
import com.scamshield.app.sample.SampleRotation
import com.scamshield.app.sample.SampleSender

class MainActivity : ComponentActivity() {
    private val vm: CheckViewModel by viewModels()

    /** "Read this to me" (Phase 9.2): TextToSpeech binds on the first tap only; released in onDestroy. */
    private val readAloudDelegate = lazy {
        ReadAloudController(
            AndroidSpeechEngine(this),
            log = { if (BuildConfig.DEBUG) android.util.Log.d("ScamShield.Read", it) },
            openSettings = { AndroidSpeechEngine.openSpeechSettings(this) },
        )
    }
    private val readAloud by readAloudDelegate

    /** RECEIVE_SMS (+ POST_NOTIFICATIONS on Android 13+), asked for only when the user turns the switch on. */
    private val smsPermissions = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        val granted = SmsSettings.permissionsGranted(this)
        if (granted) SmsProtection.ensureChannel(this)
        vm.smsPermissionResult(granted)
    }

    /** POST_NOTIFICATIONS for message-notification warnings (Android 13+), then the "Notification access" screen. */
    private val notifPostPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        if (!NotifSettings.hasAccess(this)) openNotifAccess()
        vm.refreshNotif()
    }

    /**
     * "Try it with a sample scam" (7g2): the invented message goes through the SMS pipeline (SmsProtection.sendSample).
     * Without POST_NOTIFICATIONS (Android 13+) it asks once, with a one-line reason; refused or blocked = the check
     * opens directly (still labelled as a sample).
     */
    private val sampleSender: SampleSender by lazy {
        SampleSender(
            rotation = SampleRotation(PrefsSampleIndexStore(this)),
            needsPermission = { NotifSettings.needsPostPermission(this) },
            canNotify = { SmsProtection.canShowWarnings(this) },
            askPermission = { samplePermission.launch(Manifest.permission.POST_NOTIFICATIONS) },
            post = { SmsProtection.sendSample(this, it) },
            openDirectly = { text ->
                vm.goCheck()
                vm.screenshot.close()
                vm.controller.checkShared(text, CheckOrigin.SAMPLE)
            },
            onPosted = {
                vm.goCheck()
                vm.screenshot.close()
                vm.controller.checkAnother()
                vm.controller.showNotice(SampleCopy.SENT)
            },
            onAsking = {
                vm.goCheck()
                vm.controller.showNotice(SampleCopy.PERMISSION_REASON)
            },
        )
    }

    private val samplePermission: androidx.activity.result.ActivityResultLauncher<String> = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) SmsProtection.ensureChannel(this)
        sampleSender.permissionResult(granted)
    }

    private fun openNotifAccess() {
        try {
            startActivity(NotifProtection.accessSettingsIntent(this))
        } catch (e: ActivityNotFoundException) {
            ErrorLog.w("ScamShield.Notif", "No detail screen for notification access; opening the list", e)
            runCatching { startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
                .onFailure { ErrorLog.w("ScamShield.Notif", "No notification access screen", it) }
        }
    }

    /** The system photo picker: no storage permission, and only the chosen picture is shared with us. */
    private val pickImage = registerForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri: Uri? ->
        if (uri != null) vm.openImage(uri)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        DebugTools.onIntent(this, intent)
        vm.refreshDebugNote()
        DebugTools.waveCategory(intent)?.let(vm.wave::debugOverride)
        // Onboarding: a warning tap or a share goes straight to the check (onboarding waits for the next normal launch).
        // After process death the ViewModel is new (not loaded yet), so the same intent must bypass it again.
        if (isCheckIntent(intent) && (savedInstanceState == null || !vm.onboarding.ui.value.loaded)) vm.onboarding.bypass()
        else if (savedInstanceState == null && DebugTools.resetOnboarding(intent)) vm.onboarding.reset()
        // Remote Config: defaults = remoteconfig.template.json, then fetch and activate (values only come down).
        (application as ScamShieldApp).remoteConfig.start()
        val actions = Actions()
        setContent {
            val state by vm.controller.state.collectAsState()
            val shot by vm.screenshot.state.collectAsState()
            val thumb by vm.thumbnail.collectAsState()
            val sms by vm.sms.collectAsState()
            val notif by vm.notif.collectAsState()
            val nav by vm.nav.collectAsState()
            val history by vm.history.collectAsState()
            val prefs by vm.prefs.collectAsState()
            val board by vm.board.ui.collectAsState()
            val report by vm.report.ui.collectAsState()
            val family by vm.family.ui.collectAsState()
            val remote by vm.remote.collectAsState()
            val onboarding by vm.onboarding.ui.collectAsState()
            val wave by vm.wave.state.collectAsState()
            ScamShieldTheme(largeText = prefs.largeText) {
                CompositionLocalProvider(LocalReadAloud provides readAloud) {
                    CheckApp(
                        state, actions, sms = sms, notif = notif, shot = shot, thumbnail = thumb, nav = nav, history = history, prefs = prefs,
                        board = board, report = report, family = family, remote = remote, onboarding = onboarding, wave = wave,
                    )
                }
            }
        }
        // A fresh launch from the share sheet or a warning; not again after a rotation (the ViewModel already has it).
        if (savedInstanceState == null) handleIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        DebugTools.onIntent(this, intent)
        vm.refreshDebugNote()
        DebugTools.waveCategory(intent)?.let(vm.wave::debugOverride)
        if (isCheckIntent(intent)) vm.onboarding.bypass()
        else if (DebugTools.resetOnboarding(intent)) vm.onboarding.reset()
        handleIntent(intent)
    }

    override fun onDestroy() {
        if (readAloudDelegate.isInitialized()) readAloud.release()
        super.onDestroy()
    }

    override fun onResume() {
        super.onResume()
        vm.refreshSms() // the user may have changed the permissions in the phone's settings
        vm.refreshNotif() // ... or notification access
        vm.controller.refreshNano() // ... or Gemini Nano finished downloading
    }

    private fun handleIntent(intent: Intent?) {
        if (intent?.action == SmsProtection.ACTION_CHECK_SMS) {
            // The warning carries only an id; the text comes from the app's own store (and is removed from it).
            val smsId = intent.getStringExtra(SmsProtection.EXTRA_SMS_ID)
            val text = PendingSmsStore.get(this).take(smsId)
            val origin = when (intent.getStringExtra(SmsProtection.EXTRA_ORIGIN)) {
                SmsProtection.ORIGIN_NOTIFICATION -> CheckOrigin.NOTIFICATION
                SmsProtection.ORIGIN_SAMPLE -> CheckOrigin.SAMPLE
                else -> CheckOrigin.SMS
            }
            vm.goCheck()
            vm.screenshot.close()
            if (text != null) vm.controller.checkShared(text, origin, recordId = smsId)
            else { vm.controller.checkAnother(); vm.controller.showNotice(Copy.SMS_GONE) }
            return
        }
        val share = ShareInput.from(intent)
        if (share != null) vm.goCheck()
        when (share) {
            is ShareInput.Text -> { vm.screenshot.close(); vm.controller.checkShared(share.text) }
            is ShareInput.Image -> vm.openImage(share.uri)
            ShareInput.Unsupported -> { vm.screenshot.close(); vm.controller.checkAnother(); vm.controller.showNotice(Copy.SHARE_UNSUPPORTED) }
            null -> Unit
        }
    }

    /** Screen actions: the check controller, the screenshot controller, and the permission / picker launchers. */
    private inner class Actions : CheckActions {
        private val c get() = vm.controller
        override fun onText(text: String) = c.setText(text)
        override fun onPaste(text: String) = c.setText(text)
        override fun onCheck() = c.check()
        override fun onStopWaiting() = c.stopWaiting()
        override fun onExplain() = c.explain()
        override fun onCheckAnother() = c.checkAnother()
        override fun onAskCloud() = c.askCloud()
        override fun onRetry() = c.retry()
        override fun onShowQuickCheck() = c.showQuickCheck()
        override fun onConfirmConsent() = c.confirmConsent()
        override fun onDeclineConsent() = c.declineConsent()
        override fun onToggleHide(word: String) = c.toggleHide(word)
        override fun onAskBeforeCloud(value: Boolean) = c.setAskBeforeCloud(value)
        override fun onBack() = c.back()
        override fun onRetryOpinion() = c.retryOpinion()

        override fun onSmsToggle(value: Boolean) { vm.smsToggle(value) }
        override fun onSmsContinue() { if (Edition.incomingChecks) smsPermissions.launch(SmsSettings.requiredPermissions()) }
        override fun onSmsNotNow() = vm.smsNotNow()
        override fun onSmsOpenSettings() {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))
        }

        override fun onNotifToggle(value: Boolean) = vm.notifToggle(value)
        override fun onNotifNotNow() = vm.notifNotNow()
        override fun onNotifContinue() {
            vm.notifContinue()
            if (NotifSettings.needsPostPermission(this@MainActivity)) notifPostPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
            else if (!NotifSettings.hasAccess(this@MainActivity)) openNotifAccess()
        }
        override fun onNotifOpenAccess() { if (Edition.incomingChecks) openNotifAccess() }
        override fun onNotifOpenAppSettings() = onSmsOpenSettings()

        override fun onPickScreenshot() = pickImage.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
        override fun onShotRetry() = vm.screenshot.retry()
        override fun onShotReadWords() = vm.screenshot.readWordsInstead()
        override fun onShotClose() {
            vm.screenshot.close()
            c.checkAnother()
        }

        override fun onTab(tab: Tab) = vm.selectTab(tab)
        override fun onOpenRecord(id: String) = vm.openRecord(id)
        override fun onCloseRecord() = vm.closeRecord()
        override fun onDeleteRecord(id: String) = vm.deleteRecord(id)
        override fun onUndoDelete() = vm.undoDelete()
        override fun onDismissUndo() = vm.dismissUndo()
        override fun onAskDeleteAll() = vm.askDeleteAll()
        override fun onConfirmDeleteAll() = vm.confirmDeleteAll()
        override fun onCancelDeleteAll() = vm.cancelDeleteAll()
        override fun onHistoryFilter(filter: HistoryFilter) = vm.setHistoryFilter(filter)
        override fun onToggleFilters() = vm.toggleFilters()
        override fun onOpenHood() = vm.openHood()
        override fun onCloseHood() = vm.closeHood()
        override fun onLargeText(value: Boolean) = vm.setLargeText(value)
        override fun onLanguage(lang: com.scamshield.core.UiLang) = vm.setLanguage(lang)
        override fun onShareReports(value: Boolean) = vm.setShareReports(value)
        override fun onDownloadNano() = vm.downloadNano()

        override fun onOpenCommunity() = vm.openCommunity()
        override fun onWaveSeeBoard() = vm.waveSeeBoard()
        override fun onWaveHide() = vm.waveHide()
        override fun onCloseCommunity() = vm.closeCommunity()
        override fun onCommunityFilter(filter: BoardFilter) = vm.board.setFilter(filter)
        override fun onCommunityRetry() = vm.board.retry()
        override fun onCommunityReport() = vm.reportFromBoard()
        override fun onReportCurrent() = vm.reportCurrent()
        override fun onReportRecord(id: String) = vm.reportRecord(id)
        override fun onReportSite(site: ReportSite) = vm.report.setSite(site)
        override fun onReportHideField(text: String) = vm.report.setHideField(text)
        override fun onReportHide() = vm.report.hide()
        override fun onReportConfirm() = vm.report.confirm()
        override fun onReportClose() = vm.report.close()
        override fun onReportOpenPrivacy() = vm.reportOpenPrivacy()
        override fun onReportSeeBoard() = vm.reportSeeBoard()
        override fun onOpenFamily() = vm.openFamily()
        override fun onCloseFamily() = vm.closeFamily()
        override fun onFamilyCode(text: String) = vm.family.setCode(text)
        override fun onFamilyContinue() = vm.family.continueWithCode()
        override fun onFamilyLabel(text: String) = vm.family.setLabel(text)
        override fun onFamilyJoin() = vm.family.join()
        override fun onFamilyNotNow() = vm.family.notNow()
        override fun onFamilyAlerts(on: Boolean) = vm.family.setAlerts(on)
        override fun onFamilyLeave() = vm.family.askLeave()
        override fun onFamilyLeaveConfirm() = vm.family.leave()
        override fun onFamilyLeaveCancel() = vm.family.cancelLeave()

        override fun onOnbNext() = vm.onboarding.next()
        override fun onOnbBack() { vm.onboarding.back() }
        override fun onOnbSkip() = vm.finishOnboarding()
        override fun onOnbDone() = vm.finishOnboarding()
        /** The 7c path: straight on when already granted, otherwise the system dialog (RECEIVE_SMS + POST_NOTIFICATIONS). */
        override fun onOnbSmsAllow() {
            if (!Edition.incomingChecks || !vm.smsToggle(true)) return
            vm.smsNotNow() // the onboarding card is the explanation; don't leave the Privacy note open as well
            smsPermissions.launch(SmsSettings.requiredPermissions())
        }
        /** The 7e path: the card explained it; POST_NOTIFICATIONS if needed, then the system "Notification access". */
        override fun onOnbNotifAllow() = onNotifContinue()
        override fun onOpenOnboarding() = vm.onboarding.openFromMore()
        override fun onRefreshNano() = c.refreshNano()
        override fun onTrySample() = sampleSender.tap()
        override fun onOnbTrySample() {
            vm.finishOnboarding()
            sampleSender.tap()
        }
    }
}
