package com.scamshield.app.ui

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.scamshield.app.check.ErrorLog
import com.scamshield.app.community.WaveUi
import com.scamshield.app.i18n.AppLang
import com.scamshield.app.ui.components.GhostButton
import com.scamshield.app.ui.components.QuietButton
import com.scamshield.app.ui.components.SsIcons
import com.scamshield.app.ui.theme.LocalScamShieldColors
import com.scamshield.app.ui.theme.SsType
import com.scamshield.core.ASK_FAMILY_STRINGS
import com.scamshield.core.AskFamilyMessage
import com.scamshield.core.SCAM_WAVE_STRINGS
import com.scamshield.core.UiLang
import com.scamshield.core.scamWaveText

// ---------------- Ask family before you pay (9.3) ----------------

/**
 * The system share sheet (ACTION_SEND, text/plain) with the masked message only. WhatsApp is usually the first
 * target; there is no number, so the user picks the chat.
 */
fun askFamilyIntent(msg: AskFamilyMessage, lang: UiLang): Intent {
    val s = ASK_FAMILY_STRINGS.getValue(lang)
    val send = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_TEXT, msg.text)
        putExtra(Intent.EXTRA_SUBJECT, s.SHARE_TITLE)
    }
    return Intent.createChooser(send, s.BUTTON)
}

fun openAskFamily(context: Context, msg: AskFamilyMessage, lang: UiLang) {
    val chooser = askFamilyIntent(msg, lang).apply { if (context !is android.app.Activity) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
    try {
        context.startActivity(chooser)
    } catch (e: ActivityNotFoundException) {
        ErrorLog.w("ScamShield.AskFamily", "No app can share text", e)
    }
}

/** Secondary button on a Scam / Check first result: "Ask family before you pay". */
@Composable
fun AskFamilyButton(msg: AskFamilyMessage, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val lang = AppLang.current
    GhostButton(ASK_FAMILY_STRINGS.getValue(lang).BUTTON, onClick = { openAskFamily(context, msg, lang) }, icon = SsIcons.Share, modifier = modifier)
}

// ---------------- Going around this week (9.4) ----------------

/**
 * A quiet banner at the top of the Check screen: surface, 1 dp line, a 3 dp amber edge on the reading side (web
 * .wave-banner). Title, one line with the count and the category's next step, "See scams this week" and
 * "Hide this for a week". It sits above the message box in the page flow, so it never covers it.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ScamWaveBanner(ui: WaveUi, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    val lang = AppLang.current
    val s = SCAM_WAVE_STRINGS.getValue(lang)
    val text = scamWaveText(ui.wave, lang)
    val shape = RoundedCornerShape(10.dp)
    val edge = c.amberInk
    // The amber edge is drawn on the reading side (right in Urdu); no intrinsic measuring, so the links can wrap.
    Column(
        Modifier.fillMaxWidth().clip(shape).background(c.surface).border(1.dp, c.line, shape)
            .drawBehind {
                val w = 3.dp.toPx()
                drawRect(edge, topLeft = Offset(if (layoutDirection == LayoutDirection.Rtl) size.width - w else 0f, 0f), size = Size(w, size.height))
            }
            .padding(start = 17.dp, end = 10.dp, top = 12.dp, bottom = 4.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(text.title, style = SsType.bodyMedium, color = c.ink, modifier = Modifier.semantics { heading() })
        Text(listOf(text.body, text.nextStep).filter { it.isNotEmpty() }.joinToString(" "), style = SsType.meta, color = c.ink2)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            QuietButton(s.SEE_BOARD, onClick = actions::onWaveSeeBoard, color = c.ink)
            QuietButton(s.DISMISS, onClick = actions::onWaveHide, color = c.ink2)
        }
    }
}
