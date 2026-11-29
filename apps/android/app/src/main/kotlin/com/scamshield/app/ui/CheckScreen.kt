package com.scamshield.app.ui

import com.scamshield.app.i18n.tr
import com.scamshield.app.history.CheckOrigin
import com.scamshield.app.sample.SampleCopy
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.hideFromAccessibility
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.scamshield.app.check.CheckError
import com.scamshield.app.check.CheckUiState
import com.scamshield.app.check.Copy
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.check.OpinionUi
import com.scamshield.app.check.Phase
import com.scamshield.app.check.QuickReason
import com.scamshield.app.check.Stage
import com.scamshield.app.check.curly
import com.scamshield.app.check.headlineFor
import com.scamshield.app.check.notCheckedYet
import com.scamshield.app.check.utf8Bytes
import com.scamshield.app.ui.components.Card
import com.scamshield.app.ui.components.Divider
import com.scamshield.app.ui.components.FlaggedMessage
import com.scamshield.app.ui.components.GhostButton
import com.scamshield.app.ui.components.Meter
import com.scamshield.app.ui.components.Notice
import com.scamshield.app.ui.components.NoticeTone
import com.scamshield.app.ui.components.NumberedRow
import com.scamshield.app.ui.components.PrimaryButton
import com.scamshield.app.ui.components.QuietButton
import com.scamshield.app.ui.components.SsIcon
import com.scamshield.app.ui.components.SsIcons
import com.scamshield.app.ui.components.StampSize
import com.scamshield.app.ui.components.Tag
import com.scamshield.app.ui.components.TagKind
import com.scamshield.app.ui.components.VSpace
import com.scamshield.app.ui.components.VerdictStamp
import com.scamshield.app.ui.components.placedFlags
import com.scamshield.app.ui.components.toneColor
import com.scamshield.app.ui.theme.LocalScamShieldColors
import com.scamshield.app.ui.theme.SsType
import com.scamshield.app.ui.theme.forContent
import com.scamshield.app.i18n.L
import com.scamshield.app.i18n.AppLang
import com.scamshield.app.check.askFamilyMessageFor
import com.scamshield.app.i18n.localFlagReason
import com.scamshield.core.SCREENSHOT_FALLBACK_ADVICE
import com.scamshield.core.screenshotStamp
import com.scamshield.app.sms.SmsSettingUi
import com.scamshield.app.notif.NotifSettingUi
import androidx.compose.ui.graphics.ImageBitmap
import com.scamshield.core.CheckResult
import com.scamshield.core.Source
import com.scamshield.core.VERDICT_TONE
import com.scamshield.core.Verdict
import com.scamshield.core.confidenceLabel
import com.scamshield.core.formatLatency
import com.scamshield.core.signalLabel
import kotlinx.coroutines.launch

@Composable
fun CheckScreen(
    s: CheckUiState, actions: CheckActions, sms: SmsSettingUi = SmsSettingUi(), thumbnail: ImageBitmap? = null, notif: NotifSettingUi = NotifSettingUi(),
    wave: com.scamshield.app.community.WaveUi? = null,
) {
    val c = LocalScamShieldColors.current
    // QA7-P1-01: a new result, "Check another message" or an opened warning starts at the top (stamp and heading in
    // view). Keyed on the phase and the result, so typing or a second opinion arriving never moves the page.
    val scroll = rememberScrollState()
    LaunchedEffect(s.phase, s.result) { scroll.scrollTo(0) }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        TopBar(s.nano)
        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(scroll)
                .imePadding()
                .padding(horizontal = 16.dp, vertical = 20.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp),
        ) {
            if (s.fakeCloudNote != null) Text(s.fakeCloudNote, style = SsType.meta, color = c.ink2)
            if (s.notice != null) Notice(s.notice, tone = NoticeTone.PLAIN)
            // 9.4: "Going around this week", on the home (empty / typing) screen only, above the box in the page flow.
            if (wave != null && s.phase == Phase.EDITING && !s.fromScreenshot) ScamWaveBanner(wave, actions)
            // 7g2: an opened sample is never mistaken for a real text.
            if (s.origin == CheckOrigin.SAMPLE && s.phase != Phase.EDITING) SampleBanner()
            if (s.fromScreenshot) ScreenshotWords(thumbnail, editing = s.phase == Phase.EDITING)
            when (s.phase) {
                Phase.EDITING -> Editing(s, actions)
                Phase.CHECKING -> Checking(s, actions)
                Phase.RESULT -> Result(s, actions)
                Phase.ERROR -> ErrorState(s, actions)
            }
            // The switches (ask before the cloud, text messages, notifications) live on the Privacy tab (7f).
            if (s.phase == Phase.EDITING && !s.fromScreenshot) SettingsPointer(s, sms, notif, actions)
        }
    }
}

