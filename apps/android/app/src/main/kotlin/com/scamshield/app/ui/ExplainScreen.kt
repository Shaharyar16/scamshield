package com.scamshield.app.ui

import com.scamshield.app.i18n.tr
import com.scamshield.app.ui.theme.headlineInset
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.hideFromAccessibility
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.unit.dp
import com.scamshield.app.check.CheckUiState
import com.scamshield.app.check.Copy
import com.scamshield.app.i18n.L
import com.scamshield.app.check.OpinionError
import com.scamshield.app.check.OpinionUi
import com.scamshield.app.check.curly
import com.scamshield.app.check.formatSwapFooter
import com.scamshield.app.check.headlineFor
import com.scamshield.app.check.reportStepsFor
import com.scamshield.app.ui.components.Band
import com.scamshield.app.ui.components.BandStyle
import com.scamshield.app.ui.components.BandedText
import com.scamshield.app.ui.components.Divider
import com.scamshield.app.ui.components.GhostButton
import com.scamshield.app.ui.components.NumberedRow
import com.scamshield.app.ui.components.PiiText
import com.scamshield.app.ui.components.PrimaryButton
import com.scamshield.app.ui.components.QuietButton
import com.scamshield.app.ui.components.SsIcon
import com.scamshield.app.ui.components.SsIcons
import com.scamshield.app.ui.components.StampSize
import com.scamshield.app.ui.components.Tag
import com.scamshield.app.ui.components.TagKind
import com.scamshield.app.ui.components.VerdictStamp
import com.scamshield.app.ui.theme.LocalScamShieldColors
import com.scamshield.app.ui.theme.SsType
import com.scamshield.app.ui.theme.forContent
import com.scamshield.core.CATEGORY_LABEL
import com.scamshield.core.Redaction
import com.scamshield.core.SecondOpinion
import com.scamshield.core.VERDICT_STAMP
import com.scamshield.core.Verdict
import com.scamshield.core.formatLatency
import com.scamshield.core.maskText

/**
 * "Explain in detail": phone layout of docs/design/03-explain.html. What stayed on the phone (original, masked
 * values highlighted yellow) above what went to Gemini (the exact masked payload, placeholders as blue chips),
 * then the cloud's answer with names and numbers swapped back on the phone (core secondOpinion unmasks locally).
 */
