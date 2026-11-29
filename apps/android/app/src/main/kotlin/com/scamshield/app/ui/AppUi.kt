package com.scamshield.app.ui

import com.scamshield.app.i18n.AppLang
import com.scamshield.app.i18n.tr
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.hideFromAccessibility
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.navigationBars
import com.scamshield.app.history.HistoryFilter
import com.scamshield.app.check.CheckUiState
import com.scamshield.app.check.ConsentPurpose
import com.scamshield.app.check.ConsentRequest
import com.scamshield.app.check.Copy
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.check.Screen
import com.scamshield.app.shot.ScreenshotUiState
import com.scamshield.app.shot.ShotPhase
import com.scamshield.app.sms.SmsSettingUi
import com.scamshield.app.notif.NotifSettingUi
import com.scamshield.app.onboarding.OnboardingUi
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.graphics.ImageBitmap
import com.scamshield.app.ui.components.GhostButton
import com.scamshield.app.ui.components.MaskedText
import com.scamshield.app.ui.components.MinTouch
import com.scamshield.app.ui.components.Notice
import com.scamshield.app.ui.components.NoticeTone
import com.scamshield.app.ui.components.VSpace
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import com.scamshield.app.ui.components.PrimaryButton
import com.scamshield.app.ui.components.QuietButton
import com.scamshield.app.ui.components.SsIcon
import com.scamshield.app.ui.components.SsIcons
import com.scamshield.app.ui.components.Tag
import com.scamshield.app.ui.components.TagKind
import com.scamshield.app.ui.theme.Bitter
import com.scamshield.app.ui.theme.LocalScamShieldColors
import com.scamshield.app.ui.theme.SsType
import kotlinx.coroutines.delay

/** Everything the screens can ask for. The controller implements it; screenshot tests pass no-ops. */
interface CheckActions {
    fun onText(text: String) {}
    fun onPaste(text: String) {}
    fun onCheck() {}
    fun onStopWaiting() {}
    fun onExplain() {}
    fun onCheckAnother() {}
    fun onAskCloud() {}
    fun onRetry() {}
    fun onShowQuickCheck() {}
    fun onConfirmConsent() {}
    fun onDeclineConsent() {}
    fun onToggleHide(word: String) {}
    fun onAskBeforeCloud(value: Boolean) {}
    fun onBack() {}
    fun onRetryOpinion() {}
    // Incoming text messages (7c)
    fun onSmsToggle(value: Boolean) {}
    fun onSmsContinue() {}
    fun onSmsNotNow() {}
    fun onSmsOpenSettings() {}
    // Message notifications (7e)
    fun onNotifToggle(value: Boolean) {}
    fun onNotifContinue() {}
    fun onNotifNotNow() {}
    fun onNotifOpenAccess() {}
    fun onNotifOpenAppSettings() {}
    // Screenshots (7d)
    fun onPickScreenshot() {}
    fun onShotRetry() {}
    fun onShotReadWords() {}
    fun onShotClose() {}
    // Navigation, History, Privacy, Under the hood (7f)
    fun onTab(tab: Tab) {}
    fun onOpenRecord(id: String) {}
    fun onCloseRecord() {}
    fun onDeleteRecord(id: String) {}
    fun onUndoDelete() {}
    fun onDismissUndo() {}
    fun onAskDeleteAll() {}
    fun onConfirmDeleteAll() {}
    fun onCancelDeleteAll() {}
    fun onHistoryFilter(filter: HistoryFilter) {}
    fun onToggleFilters() {}
    fun onOpenHood() {}
    fun onCloseHood() {}
    fun onLargeText(value: Boolean) {}
    fun onShareReports(value: Boolean) {}
    fun onDownloadNano() {}
    // Scams this week, the report flow, the family circle (7f part 2)
    fun onOpenCommunity() {}
    fun onCloseCommunity() {}
    fun onCommunityFilter(filter: com.scamshield.app.community.BoardFilter) {}
    fun onCommunityRetry() {}
    fun onCommunityReport() {}
    fun onReportCurrent() {}
    fun onReportRecord(id: String) {}
    fun onReportSite(site: com.scamshield.core.ReportSite) {}
    fun onReportHideField(text: String) {}
    fun onReportHide() {}
    fun onReportConfirm() {}
    fun onReportClose() {}
    fun onReportOpenPrivacy() {}
    fun onReportSeeBoard() {}
    fun onOpenFamily() {}
    fun onCloseFamily() {}
    fun onFamilyCode(text: String) {}
    fun onFamilyContinue() {}
    fun onFamilyLabel(text: String) {}
    fun onFamilyJoin() {}
    fun onFamilyNotNow() {}
    fun onFamilyAlerts(on: Boolean) {}
    fun onFamilyLeave() {}
    fun onFamilyLeaveConfirm() {}
    fun onFamilyLeaveCancel() {}
    // First-run onboarding (7g)
    fun onOnbNext() {}
    fun onOnbBack() {}
    fun onOnbSkip() {}
    fun onOnbDone() {}
    fun onOnbSmsAllow() {}
    fun onOnbNotifAllow() {}
    fun onOpenOnboarding() {}
    fun onRefreshNano() {}
    // "Try it with a sample scam" (7g2): from Check, Under the hood, and onboarding's last step (which also finishes it)
    fun onTrySample() {}
    // UI language (9.1): Privacy and onboarding step 1
    fun onLanguage(lang: com.scamshield.core.UiLang) {}
    fun onOnbTrySample() {}
    // "Going around this week" banner (9.4) on the Check screen
    fun onWaveSeeBoard() {}
    fun onWaveHide() {}
}