/** One quiet line under the empty slip: what is switched on, and where to change it. */
@Composable
private fun SettingsPointer(s: CheckUiState, sms: SmsSettingUi, notif: NotifSettingUi, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    val on = buildList {
        if (sms.available && sms.on) add(tr("check.ptr.textMessages"))
        if (notif.on) add(tr("check.ptr.notifications"))
    }
    val line = buildString {
        append(if (s.askBeforeCloud) tr("check.ptr.askFirst") else tr("check.ptr.noAsk"))
        if (on.isNotEmpty()) append(" " + if (on.size == 1) tr("check.ptr.alsoOne", "what" to on[0]) else tr("check.ptr.alsoBoth", "a" to on[0], "b" to on[1]))
    }
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(line, style = SsType.meta, color = c.ink2)
        QuietButton(Copy.CHANGE_SETTINGS, onClick = { actions.onTab(Tab.PRIVACY) }, icon = SsIcons.Lock)
    }
}

// ---------------- Editing (empty / typing) ----------------

@Composable
private fun Editing(s: CheckUiState, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    val clipboard = LocalClipboard.current
    val scope = rememberCoroutineScope()
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        val label = if (s.fromScreenshot) Copy.SHOT_OCR_LABEL else Copy.LABEL
        Text(label, style = SsType.label, color = c.ink, modifier = Modifier.semantics { heading() })
        Text(if (s.fromScreenshot) Copy.SHOT_OCR_HINT else Copy.HINT, style = SsType.meta, color = c.ink2)
        BasicTextField(
            value = s.text,
            onValueChange = actions::onText,
            textStyle = SsType.message.copy(color = c.ink),
            cursorBrush = SolidColor(c.ink),
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 200.dp, max = 420.dp)
                .semantics { contentDescription = label },
            decorationBox = { inner ->
                Box(
                    Modifier.fillMaxWidth().background(c.surface, RoundedCornerShape(12.dp)).border(1.dp, c.line2, RoundedCornerShape(12.dp))
                        .padding(horizontal = 18.dp, vertical = 16.dp),
                ) {
                    if (s.text.isEmpty()) Text(Copy.PLACEHOLDER, style = SsType.message, color = c.ink3, modifier = Modifier.semantics { hideFromAccessibility() })
                    inner()
                }
            },
        )
        if (s.text.length > Copy.COUNTER_FROM) {
            Text(tr("check.counter", "count" to "%,d".format(java.util.Locale.US, s.text.length)), style = SsType.meta, color = if (s.tooLong) c.red else c.ink2)
        }
        if (s.tooLong) Text(Copy.TOO_LONG, style = SsType.body, color = c.ink)
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            GhostButton(Copy.PASTE, icon = SsIcons.Paste, onClick = {
                scope.launch {
                    val t = runCatching { clipboard.getClipEntry()?.clipData?.getItemAt(0)?.text?.toString() }.getOrNull()
                    if (!t.isNullOrBlank()) actions.onPaste(t)
                }
            })
            PrimaryButton(Copy.CHECK, onClick = actions::onCheck, enabled = s.canCheck, modifier = Modifier.weight(1f))
        }
        if (s.text.isBlank()) Text(Copy.PASTE_FIRST, style = SsType.meta, color = c.ink2)
        if (!s.fromScreenshot) {
            GhostButton(Copy.SHOT_PICK, icon = SsIcons.Image, onClick = actions::onPickScreenshot, modifier = Modifier.fillMaxWidth())
            // 7g2: quiet, under the main actions, so it never competes with "Check this message".
            if (s.text.isBlank()) SampleLink(actions::onTrySample)
        }
    }
    if (!s.fromScreenshot) EmptySlip(s)
}

