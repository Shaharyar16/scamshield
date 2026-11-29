package com.scamshield.app.ui

import com.scamshield.app.i18n.tr
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.scamshield.app.check.CheckUiState
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.notif.NotifSettingUi
import com.scamshield.app.sms.SmsSettingUi
import com.scamshield.app.ui.components.Divider
import com.scamshield.app.ui.components.GhostButton
import com.scamshield.app.ui.components.Notice
import com.scamshield.app.ui.components.PrimaryButton
import com.scamshield.app.ui.components.SsIcon
import com.scamshield.app.ui.components.SsIcons
import com.scamshield.app.ui.components.Tag
import com.scamshield.app.ui.components.TagKind
import com.scamshield.app.ui.components.VSpace
import com.scamshield.app.ui.theme.LocalScamShieldColors
import com.scamshield.app.ui.theme.SsType

// The phone version of docs/design/08-privacy.html: three blocks (stays / sent only when needed / never sent),
// then "Your choices". Copy follows the web page with "laptop" -> "phone".

object PrivacyCopy {
    val TITLE: String get() = tr("privacy.title")
    val SUB: String get() = tr("privacy.sub")
    val STAY: String get() = tr("privacy.stay")
    val STAY_LEAD: String get() = tr("privacy.stayLead")
    val STAY_ITEMS: List<String> get() = listOf(
        tr("privacy.stay1"),
        tr("privacy.stay2"),
        tr("privacy.stay3"),
        tr("privacy.stay4"),
    )
    val ASK: String get() = tr("privacy.ask")
    val ASK_LEAD: String get() = tr("privacy.askLead")
    val ASK_ITEMS: List<String> get() = listOf(
        tr("privacy.ask1"),
        tr("privacy.ask2"),
        tr("privacy.ask3"),
    )
    val NEVER: String get() = tr("privacy.never")
    val NEVER_LEAD: String get() = tr("privacy.neverLead")
    // QA7-P1-06: honest, like the web's PrivacyColumns and the consent sheet: numbers always, names only when recognised.
    val NEVER_ITEMS: List<String> get() = listOf(
        tr("privacy.never1"),
        tr("privacy.never2"),
        tr("privacy.never3"),
        tr("privacy.never4"),
    )
    val NOTE: String get() = tr("privacy.note")
    val CHOICES: String get() = tr("privacy.choices")
    val CHOICES_SUB: String get() = tr("privacy.choicesSub")
    val LARGE: String get() = tr("privacy.large")
    val LARGE_HINT: String get() = tr("privacy.largeHint")
    val SHARE: String get() = tr("privacy.share")
    val SHARE_HINT: String get() = tr("privacy.shareHint")
    val NANO: String get() = tr("privacy.nano")
    val HISTORY: String get() = tr("privacy.history")
    val DELETE_HISTORY: String get() = tr("privacy.deleteHistory")
    /** Lite version only: the text-message and notification rows become this one line. */
    val LITE_INCOMING: String get() = tr("privacy.liteIncoming")
}

@Composable
fun PrivacyScreen(s: CheckUiState, sms: SmsSettingUi, notif: NotifSettingUi, prefs: PrefsUi, historyCount: Int, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        TopBar(s.nano)
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            PageTitle(PrivacyCopy.TITLE, PrivacyCopy.SUB)
            // 9.1: English | اردو first, so someone who reads only Urdu finds it without reading the page.
            LanguageSwitch(prefs.lang, actions::onLanguage)
            PrivacyBlock(PrivacyCopy.STAY, PrivacyCopy.STAY_LEAD, PrivacyCopy.STAY_ITEMS, SsIcons.Phone, c.green, c.greenWash, Color(0xFFC4E1CF), border = null)
            PrivacyBlock(PrivacyCopy.ASK, PrivacyCopy.ASK_LEAD, PrivacyCopy.ASK_ITEMS, SsIcons.Cloud, c.cloud, c.cloudWash, Color(0xFFC8D8EE), border = null)
            PrivacyBlock(PrivacyCopy.NEVER, PrivacyCopy.NEVER_LEAD, PrivacyCopy.NEVER_ITEMS, SsIcons.Never, c.red, c.surface, c.line, border = c.line)
            Text(PrivacyCopy.NOTE, style = SsType.meta, color = c.ink2)

            VSpace(4.dp)
            Divider()
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(PrivacyCopy.CHOICES, style = SsType.h2, color = c.ink, modifier = Modifier.semantics { heading() })
                Text(PrivacyCopy.CHOICES_SUB, style = SsType.meta, color = c.ink2)
            }
            Column {
                Divider()
                AskSettingRow(s.askBeforeCloud, actions::onAskBeforeCloud)
                if (notif.available) {
                    if (sms.available) {
                        Divider()
                        SmsSettingRow(sms, actions)
                    }
                    Divider()
                    NotifSettingRow(notif, actions)
                } else {
                    // The lite version (no SMS or notification access, platform/Edition.kt): one calm line instead.
                    Divider()
                    LiteIncomingRow()
                }
                Divider()
                SettingSwitchRow(PrivacyCopy.LARGE, PrivacyCopy.LARGE_HINT, prefs.largeText, actions::onLargeText)
                Divider()
                SettingSwitchRow(PrivacyCopy.SHARE, PrivacyCopy.SHARE_HINT, prefs.shareReports, actions::onShareReports)
                Divider()
            }
            NanoStatusBlock(s.nano, prefs.download, s.askBeforeCloud, actions)
            Divider()
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(PrivacyCopy.HISTORY, style = SsType.h3, color = c.ink, modifier = Modifier.semantics { heading() })
                Text(
                    tr("privacy.historyLine", "count" to if (historyCount == 1) tr("privacy.historyOne") else tr("privacy.historyMany", "n" to historyCount)),
                        
                    style = SsType.meta, color = c.ink2,
                )
                GhostButton(
                    PrivacyCopy.DELETE_HISTORY, enabled = historyCount > 0, modifier = Modifier.fillMaxWidth(),
                    onClick = { actions.onTab(Tab.HISTORY); actions.onAskDeleteAll() },
                )
            }
        }
    }
}