/** The phone's 12/24-hour setting, for times in History and Under the hood (QA7-P2-05). */
@Composable
fun use24Hour(): Boolean = android.text.format.DateFormat.is24HourFormat(androidx.compose.ui.platform.LocalContext.current)

/** Fixed "now" for screenshot tests (elapsed seconds); null = the real clock. */
val LocalFixedNow = compositionLocalOf<Long?> { null }

/** Whole seconds since [startMs], ticking once a second while [running]. */
@Composable
fun elapsedSeconds(startMs: Long, running: Boolean): Int {
    val fixed = LocalFixedNow.current
    if (fixed != null) return ((fixed - startMs) / 1000).toInt().coerceAtLeast(0)
    var now by remember(startMs) { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(startMs, running) {
        while (running) { now = System.currentTimeMillis(); delay(1000) }
    }
    return ((now - startMs) / 1000).toInt().coerceAtLeast(0)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CheckApp(
    state: CheckUiState,
    actions: CheckActions,
    fixedNow: Long? = null,
    sms: SmsSettingUi = SmsSettingUi(),
    notif: NotifSettingUi = NotifSettingUi(),
    shot: ScreenshotUiState = ScreenshotUiState(),
    thumbnail: ImageBitmap? = null,
    nav: NavState = NavState(),
    history: HistoryUi = HistoryUi(),
    prefs: PrefsUi = PrefsUi(),
    board: com.scamshield.app.community.BoardUi = com.scamshield.app.community.BoardUi(),
    report: com.scamshield.app.community.ReportUi = com.scamshield.app.community.ReportUi(),
    family: com.scamshield.app.family.FamilyUi = com.scamshield.app.family.FamilyUi(),
    remote: com.scamshield.app.remote.RemoteSnapshot = com.scamshield.app.remote.RemoteSnapshot(),
    onboarding: OnboardingUi = OnboardingUi(),
    wave: com.scamshield.app.community.WaveUi? = null,
) {
    val c = LocalScamShieldColors.current
    // The stored "onboarding done" flag is read at start (a few ms): plain paper meanwhile, so Check never flashes.
    if (!onboarding.loaded) { Box(Modifier.fillMaxSize().background(c.paper)); return }
    if (onboarding.visible) {
        CompositionLocalProvider(LocalFixedNow provides fixedNow) { OnboardingScreen(onboarding, state, sms, notif, prefs, actions) }
        return
    }
    CompositionLocalProvider(LocalFixedNow provides fixedNow) {
        val sheetOpen = state.consent != null || report.open
        val shotOpen = shot.phase != ShotPhase.IDLE
        val onCheck = nav.tab == Tab.CHECK
        val dialogOpen = nav.confirmDeleteAll
        BackHandler(enabled = sheetOpen) { if (state.consent == null) actions.onReportClose() else actions.onDeclineConsent() }
        BackHandler(enabled = !sheetOpen && onCheck && shotOpen) { actions.onShotClose() }
        BackHandler(enabled = !sheetOpen && onCheck && !shotOpen && state.screen == Screen.EXPLAIN) { actions.onBack() }
        BackHandler(enabled = !sheetOpen && nav.tab == Tab.HISTORY && nav.recordId != null) { actions.onCloseRecord() }
        BackHandler(enabled = !sheetOpen && nav.tab == Tab.MORE && nav.hood) { actions.onCloseHood() }
        BackHandler(enabled = !sheetOpen && nav.tab == Tab.MORE && nav.community) { actions.onCloseCommunity() }
        BackHandler(enabled = !sheetOpen && nav.tab == Tab.MORE && nav.family) { actions.onCloseFamily() }
        BackHandler(enabled = !sheetOpen && !onCheck && nav.recordId == null && !nav.hood && !nav.community && !nav.family) { actions.onTab(Tab.CHECK) }
        Box(Modifier.fillMaxSize().background(c.paper)) {
            // While the sheet is open, TalkBack only sees the sheet.
            Column(Modifier.fillMaxSize().then(if (sheetOpen || dialogOpen) Modifier.clearAndSetSemantics {} else Modifier)) {
                val showBar = !WindowInsets.isImeVisible
                Box(Modifier.weight(1f).fillMaxWidth().then(if (showBar) Modifier.consumeWindowInsets(WindowInsets.navigationBars) else Modifier)) {
                    when (nav.tab) {
                        Tab.CHECK -> when {
                            shotOpen -> ScreenshotScreen(shot, state.nano, thumbnail, actions)
                            state.screen == Screen.CHECK -> CheckScreen(state, actions, sms, thumbnail, notif, wave)
                            else -> ExplainScreen(state, actions)
                        }
                        Tab.HISTORY -> {
                            val open = nav.recordId?.let { id -> history.records.firstOrNull { it.id == id } }
                            if (open != null) HistoryDetail(open, state.nano, actions, communityEnabled = remote.values.communityEnabled) else HistoryScreen(history, state.nano, actions)
                        }
                        Tab.PRIVACY -> PrivacyScreen(state, sms, notif, prefs, history.records.size, actions)
                        Tab.MORE -> when {
                            nav.hood -> HoodScreen(history.records, state, prefs, actions, remote)
                            nav.community -> CommunityScreen(board, state.nano, actions)
                            nav.family -> FamilyScreen(family, state.nano, actions)
                            else -> MoreScreen(state.nano, prefs, actions, communityEnabled = remote.values.communityEnabled, family = family)
                        }
                    }
                }
                if (showBar) BottomBar(nav.tab, actions::onTab)
            }
            state.consent?.let { ConsentSheet(it, state.hidden, actions) }
            if (report.open && state.consent == null) ReportSheet(report, actions)
            if (dialogOpen) DeleteAllDialog(history.records.size, actions)
        }
    }
}

/**
 * Top bar: the seal mark and the Gemini Nano status. QA8B-P1-02: the status tag is always one line, so the bar keeps
 * its height at any font scale. It shows the full label when it fits beside the mark, else a shorter one (TalkBack
 * still reads the full sentence); an ellipsis is only the last resort.
 */
@Composable
fun TopBar(nano: NanoStatus) {
    val c = LocalScamShieldColors.current
    Column {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(horizontal = 16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            SealMark()
            Box(Modifier.width(12.dp))
            when (nano) {
                NanoStatus.AVAILABLE -> FittingTag(tr("tag.nanoReady"), tr("tag.nanoReadyShort"), TagKind.LOCAL, SsIcons.Phone, Modifier.weight(1f))
                NanoStatus.DOWNLOADING -> FittingTag(tr("tag.nanoDownloading"), tr("tag.nanoDownloadingShort"), TagKind.NEUTRAL, null, Modifier.weight(1f))
                NanoStatus.DOWNLOADABLE -> FittingTag(tr("tag.nanoNotDownloaded"), tr("tag.nanoNotDownloadedShort"), TagKind.NEUTRAL, null, Modifier.weight(1f))
                NanoStatus.UNAVAILABLE -> FittingTag(tr("tag.noNano"), tr("tag.noNanoShort"), TagKind.NEUTRAL, null, Modifier.weight(1f), a11y = tr("tag.noNanoA11y"))
                NanoStatus.CHECKING -> Unit
            }
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(c.line))
    }
}

/** A one-line tag at the end of the top bar: [full] if it fits, else [short], else [short] with an ellipsis. */
@Composable
private fun FittingTag(full: String, short: String, kind: TagKind, icon: androidx.compose.ui.graphics.vector.ImageVector?, modifier: Modifier, a11y: String = full) {
    androidx.compose.foundation.layout.BoxWithConstraints(modifier, contentAlignment = Alignment.CenterEnd) {
        val measurer = androidx.compose.ui.text.rememberTextMeasurer()
        val style = SsType.tag
        // Tag chrome: 12 dp padding each side, plus a 16 dp icon and a 6 dp gap.
        val chrome = 24.dp + (if (icon != null) 22.dp else 0.dp)
        val fullWidth = with(androidx.compose.ui.platform.LocalDensity.current) {
            measurer.measure(full, style, maxLines = 1, softWrap = false).size.width.toDp()
        }
        val fits = fullWidth + chrome <= maxWidth
        val text = if (fits) full else short
        // 9.1c: in Urdu on a narrow phone at a large font scale even the short label can be too wide for one line;
        // it wraps (the bar grows) instead of ending in an ellipsis ("…Nano" lost the status word).
        val density = androidx.compose.ui.platform.LocalDensity.current
        val shortFits = fits || with(density) { measurer.measure(short, style, maxLines = 1, softWrap = false).size.width.toDp() } + chrome <= maxWidth
        Tag(text, kind, icon = icon, singleLine = shortFits || !AppLang.rtl, modifier = Modifier.semantics { contentDescription = a11y })
    }
}

/** The seal mark (double red ring with a tick) and the word ScamShield. */
@Composable
fun SealMark(modifier: Modifier = Modifier) {
    val c = LocalScamShieldColors.current
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Box(
            Modifier.size(30.dp).border(2.5.dp, c.red, CircleShape).padding(3.dp).border(1.dp, c.red, CircleShape),
            contentAlignment = Alignment.Center,
        ) { SsIcon(SsIcons.Check, tint = c.red, size = 13.dp) }
        Text(
            "ScamShield", color = c.ink, fontFamily = Bitter, fontWeight = FontWeight.ExtraBold, fontSize = 21.sp,
            modifier = Modifier.semantics { heading() },
        )
    }
}

/** The dashed border of the "Sent to Gemini" box. */
fun Modifier.dashedBorder(color: Color, radius: Dp, width: Dp = 1.dp): Modifier = drawBehind {
    val w = width.toPx()
    drawRoundRect(
        color = color,
        topLeft = androidx.compose.ui.geometry.Offset(w / 2, w / 2),
        size = androidx.compose.ui.geometry.Size(size.width - w, size.height - w),
        cornerRadius = CornerRadius(radius.toPx()),
        style = Stroke(width = w, pathEffect = PathEffect.dashPathEffect(floatArrayOf(4.dp.toPx(), 3.dp.toPx()))),
    )
}

/** The blue "masked" box: exactly the text that leaves (or would leave) the phone. */
@Composable
fun CloudBox(caption: String, masked: String, modifier: Modifier = Modifier) {
    val c = LocalScamShieldColors.current
    Column(
        modifier.fillMaxWidth().background(c.cloudWash, RoundedCornerShape(12.dp)).dashedBorder(c.cloudLine, 12.dp).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SsIcon(SsIcons.Cloud, tint = c.cloud, size = 18.dp)
            Text(caption, color = c.cloud, style = SsType.label)
        }
        MaskedText(masked, chip = c.surface)
    }
}