/** "Try it with a sample scam" + its helper line (Check, Under the hood, onboarding). */
@Composable
fun SampleLink(onClick: () -> Unit) {
    val c = LocalScamShieldColors.current
    Column(verticalArrangement = Arrangement.spacedBy(0.dp)) {
        QuietButton(SampleCopy.BUTTON, onClick = onClick, color = c.ink)
        Text(SampleCopy.HELPER, style = SsType.meta, color = c.ink2, modifier = Modifier.padding(horizontal = 8.dp))
    }
}

/** "Sample message — not a real text", on the opened check and the explain screen. */
@Composable
fun SampleBanner() {
    Notice(SampleCopy.BANNER, tone = NoticeTone.AMBER, body = SampleCopy.BANNER_BODY)
}

@Composable
private fun EmptySlip(s: CheckUiState) {
    val c = LocalScamShieldColors.current
    val nano = s.nano == NanoStatus.AVAILABLE
    Card {
        Text(Copy.EMPTY_SLIP, style = SsType.h3, color = c.ink)
        VSpace(10.dp)
        StepLine(1, tr("check.step1"), SsIcons.Quick, c.ink2)
        StepLine(
            2,
            if (nano) tr("check.step2nano")
            else tr("check.step2mask"),
            SsIcons.Phone, c.green,
        )
        StepLine(
            3,
            if (s.askBeforeCloud) tr("check.step3ask")
            else tr("check.step3auto"),
            SsIcons.Cloud, c.cloud,
        )
    }
}

@Composable
private fun StepLine(n: Int, text: String, icon: androidx.compose.ui.graphics.vector.ImageVector, tint: Color) {
    val c = LocalScamShieldColors.current
    Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
        Box(Modifier.size(28.dp).background(c.sunk, CircleShape), contentAlignment = Alignment.Center) { SsIcon(icon, tint = tint, size = 16.dp) }
        Text(tr("check.stepLine", "n" to n, "text" to text), style = SsType.body, color = c.ink, modifier = Modifier.weight(1f))
    }
}

// ---------------- Checking (quick look + calm progress) ----------------

@Composable
private fun Checking(s: CheckUiState, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    val q = s.quick
    val secs = elapsedSeconds(s.startedAtMs, true)
    val cloud = s.stage == Stage.CLOUD_VERDICT
    val onDevice = s.stage == Stage.ON_DEVICE
    val line = if (cloud) Copy.PENDING_CLOUD else if (onDevice) Copy.PENDING_DEVICE else Copy.PENDING_READY
    if (q != null) {
        Slip(if (q.verdict == Verdict.SAFE) c.line2 else toneColor(VERDICT_TONE.getValue(q.verdict))) {
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                // No green stamp before a model has read it (web QA2W-P1-01).
                if (q.verdict != Verdict.SAFE) VerdictStamp(q.verdict, q.confidence, size = StampSize.MINI, modifier = Modifier.padding(6.dp))
                Tag(tr("tag.quickNoAi"), TagKind.NEUTRAL, icon = SsIcons.Quick)
            }
            Text(
                Copy.QUICK_TITLE.getValue(q.verdict), style = SsType.h2, color = c.ink,
                modifier = Modifier.semantics { heading(); liveRegion = LiveRegionMode.Polite },
            )
            QuickSigns(q)
        }
    }
    Column(
        Modifier.fillMaxWidth().background(c.surface, RoundedCornerShape(12.dp)).border(1.dp, c.line, RoundedCornerShape(12.dp)).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            CircularProgressIndicator(modifier = Modifier.size(20.dp), color = if (cloud) c.cloud else c.green, strokeWidth = 2.5.dp, trackColor = c.sunk)
            Text(line, style = SsType.body, color = c.ink, modifier = Modifier.weight(1f))
            Text(tr("check.secs", "n" to secs), style = SsType.bodyMedium, color = c.ink2, modifier = Modifier.semantics { hideFromAccessibility() })
        }
        val slow = if (onDevice && secs >= 12) Copy.SLOW_DEVICE else if (cloud && secs >= 10) Copy.SLOW_CLOUD else null
        if (slow != null) Text(slow, style = SsType.meta, color = c.ink2)
        Row(verticalAlignment = Alignment.CenterVertically) {
            when {
                cloud -> Tag(tr("tag.cloudMasked"), TagKind.CLOUD, icon = SsIcons.Cloud)
                onDevice -> Tag(tr("tag.onThisPhone"), TagKind.LOCAL, icon = SsIcons.Phone)
            }
        }
        if (q != null) QuietButton(Copy.STOP_WAITING, onClick = actions::onStopWaiting)
    }
    MessageCard(s.text, emptyList())
}

