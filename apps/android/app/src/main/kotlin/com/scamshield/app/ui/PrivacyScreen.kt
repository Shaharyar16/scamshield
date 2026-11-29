package com.scamshield.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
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
    const val TITLE = "What stays on your phone, and what doesn’t"
    const val SUB = "ScamShield is built so the private part happens on your phone. The cloud only sees a masked copy, and only when you allow it."
    const val STAY = "Stays on this phone"
    const val STAY_LEAD = "Checked on this phone first"
    val STAY_ITEMS = listOf(
        "Every message you check, share or get a warning about",
        "Screenshots you check",
        "Your history of checks",
        "The real names and numbers behind every placeholder",
    )
    const val ASK = "Sent only when needed"
    const val ASK_LEAD = "Always masked first"
    val ASK_ITEMS = listOf(
        "A message you ask to have explained",
        "A message this phone can’t check by itself",
        "Scam reports you choose to share",
    )
    const val NEVER = "Never sent"
    const val NEVER_LEAD = "Masked or kept back before anything leaves"
    // QA7-P1-06: honest, like the web's PrivacyColumns and the consent sheet: numbers always, names only when recognised.
    val NEVER_ITEMS = listOf(
        "Phone numbers and CNICs",
        "Bank, wallet and card numbers",
        "Names it recognises (you see the masked copy first and can hide any it missed)",
        "Your contact list or whole chats",
    )
    const val NOTE = "Every number is always masked. Names are found on this phone, and an unusual name can be missed. With “Ask before sending to the cloud” on, you see exactly what Gemini will see before anything is sent."
    const val CHOICES = "Your choices"
    const val CHOICES_SUB = "Change these any time. They’re saved on this phone."
    const val LARGE = "Larger text"
    const val LARGE_HINT = "Makes words and buttons bigger across ScamShield, on top of your phone’s own text size"
    const val SHARE = "Share masked scam reports with the community"
    const val SHARE_HINT = "Off until you turn it on. Each report still shows you the masked copy first. Nobody sees who reported it"
    const val NANO = "Gemini Nano on this phone"
    const val HISTORY = "Your history"
    const val DELETE_HISTORY = "Delete my history"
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
                if (sms.available) {
                    Divider()
                    SmsSettingRow(sms, actions)
                }
                Divider()
                NotifSettingRow(notif, actions)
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
                    "Kept only on this phone, with names and numbers hidden. " +
                        if (historyCount == 1) "1 check saved." else "$historyCount checks saved.",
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
                nano == NanoStatus.AVAILABLE -> Tag("Ready", TagKind.LOCAL, icon = SsIcons.Phone)
                d.running || nano == NanoStatus.DOWNLOADING -> Tag("Downloading", TagKind.NEUTRAL)
                nano == NanoStatus.DOWNLOADABLE -> Tag("Not downloaded", TagKind.NEUTRAL)
                nano == NanoStatus.UNAVAILABLE -> Tag("Not on this phone", TagKind.NEUTRAL)
                else -> Unit
            }
        }
        val until = if (askBeforeCloud) "Until it’s ready, checks use the cloud with numbers and recognised names masked, after you say yes."
        else "Until it’s ready, checks use the cloud with numbers and recognised names masked."
        when {
            nano == NanoStatus.AVAILABLE -> Text("Gemini Nano is ready. Messages are checked on this phone.", style = SsType.body, color = c.ink2)
            d.running || nano == NanoStatus.DOWNLOADING -> {
                NanoProgress(d)
                Text(until, style = SsType.meta, color = c.ink2)
            }
            nano == NanoStatus.DOWNLOADABLE -> {
                Text("Gemini Nano hasn’t been downloaded on this phone yet. Once it’s here, messages are checked on this phone and nothing is sent.", style = SsType.body, color = c.ink2)
                if (d.failed) Notice("The download didn’t finish. Check your internet connection and try again.", modifier = live)
                PrimaryButton("Download Gemini Nano", onClick = actions::onDownloadNano, icon = SsIcons.Phone, modifier = Modifier.fillMaxWidth())
                Text("It’s a large download from Google. Wi-Fi is best.", style = SsType.meta, color = c.ink2)
            }
            nano == NanoStatus.UNAVAILABLE -> Text(
                "This phone can’t run Gemini Nano. ScamShield masks names and numbers on this phone first, and only then asks Gemini in the cloud.",
                style = SsType.body, color = c.ink2,
            )
            else -> Text("Checking this phone…", style = SsType.body, color = c.ink2)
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
            if (pct != null) "Downloading $pct%" else "Downloading…", style = SsType.bodyMedium, color = c.ink,
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        )
        LinearProgressIndicator(
            progress = { (pct ?: 0) / 100f },
            modifier = Modifier.fillMaxWidth().height(6.dp).semantics {
                contentDescription = "Gemini Nano download"
                progressBarRangeInfo = ProgressBarRangeInfo((pct ?: 0).toFloat(), 0f..100f)
            },
            color = c.green, trackColor = c.sunk,
        )
    }
}