/**
 * Bottom sheet before any cloud call ("Ask before sending to the cloud"). It shows the exact masked text; the tap on
 * "Send the masked copy" is the consent. Drawn in the screen's own window (not a dialog), with a scrim that closes it.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ConsentSheet(req: ConsentRequest, hidden: List<String>, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    Box(Modifier.fillMaxSize()) {
        Box(
            Modifier
                .fillMaxSize()
                .background(c.ink.copy(alpha = 0.45f))
                .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClickLabel = Copy.CONSENT_DONT) { actions.onDeclineConsent() }
                .clearAndSetSemantics {},
        )
        Column(
            Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .heightIn(max = 760.dp)
                .background(c.surface, RoundedCornerShape(topStart = 18.dp, topEnd = 18.dp))
                .semantics { paneTitle = Copy.CONSENT_TITLE }
                .navigationBarsPadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 14.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Box(Modifier.align(Alignment.CenterHorizontally).width(40.dp).height(4.dp).background(c.line2, RoundedCornerShape(2.dp)))
            Text(Copy.CONSENT_TITLE, style = SsType.h2, color = c.ink, modifier = Modifier.semantics { heading() })
            Text(Copy.CONSENT_BODY, style = SsType.body, color = c.ink2)
            CloudBox(Copy.CONSENT_WOULD_SEND, req.masked)
            if (req.residual.isNotEmpty()) {
                Text(Copy.CONSENT_RESIDUAL, style = SsType.body, color = c.ink2)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (w in req.residual) {
                        val on = w in hidden
                        Row(
                            Modifier
                                .heightIn(min = MinTouch)
                                .background(if (on) c.cloudWash else c.surface, RoundedCornerShape(24.dp))
                                .border(1.dp, if (on) c.cloud else c.line2, RoundedCornerShape(24.dp))
                                .toggleable(value = on, role = Role.Checkbox, onValueChange = { actions.onToggleHide(w) })
                                .padding(horizontal = 16.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(if (on) tr("consent.hidden", "word" to w) else tr("consent.hide", "word" to w), style = SsType.label, color = if (on) c.cloud else c.ink)
                        }
                    }
                }
            }
            PrimaryButton(
                if (req.purpose == ConsentPurpose.EXPLAIN) Copy.CONSENT_SEND_EXPLAIN else Copy.CONSENT_SEND,
                onClick = actions::onConfirmConsent,
                icon = SsIcons.Cloud,
                modifier = Modifier.fillMaxWidth(),
            )
            GhostButton(Copy.CONSENT_DONT, onClick = actions::onDeclineConsent, modifier = Modifier.fillMaxWidth())
            Text(Copy.CONSENT_SETTING_LINE, style = SsType.meta, color = c.ink2)
        }
    }
}

/** "Ask before sending to the cloud" switch row (persisted in DataStore). The whole row is the 48 dp target. */
@Composable
fun AskSettingRow(checked: Boolean, onChange: (Boolean) -> Unit, modifier: Modifier = Modifier) =
    SettingSwitchRow(Copy.ASK_SETTING, Copy.ASK_SETTING_HINT, checked, onChange, modifier)

