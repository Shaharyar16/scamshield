package com.scamshield.app.ui

import com.scamshield.app.i18n.tr
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.hideFromAccessibility
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import com.scamshield.app.community.REPORT_SITE_CHIPS
import com.scamshield.app.community.ReportCopy
import com.scamshield.app.community.ReportStage
import com.scamshield.app.community.ReportUi
import com.scamshield.app.ui.components.GhostButton
import com.scamshield.app.ui.components.MinTouch
import com.scamshield.app.ui.components.Notice
import com.scamshield.app.ui.components.NoticeTone
import com.scamshield.app.ui.components.PrimaryButton
import com.scamshield.app.ui.components.SsIcons
import com.scamshield.app.ui.components.VSpace
import com.scamshield.app.ui.theme.LocalScamShieldColors
import com.scamshield.app.ui.theme.SsType
import com.scamshield.app.i18n.L
import com.scamshield.core.LANGUAGE_LABEL
import com.scamshield.core.ReportSite

/** A labelled one-line field (48 dp+), same look as the message box. */
@Composable
fun SsTextField(
    label: String,
    value: String,
    onChange: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
    style: TextStyle = SsType.body,
    caps: KeyboardCapitalization = KeyboardCapitalization.Sentences,
    imeAction: ImeAction = ImeAction.Done,
    onDone: () -> Unit = {},
) {
    val c = LocalScamShieldColors.current
    Column(modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(label, style = SsType.label, color = c.ink)
        BasicTextField(
            value = value,
            onValueChange = onChange,
            singleLine = true,
            textStyle = style.copy(color = c.ink),
            cursorBrush = SolidColor(c.ink),
            keyboardOptions = KeyboardOptions(capitalization = caps, autoCorrectEnabled = false, imeAction = imeAction),
            keyboardActions = KeyboardActions(onDone = { onDone() }, onGo = { onDone() }),
            modifier = Modifier.fillMaxWidth().heightIn(min = MinTouch + 4.dp).semantics { contentDescription = label },
            decorationBox = { inner ->
                Box(
                    Modifier.fillMaxWidth().heightIn(min = MinTouch + 4.dp).background(c.surface, RoundedCornerShape(10.dp))
                        .border(1.dp, c.line2, RoundedCornerShape(10.dp)).padding(horizontal = 14.dp, vertical = 12.dp),
                    contentAlignment = Alignment.CenterStart,
                ) {
                    if (value.isEmpty()) Text(placeholder, style = style, color = c.ink3, modifier = Modifier.semantics { hideFromAccessibility() })
                    inner()
                }
            },
        )
    }
}

/**
 * "Check what will be shared": a bottom sheet over the screen (scrim closes it = "Don't share"). The blue box is
 * byte-for-byte the text that will be written. Nothing is written until "Share this report".
 */
@Composable
fun ReportSheet(r: ReportUi, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    val title = when (r.stage) {
        ReportStage.SHARING_OFF -> ReportCopy.OFF_TITLE
        ReportStage.SUCCESS -> ReportCopy.SUCCESS_TITLE
        ReportStage.ALREADY -> ReportCopy.ALREADY
        else -> ReportCopy.TITLE
    }
    Box(Modifier.fillMaxSize()) {
        Box(
            Modifier.fillMaxSize().background(c.ink.copy(alpha = 0.45f))
                .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClickLabel = ReportCopy.DONT) { actions.onReportClose() }
                .clearAndSetSemantics {},
        )
        Column(
            Modifier.align(Alignment.BottomCenter).fillMaxWidth().heightIn(max = 760.dp)
                .background(c.surface, RoundedCornerShape(topStart = 18.dp, topEnd = 18.dp))
                .semantics { paneTitle = title }
                .navigationBarsPadding().imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 14.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Box(Modifier.align(Alignment.CenterHorizontally).width(40.dp).height(4.dp).background(c.line2, RoundedCornerShape(2.dp)))
            Text(title, style = SsType.h2, color = c.ink, modifier = Modifier.semantics { heading(); liveRegion = LiveRegionMode.Polite })
            when (r.stage) {
                ReportStage.SHARING_OFF -> {
                    Text(ReportCopy.OFF_BODY, style = SsType.body, color = c.ink2)
                    PrimaryButton(ReportCopy.OPEN_PRIVACY, onClick = actions::onReportOpenPrivacy, icon = SsIcons.Lock, modifier = Modifier.fillMaxWidth())
                    GhostButton(ReportCopy.CLOSE, onClick = actions::onReportClose, modifier = Modifier.fillMaxWidth())
                }
                ReportStage.REFUSED -> {
                    Text(ReportCopy.REFUSED, style = SsType.body, color = c.ink2, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
                    GhostButton(ReportCopy.CLOSE, onClick = actions::onReportClose, modifier = Modifier.fillMaxWidth())
                }
                ReportStage.SUCCESS -> {
                    Text(ReportCopy.SUCCESS_BODY, style = SsType.body, color = c.ink2)
                    PrimaryButton(ReportCopy.SEE_BOARD, onClick = actions::onReportSeeBoard, modifier = Modifier.fillMaxWidth())
                    GhostButton(ReportCopy.DONE, onClick = actions::onReportClose, modifier = Modifier.fillMaxWidth())
                }
                ReportStage.ALREADY -> GhostButton(ReportCopy.DONE, onClick = actions::onReportClose, modifier = Modifier.fillMaxWidth())
                ReportStage.PREVIEW -> Preview(r, actions)
                ReportStage.CLOSED -> Unit
            }
        }
    }
}