/** Quick-look signs: quoted ones numbered (they're underlined below once the result is in), the rest plain. */
@Composable
private fun QuickSigns(q: CheckResult) {
    val c = LocalScamShieldColors.current
    val labels = q.redFlags.map { localFlagReason(it.reason) }.ifEmpty { q.signals.filter { it != "low_risk_link" }.map(L::signalLabel) }.distinct()
    if (labels.isEmpty()) return
    Column {
        Divider()
        for (l in labels) {
            Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(Modifier.padding(top = 10.dp).size(6.dp).background(c.ink2, CircleShape))
                Text(l, style = SsType.body.forContent(l), color = c.ink)
            }
        }
    }
}

// ---------------- Result ----------------

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Result(s: CheckUiState, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    val r = s.result ?: return
    // QA7-P1-02: once Gemini's second opinion is in, the slip no longer says "quick check only / Gemini hasn't read this".
    val opinion = (s.opinion as? OpinionUi.Ready)
    val quickOnly = s.quickReason != null && opinion == null
    val unchecked = notCheckedYet(r, s.quickReason != null) && opinion == null
    val flags = placedFlags(s.text, r.redFlags)
    val accent = if (unchecked) c.line2 else toneColor(VERDICT_TONE.getValue(r.verdict))
    // QA7-P1-03 (web canAskCloud): while the quick check is the only answer, the one primary action is the masked cloud check.
    val canAskCloud = quickOnly && s.quickReason in setOf(QuickReason.ASK_FIRST, QuickReason.TIMEOUT, QuickReason.CLOUD_ERROR, QuickReason.DEVICE_ERROR, QuickReason.STOPPED, QuickReason.CLOUD_BUSY) &&
        s.cloudEnabled && s.online
    val showExplain = !canAskCloud && r.verdict != Verdict.SAFE && !unchecked
    val headline = curly(if (unchecked) Copy.NOT_CHECKED else if (s.payment != null) Copy.SHOT_FALLBACK_ADVICE else headlineFor(r))
    Slip(accent) {
        if (unchecked) {
            Tag(tr("tag.notCheckedYet"), TagKind.NEUTRAL, icon = SsIcons.Quick)
        } else {
            VerdictStamp(
                r.verdict, r.confidence, small = s.payment?.let { L.screenshotStamp(it.edit).small } ?: if (r.source == Source.RULES) tr("stamp.quickCheck") else null, landKey = r,
                modifier = Modifier.padding(start = 10.dp, top = 8.dp, bottom = 10.dp),
            )
        }
        Text(L.categoryLabel(r.category), style = SsType.meta, color = c.ink2)
        Text(
            headline, style = SsType.h2.forContent(headline), color = c.ink,
            modifier = Modifier.semantics { heading(); liveRegion = LiveRegionMode.Polite },
        )
        // Phase 9.2: not on a "Not checked yet" slip (it has no verdict to read).
        if (!unchecked) ReadAloud("check@${System.identityHashCode(r)}", s.names + s.hidden) { l -> checkSpeech(s, r, flags, l) }
        if (quickOnly) {
            Notice(Copy.QUICK_ONLY_TITLE, body = reasonCopy(s.quickReason!!)) {
                if (canAskCloud) {
                    VSpace(6.dp)
                    PrimaryButton(Copy.ASK_CLOUD, onClick = actions::onAskCloud, icon = SsIcons.Cloud, modifier = Modifier.fillMaxWidth())
                }
            }
        } else if (opinion != null && r.source == Source.RULES) {
            Notice(Copy.OPINION_DONE_TITLE, tone = NoticeTone.CLOUD, body = curly(opinion.opinion.title))
        }
        if (r.source != Source.RULES && r.verdict != Verdict.SAFE) {
            Meter(r.confidence, accent, if (r.verdict == Verdict.SUSPICIOUS) tr("meter.notSure") else L.confidenceLabel(r.confidence))
        }
        if (flags.isNotEmpty()) {
            Column {
                Divider()
                flags.forEachIndexed { i, f ->
                    NumberedRow(i + 1, curly(localFlagReason(f.reason)), c.red)
                    Divider()
                }
            }
        } else if (r.verdict == Verdict.SAFE && r.source != Source.RULES) {
            Text(Copy.SAFE_LINE, style = SsType.body, color = c.ink2)
        }
        if (s.payment != null) DoThisInstead()
        ProvenanceTag(r, quickOnly, opinion != null)
        OpinionLine(s)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (showExplain) {
                val ready = opinion != null
                PrimaryButton(
                    if (ready) Copy.READ_OPINION else Copy.EXPLAIN, onClick = actions::onExplain, icon = SsIcons.Cloud,
                    enabled = ready || (s.online && s.cloudEnabled && s.quickReason != QuickReason.CLOUD_LIMIT), modifier = Modifier.fillMaxWidth(),
                )
            }
            // Report: not on a safe or unread result, a sample, or while Remote Config turns the board off. The words follow
            // the verdict as on the web: "Report this scam" for a scam only, "Report this message" for check first.
            // 9.3: the masked summary goes to the phone's share sheet (never the raw message). Scam / Check first only.
            val askFamily = remember(s.text, r, s.names, s.hidden, AppLang.current, unchecked) { askFamilyMessageFor(s, r, AppLang.current, unchecked) }
            if (askFamily != null) AskFamilyButton(askFamily, Modifier.fillMaxWidth())
            if (r.verdict != Verdict.SAFE && !unchecked && s.communityEnabled && s.origin != CheckOrigin.SAMPLE) {
                GhostButton(com.scamshield.app.community.ReportCopy.buttonFor(r.verdict), onClick = actions::onReportCurrent, modifier = Modifier.fillMaxWidth())
            }
            GhostButton(Copy.CHECK_ANOTHER, onClick = actions::onCheckAnother, modifier = Modifier.fillMaxWidth())
        }
        if (showExplain) {
            val hint = when {
                opinion != null -> Copy.OPINION_READY_HINT
                !s.online -> Copy.NEEDS_INTERNET
                s.quickReason == QuickReason.CLOUD_LIMIT -> tr("check.limitHint")
                else -> Copy.EXPLAIN_HINT
            }
            Text(hint, style = SsType.meta, color = c.ink2)
        }
    }
    MessageCard(s.text, flags, if (s.fromScreenshot) Copy.SHOT_OCR_LABEL else Copy.LABEL)
    WhereLine(r, s.quickReason, opinion)
    Provenance(r, flags.size, s.quickReason, opinion)
}