/** A labelled switch. The whole row toggles (role Switch), so TalkBack reads the label, the hint and the state. */
@Composable
fun SettingSwitchRow(title: String, hint: String, checked: Boolean, onChange: (Boolean) -> Unit, modifier: Modifier = Modifier) {
    val c = LocalScamShieldColors.current
    Row(
        modifier
            .fillMaxWidth()
            .heightIn(min = 64.dp)
            .toggleable(value = checked, role = Role.Switch, onValueChange = onChange)
            .padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, style = SsType.bodyMedium, color = c.ink)
            Text(hint, style = SsType.meta, color = c.ink2)
        }
        SsSwitch(checked)
    }
}

/**
 * The switch inside a toggleable row (the row owns the click and the TalkBack state), plus a visible "On" / "Off" word
 * (QA7-P1-05). Off: a sunk track with a dark outline and a dark thumb, so it clears 3:1 against the white surface
 * (ink-2 on white is about 7:1); on: the ink track with a white thumb.
 */
@Composable
fun SsSwitch(checked: Boolean) {
    val c = LocalScamShieldColors.current
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            if (checked) tr("switch.on") else tr("switch.off"), style = SsType.label, color = if (checked) c.ink else c.ink2,
            modifier = Modifier.semantics { hideFromAccessibility() },
        )
        Switch(
            checked = checked,
            onCheckedChange = null,
            colors = SwitchDefaults.colors(
                checkedThumbColor = c.surface, checkedTrackColor = c.ink, checkedBorderColor = c.ink,
                uncheckedThumbColor = c.ink2, uncheckedTrackColor = c.sunk, uncheckedBorderColor = c.ink2,
            ),
        )
    }
}