@Composable
private fun Preview(r: ReportUi, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    CloudBox(ReportCopy.CAPTION, r.masked)
    Text(ReportCopy.LEGEND, style = SsType.meta, color = c.ink2)
    if (r.truncated) Text(ReportCopy.TOO_LONG, style = SsType.meta, color = c.ink2)
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        DetailLine(ReportCopy.KIND, L.categoryLabel(r.category))
        if (r.siteFixed) DetailLine(ReportCopy.WHERE, REPORT_SITE_CHIPS.first { it.first == r.site }.second)
        else ChipGroup<ReportSite?>(ReportCopy.WHERE, REPORT_SITE_CHIPS, r.site) { it?.let(actions::onReportSite) }
        DetailLine(ReportCopy.LANGUAGE, L.languageLabel(r.language))
    }
    Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        SsTextField(
            ReportCopy.HIDE_LABEL, r.hideField, actions::onReportHideField, ReportCopy.HIDE_PLACEHOLDER,
            modifier = Modifier.weight(1f), caps = KeyboardCapitalization.None, onDone = { actions.onReportHide() },
        )
        GhostButton(ReportCopy.HIDE_BUTTON, onClick = actions::onReportHide, enabled = r.hideField.trim().length >= 2)
    }
    if (r.residual.isNotEmpty()) {
        Text(tr("report.residual", "words" to r.residual.joinToString(", ")), style = SsType.meta, color = c.ink2)
    }
    Text(ReportCopy.NEVER, style = SsType.meta, color = c.ink3)
    val status = when {
        r.hasLongNumber -> ReportCopy.LONG_NUMBER
        !r.online -> ReportCopy.OFFLINE
        r.error != null -> ReportCopy.error(r.error)
        r.site == null -> ReportCopy.PICK_WHERE
        else -> null
    }
    if (status != null) {
        Notice(status, tone = if (r.site == null && !r.hasLongNumber && r.online && r.error == null) NoticeTone.PLAIN else NoticeTone.AMBER,
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
    }
    PrimaryButton(
        if (r.sending) ReportCopy.SHARING else if (r.error != null && r.error != com.scamshield.app.community.ReportWriteError.DENIED && r.online) ReportCopy.TRY_AGAIN else ReportCopy.SHARE,
        onClick = actions::onReportConfirm, enabled = r.canShare, icon = SsIcons.Cloud, modifier = Modifier.fillMaxWidth(),
    )
    GhostButton(ReportCopy.DONT, onClick = actions::onReportClose, modifier = Modifier.fillMaxWidth())
}

@Composable
private fun DetailLine(key: String, value: String) {
    val c = LocalScamShieldColors.current
    Row(Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(tr("report.detailKey", "key" to key), style = SsType.meta, color = c.ink2)
        Text(value, style = SsType.meta.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Medium), color = c.ink)
    }
}