/** Lite version: where the text-message and notification warnings are. Plain text, no switch, nothing to tap. */
@Composable
fun LiteIncomingRow(modifier: Modifier = Modifier) {
    val c = LocalScamShieldColors.current
    Text(
        PrivacyCopy.LITE_INCOMING, style = SsType.body, color = c.ink2,
        modifier = modifier.fillMaxWidth().heightIn(min = 48.dp).padding(vertical = 14.dp),
    )
}

@Composable
private fun PrivacyBlock(title: String, lead: String, items: List<String>, icon: ImageVector, accent: Color, bg: Color, rule: Color, border: Color?) {
    val shape = RoundedCornerShape(14.dp)
    val c = LocalScamShieldColors.current
    Column(
        Modifier.fillMaxWidth().background(bg, shape).then(if (border != null) Modifier.border(1.dp, border, shape) else Modifier)
            .padding(horizontal = 18.dp, vertical = 18.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            SsIcon(icon, tint = accent, size = 22.dp)
            Text(title, style = SsType.h2.copy(fontSize = SsType.h3.fontSize * 1.2f), color = accent, modifier = Modifier.semantics { heading() })
        }
        Text(lead, style = SsType.meta, color = accent, modifier = Modifier.padding(top = 4.dp))
        VSpace(10.dp)
        for (it in items) {
            Box(Modifier.fillMaxWidth().height(1.dp).background(rule))
            Text(it, style = SsType.body, color = c.ink, modifier = Modifier.padding(vertical = 9.dp))
        }
    }
}

/** Gemini Nano status, and "Download Gemini Nano" when AICore says the model can be downloaded. */
@Composable
fun NanoStatusBlock(nano: NanoStatus, d: NanoDownloadUi, askBeforeCloud: Boolean, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    val live = Modifier.semantics { liveRegion = LiveRegionMode.Polite }
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(PrivacyCopy.NANO, style = SsType.h3, color = c.ink, modifier = Modifier.weight(1f).semantics { heading() })
            when {
                nano == NanoStatus.AVAILABLE -> Tag(tr("nano.ready"), TagKind.LOCAL, icon = SsIcons.Phone)
                d.running || nano == NanoStatus.DOWNLOADING -> Tag(tr("nano.downloading"), TagKind.NEUTRAL)
                nano == NanoStatus.DOWNLOADABLE -> Tag(tr("nano.notDownloaded"), TagKind.NEUTRAL)
                nano == NanoStatus.UNAVAILABLE -> Tag(tr("nano.notOnPhone"), TagKind.NEUTRAL)
                else -> Unit
            }
        }
        val until = if (askBeforeCloud) tr("nano.untilAsk")
        else tr("nano.until")
        when {
            nano == NanoStatus.AVAILABLE -> Text(tr("nano.readyLine"), style = SsType.body, color = c.ink2)
            d.running || nano == NanoStatus.DOWNLOADING -> {
                NanoProgress(d)
                Text(until, style = SsType.meta, color = c.ink2)
            }
            nano == NanoStatus.DOWNLOADABLE -> {
                Text(tr("nano.notYet"), style = SsType.body, color = c.ink2)
                if (d.failed) Notice(tr("nano.failed"), modifier = live)
                PrimaryButton(tr("onb.nanoDownload"), onClick = actions::onDownloadNano, icon = SsIcons.Phone, modifier = Modifier.fillMaxWidth())
                Text(tr("onb.nanoDownloadHint"), style = SsType.meta, color = c.ink2)
            }
            nano == NanoStatus.UNAVAILABLE -> Text(
                tr("nano.cant"),
                style = SsType.body, color = c.ink2,
            )
            else -> Text(tr("onb.nanoChecking"), style = SsType.body, color = c.ink2)
        }
    }
}

/** "Downloading 42%" and the bar (progress semantics for TalkBack). No made-up number while the size is unknown. */
@Composable
fun NanoProgress(d: NanoDownloadUi) {
    val c = LocalScamShieldColors.current
    val pct = d.percent
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(
            if (pct != null) tr("nano.pct", "p" to pct) else tr("nano.downloadingDots"), style = SsType.bodyMedium, color = c.ink,
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        )
        LinearProgressIndicator(
            progress = { (pct ?: 0) / 100f },
            modifier = Modifier.fillMaxWidth().height(6.dp).semantics {
                contentDescription = tr("nano.a11y")
                progressBarRangeInfo = ProgressBarRangeInfo((pct ?: 0).toFloat(), 0f..100f)
            },
            color = c.green, trackColor = c.sunk,
        )
    }
}