@Composable
fun ExplainScreen(s: CheckUiState, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    val op = s.opinion
    val redaction: Redaction = when (op) {
        is OpinionUi.Ready -> op.redaction
        is OpinionUi.Loading -> op.preview
        is OpinionUi.Failed -> op.preview ?: maskText(s.text, s.names, s.hidden)
        OpinionUi.Idle -> maskText(s.text, s.names, s.hidden)
    }
    val sentOut = op is OpinionUi.Ready || op is OpinionUi.Loading
    val refused = op is OpinionUi.Failed && op.error == OpinionError.PRIVACY
    val payload = (op as? OpinionUi.Ready)?.opinion?.maskedPayload ?: redaction.masked
    val nothingMasked = redaction.counts.isEmpty()
    val linkOnly = nothingMasked && redaction.masked != s.text

    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        TopBar(s.nano)
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            QuietButton(Copy.BACK, onClick = actions::onBack, icon = SsIcons.Back, color = c.ink2)
            if (s.origin == com.scamshield.app.history.CheckOrigin.SAMPLE) SampleBanner()
            Text(if (sentOut) Copy.EXPLAIN_H1_SENT else Copy.EXPLAIN_H1_WOULD, style = SsType.h1, color = c.ink, modifier = Modifier.headlineInset().semantics { heading() })
            Text(if (sentOut) Copy.EXPLAIN_SUB_SENT else Copy.EXPLAIN_SUB_WOULD, style = SsType.body, color = c.ink2)

            // What stayed on the phone.
            Column(
                Modifier.fillMaxWidth().background(c.surface, RoundedCornerShape(12.dp)).border(1.dp, c.line2, RoundedCornerShape(12.dp))
                    .padding(16.dp).semantics(mergeDescendants = true) { contentDescription = Copy.STAYED },
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    SsIcon(SsIcons.Phone, tint = c.green, size = 18.dp)
                    Text(Copy.STAYED, color = c.green, style = SsType.label)
                }
                PiiText(s.text, redaction.map.values)
            }
            Row(Modifier.padding(start = 14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                SsIcon(SsIcons.ArrowDown, tint = c.ink2, size = 20.dp)
                Text(if (linkOnly) Copy.ARROW_LINK else if (nothingMasked) Copy.ARROW_NOTHING else Copy.ARROW, style = SsType.meta, color = c.ink2)
            }
            if (refused) {
                Column(
                    Modifier.fillMaxWidth().background(c.surface, RoundedCornerShape(12.dp)).border(1.dp, c.line2, RoundedCornerShape(12.dp)).padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(Copy.NOTHING_SENT, style = SsType.label, color = c.ink)
                    Text(tr("explain.refused"), style = SsType.body, color = c.ink2)
                }
            } else {
                CloudBox(if (op is OpinionUi.Ready) Copy.SENT else Copy.WOULD_SEND, payload)
            }
            if (!nothingMasked) Legend()

            Answer(s, op, redaction, linkOnly, actions)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Legend() {
    val c = LocalScamShieldColors.current
    FlowRow(Modifier.padding(start = 4.dp), horizontalArrangement = Arrangement.spacedBy(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            val yellow = " ${tr("legend.yellow")} "
            BandedText(AnnotatedString(yellow), listOf(Band(0, yellow.length, c.pii, BandStyle.BOX)), SsType.meta, c.ink, Modifier.semantics { hideFromAccessibility() })
            Text(" ${Copy.LEGEND_PII}", style = SsType.meta, color = c.ink2, modifier = Modifier.semantics { contentDescription = tr("legend.yellowA11y", "what" to Copy.LEGEND_PII) })
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            val blue = " ${tr("legend.blue")} "
            BandedText(AnnotatedString(blue), listOf(Band(0, blue.length, c.cloudWash, BandStyle.BOX)), SsType.meta, c.cloud, Modifier.semantics { hideFromAccessibility() })
            Text(" ${Copy.LEGEND_MASK}", style = SsType.meta, color = c.ink2, modifier = Modifier.semantics { contentDescription = tr("legend.blueA11y", "what" to Copy.LEGEND_MASK) })
        }
    }
}

@Composable
private fun Answer(s: CheckUiState, op: OpinionUi, redaction: Redaction, linkOnly: Boolean, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    Column(
        Modifier.fillMaxWidth().background(c.surface, RoundedCornerShape(14.dp)).border(1.dp, c.line, RoundedCornerShape(14.dp)).padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        when (op) {
            is OpinionUi.Loading -> {
                Tag(Copy.OPINION_TAG, TagKind.CLOUD, icon = SsIcons.Cloud)
                val secs = elapsedSeconds(op.startedAtMs, true)
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    CircularProgressIndicator(modifier = Modifier.size(20.dp), color = c.cloud, strokeWidth = 2.5.dp, trackColor = c.sunk)
                    Text(Copy.OPINION_LOADING, style = SsType.body, color = c.ink, modifier = Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite })
                    Text(tr("check.secs", "n" to secs), style = SsType.bodyMedium, color = c.ink2, modifier = Modifier.semantics { hideFromAccessibility() })
                }
                if (secs >= 8) Text(Copy.OPINION_SLOW, style = SsType.meta, color = c.ink2)
            }
            is OpinionUi.Ready -> Ready(s, op.opinion, redaction, linkOnly)
            is OpinionUi.Failed -> Failed(s, op.error, actions)
            OpinionUi.Idle -> {
                Text(Copy.OPINION_NOT_SENT, style = SsType.h2, color = c.ink, modifier = Modifier.semantics { heading() })
                Text(Copy.ASK_FIRST, style = SsType.body, color = c.ink2)
                PrimaryButton(Copy.OPINION_ASK, onClick = actions::onRetryOpinion, icon = SsIcons.Cloud, modifier = Modifier.fillMaxWidth())
                GhostButton(Copy.BACK, onClick = actions::onBack, modifier = Modifier.fillMaxWidth())
            }
        }
    }
}

