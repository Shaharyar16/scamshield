package com.scamshield.app.ui

import com.scamshield.app.i18n.tr
import com.scamshield.app.ui.theme.headlineInset
import com.scamshield.app.sample.SampleCopy
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.scamshield.app.check.CheckUiState
import com.scamshield.app.check.Copy
import com.scamshield.app.i18n.L
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.notif.NotifSettingUi
import com.scamshield.app.onboarding.NotifPermState
import com.scamshield.app.onboarding.OnbCopy
import com.scamshield.app.onboarding.OnbStep
import com.scamshield.app.onboarding.OnboardingUi
import com.scamshield.app.onboarding.SmsPermState
import com.scamshield.app.onboarding.notifPermState
import com.scamshield.app.onboarding.smsPermState
import com.scamshield.app.sms.SmsSettingUi
import com.scamshield.app.ui.components.Divider
import com.scamshield.app.ui.components.GhostButton
import com.scamshield.app.ui.components.Notice
import com.scamshield.app.ui.components.PrimaryButton
import com.scamshield.app.ui.components.QuietButton
import com.scamshield.app.ui.components.SsIcon
import com.scamshield.app.ui.components.SsIcons
import com.scamshield.app.ui.components.StampSize
import com.scamshield.app.ui.components.Tag
import com.scamshield.app.ui.components.TagKind
import com.scamshield.app.ui.components.VSpace
import com.scamshield.app.ui.components.VerdictStamp
import com.scamshield.app.ui.theme.LocalScamShieldColors
import com.scamshield.app.ui.theme.SsType
import com.scamshield.core.Verdict
import kotlinx.coroutines.delay

// First-run onboarding (7g), the phone version of the extension's welcome tab. One column, calm, one step at a time.
// No slide between steps (nothing to switch off for reduced motion); the stamp's own "thump" already follows the
// system "Remove animations" setting. Every step can be skipped; Back goes to the previous step.

/** How often step 2 re-reads the Gemini Nano status while AICore is downloading it (like the extension: 3 s). */
private const val NANO_POLL_MS = 3_000L