private fun reasonCopy(r: QuickReason): String = when (r) {
    QuickReason.OFFLINE -> Copy.OFFLINE
    QuickReason.ASK_FIRST -> Copy.ASK_FIRST
    QuickReason.CLOUD_LIMIT -> Copy.CLOUD_LIMIT
    QuickReason.CLOUD_BUSY -> Copy.CLOUD_BUSY
    QuickReason.CLOUD_DISABLED -> Copy.CLOUD_DISABLED
    QuickReason.TIMEOUT -> Copy.TIMEOUT
    QuickReason.CLOUD_ERROR -> Copy.CLOUD_ERROR
    QuickReason.DEVICE_ERROR -> Copy.DEVICE_ERROR
    QuickReason.STOPPED -> Copy.STOPPED
}

/** A cloud call was attempted (and refused or failed): never claim "nothing was sent". */
private fun cloudTried(q: QuickReason?) = q == QuickReason.CLOUD_LIMIT || q == QuickReason.CLOUD_BUSY || q == QuickReason.CLOUD_ERROR

@Composable
private fun ProvenanceTag(r: CheckResult, quickOnly: Boolean, opinionReady: Boolean) {
    val c = LocalScamShieldColors.current
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
        when {
            r.source == Source.ON_DEVICE -> Tag(tr("tag.checkedOnPhone"), TagKind.LOCAL, icon = SsIcons.Phone)
            r.source == Source.CLOUD -> Tag(tr("tag.cloudMasked"), TagKind.CLOUD, icon = SsIcons.Cloud)
            // The quick verdict, then Gemini's masked second opinion (QA7-P1-02).
            opinionReady -> Tag(tr("tag.quickThenGemini"), TagKind.CLOUD, icon = SsIcons.Cloud)
            else -> Tag(if (quickOnly) tr("tag.quickOnly") else tr("stamp.quickCheck"), TagKind.NEUTRAL, icon = SsIcons.Quick)
        }
        if (!(opinionReady && r.source == Source.RULES)) {
            Text(if (r.source == Source.RULES) tr("check.instantly") else L.formatLatencyIn(r.latencyMs.toDouble()), style = SsType.meta, color = c.ink2)
        }
    }
}