/**
 * "Check incoming text messages". Off until the permissions are granted. Turning it on first shows one plain line
 * about what ScamShield will do, then the system asks (RECEIVE_SMS, and POST_NOTIFICATIONS on Android 13+).
 */
@Composable
fun SmsSettingRow(sms: SmsSettingUi, actions: CheckActions, modifier: Modifier = Modifier) {
    if (!sms.available) return
    val c = LocalScamShieldColors.current
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 64.dp)
                .toggleable(value = sms.on, role = Role.Switch, onValueChange = actions::onSmsToggle)
                .padding(vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(Copy.SMS_SETTING, style = SsType.bodyMedium, color = c.ink)
                Text(Copy.SMS_SETTING_HINT, style = SsType.meta, color = c.ink2)
            }
            SsSwitch(sms.on)
        }
        if (sms.on && sms.checkedToday > 0) {
            val warned = if (sms.warnedToday == 1) tr("sms.warnedOne") else tr("sms.warnedMany", "n" to sms.warnedToday)
            val checked = if (sms.checkedToday == 1) tr("sms.checkedOne") else tr("sms.checkedMany", "n" to sms.checkedToday)
            Text(tr("sms.today", "checked" to checked, "warned" to warned), style = SsType.meta, color = c.ink2)
        }
        if (sms.explaining) {
            Notice(Copy.SMS_EXPLAIN_TITLE, tone = NoticeTone.PLAIN, body = Copy.SMS_EXPLAIN, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) {
                VSpace(8.dp)
                PrimaryButton(Copy.SMS_CONTINUE, onClick = actions::onSmsContinue, modifier = Modifier.fillMaxWidth())
                VSpace(4.dp)
                GhostButton(Copy.SMS_NOT_NOW, onClick = actions::onSmsNotNow, modifier = Modifier.fillMaxWidth())
            }
        } else if (sms.denied && !sms.on) {
            Notice(Copy.SMS_DENIED, tone = NoticeTone.AMBER, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) {
                VSpace(6.dp)
                GhostButton(Copy.SMS_OPEN_SETTINGS, onClick = actions::onSmsOpenSettings, modifier = Modifier.fillMaxWidth())
            }
        }
    }
}