@Composable
private fun Ready(s: CheckUiState, op: SecondOpinion, redaction: Redaction, linkOnly: Boolean) {
    val c = LocalScamShieldColors.current
    val first = s.result
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Tag(Copy.OPINION_TAG, TagKind.CLOUD, icon = SsIcons.Cloud)
        VerdictStamp(op.verdict, op.confidence, size = StampSize.MINI, modifier = Modifier.padding(8.dp))
    }
    Text(tr("explain.answered", "in" to L.formatLatencyIn(op.latencyMs.toDouble()), "category" to L.categoryLabel(op.category)), style = SsType.meta, color = c.ink2)
    if (first != null && op.verdict != first.verdict) {
        val key = when (op.verdict) { Verdict.SCAM -> "explain.thinksScam"; Verdict.SUSPICIOUS -> "explain.thinksCheck"; Verdict.SAFE -> "explain.thinksSafe" }
        Text(tr(key, "first" to L.verdictStamp(first.verdict)), style = SsType.body, color = c.ink)
    }
    Text(curly(op.title), style = SsType.h2.forContent(op.title), color = c.ink, modifier = Modifier.semantics { heading(); liveRegion = LiveRegionMode.Polite })
    // Gemini's words are read as shown (already unmasked on the phone; masked again if the only voice is online).
    ReadAloud("explain@${System.identityHashCode(op)}", s.names + s.hidden) { opinionSpeech(op) }
    if (op.explanation.isNotBlank()) Text(curly(op.explanation), style = SsType.body.forContent(op.explanation), color = c.ink2)
    if (op.steps.isNotEmpty()) {
        Text(Copy.STEPS_HEADING.getValue(op.verdict), style = SsType.h3, color = c.ink, modifier = Modifier.semantics { heading() })
        Column {
            op.steps.forEachIndexed { i, step ->
                Divider()
                NumberedRow(i + 1, curly(step), c.ink, circle = true)
            }
        }
    }
    if (op.verdict != Verdict.SAFE) {
        Text(Copy.REPORT_IT, style = SsType.h3, color = c.ink, modifier = Modifier.semantics { heading() })
        // Our own generic wording, plain text, never links (the model's reportTo is not shown).
        Column {
            for (row in reportStepsFor(op.category)) {
                Divider()
                Row(Modifier.fillMaxWidth().padding(vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Box(Modifier.padding(top = 10.dp).size(6.dp).background(c.ink2, RoundedCornerShape(3.dp)))
                    Text(row, style = SsType.body, color = c.ink)
                }
            }
        }
    }
    Divider()
    Text(
        formatSwapFooter(redaction.counts) ?: if (linkOnly) Copy.LINK_ONLY_FOOTER else Copy.NO_MASK_FOOTER,
        style = SsType.meta, color = c.ink2,
    )
}

@Composable
private fun Failed(s: CheckUiState, e: OpinionError, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    val (title, body) = when (e) {
        OpinionError.OFFLINE -> Copy.OPINION_OFFLINE_TITLE to Copy.OPINION_OFFLINE_BODY
        OpinionError.DISABLED -> Copy.OPINION_OFF_TITLE to Copy.OPINION_OFF_BODY
        OpinionError.PRIVACY -> Copy.OPINION_PRIVACY_TITLE to Copy.OPINION_PRIVACY_BODY
        OpinionError.LIMIT -> Copy.OPINION_ERR_TITLE to Copy.CLOUD_LIMIT
        OpinionError.BUSY -> Copy.OPINION_ERR_TITLE to Copy.CLOUD_BUSY
        OpinionError.CLOUD -> Copy.OPINION_ERR_TITLE to Copy.OPINION_ERR_BODY
    }
    Text(title, style = SsType.h2, color = c.ink, modifier = Modifier.semantics { heading(); liveRegion = LiveRegionMode.Polite })
    Text(body, style = SsType.body, color = c.ink2)
    val first = s.result
    // Never end on the error alone: the phone's verdict and its next step still stand (web QA1-P0-04).
    if (first != null && first.verdict != Verdict.SAFE) {
        Text(tr("explain.stillStands", "verdict" to L.verdictStamp(first.verdict), "next" to curly(headlineFor(first))), style = SsType.bodyMedium, color = c.ink)
    }
    // A daily limit gets no retry button (no retry loop); a busy or failed call can be tried again by hand.
    if (e == OpinionError.BUSY || e == OpinionError.CLOUD || (e == OpinionError.OFFLINE && s.online)) {
        PrimaryButton(Copy.TRY_AGAIN, onClick = actions::onRetryOpinion, modifier = Modifier.fillMaxWidth())
    }
    GhostButton(Copy.BACK, onClick = actions::onBack, modifier = Modifier.fillMaxWidth())
}