@Composable
fun OnboardingScreen(
    o: OnboardingUi,
    s: CheckUiState,
    sms: SmsSettingUi,
    notif: NotifSettingUi,
    prefs: PrefsUi,
    actions: CheckActions,
) {
    val c = LocalScamShieldColors.current
    // Step 1 of a first launch: Back leaves the app as usual (onboarding stays unfinished for next time).
    BackHandler(enabled = o.step != OnbStep.WHAT || o.fromMore) { actions.onOnbBack() }
    val smsState = smsPermState(sms)
    val notifState = notifPermState(notif)

    Column(Modifier.fillMaxSize().background(c.paper).safeDrawingPadding()) {
        Header(o, actions)
        // A new pane title per step: TalkBack announces "Step 2 of 4. …" when the step changes.
        val pane = "${OnbCopy.stepOf(o.stepNumber, o.stepCount)}. ${titleFor(o.step, s.nano)}"
        Column(
            Modifier
                .weight(1f)
                .fillMaxWidth()
                .semantics { paneTitle = pane }
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            when (o.step) {
                OnbStep.WHAT -> WhatStep(prefs, actions)
                OnbStep.NANO -> NanoStep(s, prefs.download, actions)
                OnbStep.SMS -> SmsStep(smsState, actions)
                OnbStep.NOTIF -> NotifStep(notifState, partOf = if (sms.available) 2 else null, actions)
                OnbStep.DONE -> DoneStep(s, sms, notif, actions)
            }
        }
        Divider()
        Row(
            Modifier.fillMaxWidth().background(c.surface).padding(horizontal = 16.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (o.step != OnbStep.WHAT || o.fromMore) GhostButton(OnbCopy.BACK, onClick = actions::onOnbBack, modifier = Modifier.weight(1f))
            when {
                o.step == OnbStep.DONE -> PrimaryButton(OnbCopy.DONE_CHECK, onClick = actions::onOnbDone, modifier = Modifier.weight(1.6f))
                // While a permission is still being asked, the forward choice is "Not now" (the card has the Allow button).
                o.step == OnbStep.SMS && smsState == SmsPermState.ASK ||
                    o.step == OnbStep.NOTIF && notifState == NotifPermState.ASK ->
                    GhostButton(OnbCopy.NOT_NOW, onClick = actions::onOnbNext, modifier = Modifier.weight(1f))
                else -> PrimaryButton(OnbCopy.NEXT, onClick = actions::onOnbNext, modifier = Modifier.weight(1f))
            }
        }
    }
}

/** The step's heading, also used for the TalkBack pane title. */
private fun titleFor(step: OnbStep, nano: NanoStatus): String = when (step) {
    OnbStep.WHAT -> OnbCopy.WHAT_TITLE
    OnbStep.NANO -> when (nano) {
        NanoStatus.AVAILABLE -> OnbCopy.NANO_READY_TITLE
        NanoStatus.UNAVAILABLE -> OnbCopy.NANO_NO_TITLE
        else -> OnbCopy.NANO_GET_TITLE
    }
    OnbStep.SMS -> OnbCopy.SMS_TITLE
    OnbStep.NOTIF -> OnbCopy.NOTIF_TITLE
    OnbStep.DONE -> OnbCopy.DONE_TITLE
}

@Composable
private fun Header(o: OnboardingUi, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    val step = o.step
    Column(Modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(start = 16.dp, end = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            SealMark()
            if (step != OnbStep.DONE) QuietButton(OnbCopy.SKIP, onClick = actions::onOnbSkip, color = c.ink2)
        }
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(bottom = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(OnbCopy.stepOf(o.stepNumber, o.stepCount), style = SsType.meta, color = c.ink2)
            // Four 4 dp segments; the text above carries the meaning, so the bar is hidden from TalkBack.
            Row(Modifier.weight(1f).clearAndSetSemantics {}, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for (n in 1..o.stepCount) {
                    Box(Modifier.weight(1f).height(4.dp).background(if (n <= o.stepNumber) c.ink else c.line2, RoundedCornerShape(2.dp)))
                }
            }
        }
        Divider()
    }
}

@Composable
private fun StepHeading(text: String, big: Boolean = false) {
    val c = LocalScamShieldColors.current
    Text(text, style = if (big) SsType.h1 else SsType.h2, color = c.ink, modifier = Modifier.headlineInset().semantics { heading() })
}

// ---- Step 1: what it does ----

@Composable
private fun WhatStep(prefs: PrefsUi, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    // 9.1: the language choice comes first, so someone who reads only Urdu can switch before reading on.
    LanguageSwitch(prefs.lang, actions::onLanguage, showHint = false)
    StepHeading(OnbCopy.WHAT_TITLE, big = true)
    // The stamped example, read by TalkBack as one item: "Example. Congratulations … Verdict: Scam. Fake prize message."
    Column(
        Modifier
            .fillMaxWidth()
            .background(c.surface, RoundedCornerShape(14.dp))
            .padding(16.dp)
            .semantics(mergeDescendants = true) {},
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(OnbCopy.EXAMPLE, style = SsType.meta, color = c.ink2)
        Text(
            OnbCopy.SAMPLE, style = SsType.content, color = c.ink,
            modifier = Modifier.fillMaxWidth().background(Color(0xFFF3F5F4), RoundedCornerShape(4.dp, 12.dp, 12.dp, 12.dp)).padding(14.dp),
        )
        Box(Modifier.fillMaxWidth().padding(top = 4.dp, bottom = 6.dp, end = 8.dp), contentAlignment = Alignment.CenterEnd) {
            VerdictStamp(Verdict.SCAM, 0.95, small = L.categoryLabel(com.scamshield.core.ScamCategory.FAKE_PRIZE))
        }
    }
    WhatRow(SsIcons.Phone, c.green, OnbCopy.WHAT_1, OnbCopy.WHAT_1_BODY)
    WhatRow(SsIcons.Cloud, c.cloud, OnbCopy.WHAT_2, OnbCopy.WHAT_2_BODY)
    WhatRow(SsIcons.Lock, c.ink, OnbCopy.WHAT_3, OnbCopy.WHAT_3_BODY)
}

@Composable
private fun WhatRow(icon: ImageVector, tint: Color, title: String, body: String) {
    val c = LocalScamShieldColors.current
    Row(Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        SsIcon(icon, tint = tint, size = 24.dp, modifier = Modifier.padding(top = 2.dp).size(24.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, style = SsType.h3, color = c.ink)
            Text(body, style = SsType.body, color = c.ink2)
        }
    }
}

// ---- Step 2: Gemini Nano on this phone ----

@Composable
private fun NanoStep(s: CheckUiState, d: NanoDownloadUi, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    val nano = s.nano
    val downloading = d.running || nano == NanoStatus.DOWNLOADING
    // A download started elsewhere (Privacy tab, another app): re-read the status until AICore says it's done.
    if (nano == NanoStatus.DOWNLOADING && !d.running) {
        LaunchedEffect(Unit) { while (true) { delay(NANO_POLL_MS); actions.onRefreshNano() } }
    }
    StepHeading(titleFor(OnbStep.NANO, nano))
    when {
        nano == NanoStatus.AVAILABLE -> {
            Tag(tr("tag.nanoReady"), TagKind.LOCAL, icon = SsIcons.Phone)
            TickLine(OnbCopy.NANO_READY)
        }
        downloading -> {
            Text(OnbCopy.NANO_DOWNLOADING, style = SsType.body, color = c.ink2)
            NanoProgress(d)
            Text(OnbCopy.NANO_UNTIL, style = SsType.meta, color = c.ink2)
        }
        nano == NanoStatus.DOWNLOADABLE -> {
            Text(OnbCopy.NANO_DOWNLOADABLE, style = SsType.body, color = c.ink2)
            if (d.failed) Notice(OnbCopy.NANO_FAILED, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
            PrimaryButton(
                if (d.failed) OnbCopy.NANO_TRY_AGAIN else OnbCopy.NANO_DOWNLOAD,
                onClick = actions::onDownloadNano, icon = SsIcons.Phone, modifier = Modifier.fillMaxWidth(),
            )
            Text(OnbCopy.NANO_DOWNLOAD_HINT, style = SsType.meta, color = c.ink2)
            Text(OnbCopy.NANO_UNTIL, style = SsType.meta, color = c.ink2)
        }
        nano == NanoStatus.UNAVAILABLE -> {
            Text(OnbCopy.NANO_NO, style = SsType.body, color = c.ink2)
            Column {
                Divider()
                AskSettingRow(s.askBeforeCloud, actions::onAskBeforeCloud)
                Divider()
            }
        }
        else -> Text(OnbCopy.NANO_CHECKING, style = SsType.body, color = c.ink2)
    }
}

// ---- Step 3: permissions, one at a time ----

@Composable
private fun PartLabel(part: Int?) {
    if (part == null) return
    Text(tr("onb.permPart", "n" to part), style = SsType.meta, color = LocalScamShieldColors.current.ink2)
}

@Composable
private fun SmsStep(state: SmsPermState, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    StepHeading(OnbCopy.SMS_TITLE)
    PartLabel(1)
    Text(OnbCopy.SMS_BODY, style = SsType.body, color = c.ink2)
    val live = Modifier.semantics { liveRegion = LiveRegionMode.Polite }
    when (state) {
        SmsPermState.ASK -> {
            Text(OnbCopy.SMS_NEXT, style = SsType.body, color = c.ink)
            PrimaryButton(OnbCopy.SMS_ALLOW, onClick = actions::onOnbSmsAllow, modifier = Modifier.fillMaxWidth())
        }
        SmsPermState.ON -> TickLine(OnbCopy.SMS_ON, modifier = live)
        SmsPermState.DENIED -> Notice(OnbCopy.SMS_DENIED, modifier = live) {
            VSpace(6.dp)
            GhostButton(OnbCopy.SMS_OPEN_SETTINGS, onClick = actions::onSmsOpenSettings, modifier = Modifier.fillMaxWidth())
        }
    }
}

@Composable
private fun NotifStep(state: NotifPermState, partOf: Int?, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    StepHeading(OnbCopy.NOTIF_TITLE)
    PartLabel(partOf)
    // The 7e explanation: what it reads, what stays (word for word), how to stop it (points to Privacy here).
    LeadParagraph(Copy.NOTIF_READS_LEAD, Copy.NOTIF_READS)
    LeadParagraph(Copy.NOTIF_STAYS_LEAD, Copy.NOTIF_STAYS)
    LeadParagraph(Copy.NOTIF_OFF_LEAD, OnbCopy.NOTIF_OFF)
    val live = Modifier.semantics { liveRegion = LiveRegionMode.Polite }
    when (state) {
        NotifPermState.ASK -> {
            Text(OnbCopy.NOTIF_NEXT, style = SsType.body, color = c.ink)
            PrimaryButton(OnbCopy.NOTIF_ALLOW, onClick = actions::onOnbNotifAllow, modifier = Modifier.fillMaxWidth())
        }
        NotifPermState.ON -> TickLine(OnbCopy.NOTIF_ON, modifier = live)
        NotifPermState.ACCESS_MISSING -> Notice(OnbCopy.NOTIF_MISSING, modifier = live) {
            VSpace(6.dp)
            GhostButton(OnbCopy.NOTIF_ALLOW, onClick = actions::onNotifOpenAccess, modifier = Modifier.fillMaxWidth())
        }
        NotifPermState.CANNOT_WARN -> Notice(OnbCopy.NOTIF_CANNOT_WARN, modifier = live) {
            VSpace(6.dp)
            GhostButton(OnbCopy.SMS_OPEN_SETTINGS, onClick = actions::onNotifOpenAppSettings, modifier = Modifier.fillMaxWidth())
        }
    }
}

// ---- Step 4: done ----

@Composable
private fun DoneStep(s: CheckUiState, sms: SmsSettingUi, notif: NotifSettingUi, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    StepHeading(OnbCopy.DONE_TITLE)
    Text(if (notif.available) OnbCopy.DONE_BODY else OnbCopy.DONE_BODY_LITE, style = SsType.body, color = c.ink2)
    Column(Modifier.fillMaxWidth().background(c.surface, RoundedCornerShape(12.dp)).padding(horizontal = 16.dp, vertical = 4.dp)) {
        val nanoWord = when (s.nano) {
            NanoStatus.AVAILABLE -> tr("nano.ready")
            NanoStatus.DOWNLOADING -> tr("nano.downloading")
            NanoStatus.DOWNLOADABLE -> tr("nano.notDownloaded")
            NanoStatus.UNAVAILABLE -> tr("nano.notOnPhone")
            NanoStatus.CHECKING -> tr("hood.nanoChecking")
        }
        SummaryRow(tr("hood.kNano"), nanoWord)
        Divider()
        SummaryRow(Copy.ASK_SETTING, if (s.askBeforeCloud) OnbCopy.ON else OnbCopy.OFF)
        if (sms.available) {
            Divider()
            SummaryRow(tr("onb.sumSms"), if (sms.on) OnbCopy.ON else OnbCopy.OFF)
        }
        // The lite version has no notification check (platform/Edition.kt): no row for it.
        if (notif.available) {
            Divider()
            SummaryRow(tr("onb.sumNotif"), if (notif.on) OnbCopy.ON else OnbCopy.OFF)
        }
    }
    Text(OnbCopy.DONE_LATER, style = SsType.body, color = c.ink)
    // 7g2: the secondary choice (the primary "Check a message" stays in the bottom row).
    GhostButton(SampleCopy.BUTTON, onClick = actions::onOnbTrySample, modifier = Modifier.fillMaxWidth())
    Text(SampleCopy.HELPER, style = SsType.meta, color = c.ink2)
}

@Composable
private fun SummaryRow(label: String, value: String) {
    val c = LocalScamShieldColors.current
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(vertical = 8.dp).semantics(mergeDescendants = true) {},
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(label, style = SsType.body, color = c.ink, modifier = Modifier.weight(1f))
        Text(value, style = SsType.bodyMedium, color = c.ink)
    }
}

/** Green tick + a plain sentence ("Text message warnings are on."). The words carry the meaning, not the colour. */
@Composable
private fun TickLine(text: String, modifier: Modifier = Modifier) {
    val c = LocalScamShieldColors.current
    Row(
        modifier.fillMaxWidth().background(c.greenWash, RoundedCornerShape(10.dp)).padding(14.dp).semantics(mergeDescendants = true) {},
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        SsIcon(SsIcons.Check, tint = c.green, size = 20.dp)
        Text(text, style = SsType.bodyMedium, color = c.ink)
    }
}