/** Automatic second opinion (shouldEscalate): calm status, then a pointer to it. */
@Composable
private fun OpinionLine(s: CheckUiState) {
    if (!s.autoOpinion) return
    val c = LocalScamShieldColors.current
    when (s.opinion) {
        is OpinionUi.Loading -> Notice(Copy.GETTING_OPINION, tone = NoticeTone.CLOUD, body = tr("check.opinionReading"))
        is OpinionUi.Ready -> Text(tr("check.opinionReadyLine"), style = SsType.body, color = c.cloud)
        else -> Unit
    }
}

@Composable
internal fun Slip(accent: Color, content: @Composable () -> Unit) {
    val c = LocalScamShieldColors.current
    val shape = RoundedCornerShape(topStart = 6.dp, topEnd = 6.dp, bottomStart = 12.dp, bottomEnd = 12.dp)
    Column(Modifier.fillMaxWidth().clip(shape).background(c.surface).border(1.dp, c.line, shape)) {
        Box(Modifier.fillMaxWidth().height(6.dp).background(accent))
        Column(Modifier.padding(horizontal = 18.dp, vertical = 18.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) { content() }
    }
}

/** The message in read mode, red flags underlined and numbered like the list above. */
@Composable
private fun MessageCard(text: String, flags: List<com.scamshield.core.PlacedFlag>, label: String = Copy.LABEL) {
    val c = LocalScamShieldColors.current
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(label, style = SsType.label, color = c.ink, modifier = Modifier.semantics { heading() })
        Box(Modifier.fillMaxWidth().background(c.surface, RoundedCornerShape(12.dp)).border(1.dp, c.line2, RoundedCornerShape(12.dp)).padding(horizontal = 18.dp, vertical = 16.dp)) {
            FlaggedMessage(text, flags)
        }
    }
}

@Composable
private fun WhereLine(r: CheckResult, q: QuickReason?, opinion: OpinionUi.Ready? = null) {
    val c = LocalScamShieldColors.current
    val s = L.formatLatencyIn(r.latencyMs.toDouble())
    val (icon, tint, text) = when {
        opinion != null && r.source != Source.CLOUD -> Triple(
            SsIcons.Cloud, c.cloud,
                if (r.source == Source.ON_DEVICE) tr("where.deviceThenCloud", "in" to s) else tr("where.quickThenCloud"),
                
        )
        r.source == Source.CLOUD -> Triple(SsIcons.Cloud, c.cloud, tr("where.cloud", "in" to s))
        r.source == Source.ON_DEVICE -> Triple(SsIcons.Phone, c.green, tr("where.device", "in" to s))
        cloudTried(q) -> Triple(SsIcons.Quick, c.ink2, tr("where.cloudTried"))
        else -> Triple(SsIcons.Quick, c.ink2, tr("where.instant"))
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
        SsIcon(icon, tint = tint, size = 18.dp, modifier = Modifier.padding(top = 2.dp))
        Text(text, style = SsType.meta, color = c.ink2)
    }
}