/**
 * "Check message notifications (WhatsApp and others)". Off by default. Turning it on first explains what is read,
 * what stays on the phone and how to stop, and only then sends the user to the phone's "Notification access" screen.
 * The switch shows the real state when the user comes back (on only with access granted).
 */
@Composable
fun NotifSettingRow(n: NotifSettingUi, actions: CheckActions, modifier: Modifier = Modifier) {
    if (!n.available) return // lite version: no notification check (platform/Edition.kt)
    val c = LocalScamShieldColors.current
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 64.dp)
                .toggleable(value = n.on, role = Role.Switch, onValueChange = actions::onNotifToggle)
                .padding(vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(Copy.NOTIF_SETTING, style = SsType.bodyMedium, color = c.ink)
                Text(Copy.NOTIF_SETTING_HINT, style = SsType.meta, color = c.ink2)
            }
            SsSwitch(n.on)
        }
        if (n.on && n.checkedToday > 0) {
            val warned = if (n.warnedToday == 1) tr("sms.warnedOne") else tr("sms.warnedMany", "n" to n.warnedToday)
            val checked = if (n.checkedToday == 1) tr("notif.checkedOne") else tr("notif.checkedMany", "n" to n.checkedToday)
            Text(tr("sms.today", "checked" to checked, "warned" to warned), style = SsType.meta, color = c.ink2)
        }
        val live = Modifier.semantics { liveRegion = LiveRegionMode.Polite }
        when {
            n.explaining -> Notice(Copy.NOTIF_EXPLAIN_TITLE, tone = NoticeTone.PLAIN, modifier = live) {
                VSpace(2.dp)
                LeadParagraph(Copy.NOTIF_READS_LEAD, Copy.NOTIF_READS)
                VSpace(6.dp)
                LeadParagraph(Copy.NOTIF_STAYS_LEAD, Copy.NOTIF_STAYS)
                VSpace(6.dp)
                LeadParagraph(Copy.NOTIF_OFF_LEAD, Copy.NOTIF_OFF)
                VSpace(6.dp)
                Text(Copy.NOTIF_EXPLAIN_NEXT, style = SsType.body, color = c.ink)
                VSpace(8.dp)
                PrimaryButton(Copy.NOTIF_CONTINUE, onClick = actions::onNotifContinue, modifier = Modifier.fillMaxWidth())
                VSpace(4.dp)
                GhostButton(Copy.NOTIF_NOT_NOW, onClick = actions::onNotifNotNow, modifier = Modifier.fillMaxWidth())
            }
            n.accessMissing -> Notice(Copy.NOTIF_ACCESS_MISSING, tone = NoticeTone.AMBER, modifier = live) {
                VSpace(6.dp)
                GhostButton(Copy.NOTIF_OPEN_ACCESS, onClick = actions::onNotifOpenAccess, modifier = Modifier.fillMaxWidth())
            }
            n.on && n.cannotWarn -> Notice(Copy.NOTIF_CANNOT_WARN, tone = NoticeTone.AMBER, modifier = live) {
                VSpace(6.dp)
                GhostButton(Copy.NOTIF_OPEN_APP_SETTINGS, onClick = actions::onNotifOpenAppSettings, modifier = Modifier.fillMaxWidth())
            }
            n.accessLeftOn -> Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(Copy.NOTIF_ACCESS_LEFT_ON, style = SsType.meta, color = c.ink2)
                QuietButton(Copy.NOTIF_OPEN_ACCESS, onClick = actions::onNotifOpenAccess)
            }
        }
    }
}

/** A paragraph that starts with a short bold lead ("What it reads:"). */
@Composable
internal fun LeadParagraph(lead: String, body: String) {
    val c = LocalScamShieldColors.current
    Text(
        buildAnnotatedString {
            withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(lead) }
            append(" ")
            append(body)
        },
        style = SsType.body,
        color = c.ink,
    )
}