@Composable
private fun Provenance(r: CheckResult, flagCount: Int, q: QuickReason?, opinion: OpinionUi.Ready? = null) {
    val c = LocalScamShieldColors.current
    // After a second opinion, what left the phone is the opinion's masked payload (never claim "0 bytes").
    val sent = if (r.source == Source.CLOUD) r.sentToCloud else opinion?.opinion?.maskedPayload ?: r.sentToCloud
    var showSent by rememberSaveable(sent) { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth()) {
        Divider()
        Stat("$flagCount", if (flagCount == 1) tr("stat.flagsOne") else tr("stat.flagsMany"))
        Divider()
        if ((r.source == Source.CLOUD || opinion != null) && sent != null) {
            val n = utf8Bytes(sent)
            Stat(tr("stat.bytes", "n" to n), tr("stat.bytesSent"))
            QuietButton(if (showSent) tr("stat.hideSent") else tr("stat.seeSent"), onClick = { showSent = !showSent }, color = c.cloud)
            if (showSent) { CloudBox(Copy.SENT, sent); VSpace(10.dp) }
        } else if (!cloudTried(q)) {
            Stat(tr("stat.bytes", "n" to 0), tr("stat.zeroSent"))
        } else {
            Stat(tr("stat.masked"), tr("stat.maskedNoAnswer"))
        }
        Divider()
        Stat(
            if (r.source == Source.RULES) tr("stat.instant") else L.formatLatency(r.latencyMs.toDouble()),
            when (r.source) { Source.ON_DEVICE -> tr("stat.timeDevice"); Source.CLOUD -> tr("stat.timeCloud"); Source.RULES -> tr("stat.timeQuick") },
        )
    }
}

@Composable
private fun Stat(big: String, small: String) {
    val c = LocalScamShieldColors.current
    Row(Modifier.fillMaxWidth().padding(vertical = 10.dp).semantics(mergeDescendants = true) {}, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        Text(big, style = SsType.stat, color = c.ink, modifier = Modifier.width(118.dp))
        Text(small, style = SsType.meta, color = c.ink2, modifier = Modifier.weight(1f))
    }
}

// ---------------- Error ----------------

@Composable
private fun ErrorState(s: CheckUiState, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    val privacy = s.error == CheckError.PRIVACY
    Slip(c.line2) {
        Text(
            if (privacy) Copy.PRIVACY_TITLE else Copy.ERR_TITLE, style = SsType.h2, color = c.ink,
            modifier = Modifier.semantics { heading(); liveRegion = LiveRegionMode.Assertive },
        )
        Text(if (privacy) Copy.PRIVACY_BODY else Copy.ERR_BODY, style = SsType.body, color = c.ink2)
        if (!privacy) PrimaryButton(Copy.TRY_AGAIN, onClick = actions::onRetry, modifier = Modifier.fillMaxWidth())
        GhostButton(Copy.SHOW_QUICK, onClick = actions::onShowQuickCheck, modifier = Modifier.fillMaxWidth())
        GhostButton(Copy.CHECK_ANOTHER, onClick = actions::onCheckAnother, modifier = Modifier.fillMaxWidth())
    }
    MessageCard(s.text, emptyList())
}

/** The thumbnail and the promise, above words read from a screenshot (no Gemini Nano on this phone). */
@Composable
private fun ScreenshotWords(thumbnail: ImageBitmap?, editing: Boolean) {
    val c = LocalScamShieldColors.current
    Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
        if (thumbnail != null) ScreenshotThumb(thumbnail, Modifier.width(if (editing) 96.dp else 72.dp))
        Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
            SsIcon(SsIcons.Phone, tint = c.green, size = 18.dp, modifier = Modifier.padding(top = 2.dp))
            Text(Copy.SHOT_OCR_LINE, style = SsType.body, color = c.ink)
        }
    }
}
