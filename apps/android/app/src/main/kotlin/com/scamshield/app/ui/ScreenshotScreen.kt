package com.scamshield.app.ui

import com.scamshield.app.i18n.tr
import com.scamshield.app.ui.theme.headlineInset
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.hideFromAccessibility
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.scamshield.app.check.Copy
import com.scamshield.app.i18n.L
import com.scamshield.core.SCREENSHOT_FALLBACK_ADVICE
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.check.curly
import com.scamshield.app.shot.ScreenshotUiState
import com.scamshield.app.shot.ShotPhase
import com.scamshield.app.ui.components.Divider
import com.scamshield.app.ui.components.GhostButton
import com.scamshield.app.ui.components.PrimaryButton
import com.scamshield.app.ui.components.QuietButton
import com.scamshield.app.ui.components.SsIcon
import com.scamshield.app.ui.components.SsIcons
import com.scamshield.app.ui.components.Tag
import com.scamshield.app.ui.components.TagKind
import com.scamshield.app.ui.components.VerdictStamp
import com.scamshield.app.ui.theme.LocalScamShieldColors
import com.scamshield.app.ui.theme.SsType
import com.scamshield.app.ui.theme.forContent
import com.scamshield.core.ScreenshotResult
import com.scamshield.core.Verdict
import com.scamshield.core.formatLatency
import com.scamshield.core.screenshotStamp

// Screenshot check on a phone (docs/design/06-screenshot.html, one column): the picture, the amber "Check first"
// stamp (always, a screenshot is never proof of payment), numbered findings, "Do this instead", where it ran.

/**
 * The line under the title must match the path the picture takes. Gemini Nano looks at the picture only when it
 * is on this phone (CHECKING, its RESULT or ERROR); otherwise ML Kit reads the words on the phone.
 */
fun screenshotSubtitle(phase: ShotPhase, nano: NanoStatus): String = when (phase) {
    ShotPhase.CHECKING, ShotPhase.RESULT, ShotPhase.ERROR -> Copy.SHOT_SUB_NANO
    ShotPhase.READING, ShotPhase.NO_TEXT -> Copy.SHOT_OCR_LINE
    ShotPhase.PREPARING, ShotPhase.BAD_IMAGE, ShotPhase.IDLE -> if (nano == NanoStatus.AVAILABLE) Copy.SHOT_SUB_NANO else Copy.SHOT_OCR_LINE
}

@Composable
fun ScreenshotScreen(s: ScreenshotUiState, nano: NanoStatus, thumbnail: ImageBitmap?, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        TopBar(nano)
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            QuietButton(Copy.SHOT_BACK, onClick = actions::onShotClose, icon = SsIcons.Back)
            Text(Copy.SHOT_TITLE, style = SsType.h1, color = c.ink, modifier = Modifier.headlineInset().semantics { heading() })
            Text(screenshotSubtitle(s.phase, nano), style = SsType.body, color = c.ink2)
            if (thumbnail != null) ScreenshotThumb(thumbnail, Modifier.fillMaxWidth(), maxHeight = 340.dp)
            when (s.phase) {
                ShotPhase.PREPARING -> Working(Copy.SHOT_PREPARING, s.startedAtMs, local = false)
                ShotPhase.READING -> Working(Copy.SHOT_READING, s.startedAtMs, local = false)
                ShotPhase.CHECKING -> Working(Copy.SHOT_CHECKING, s.startedAtMs, local = true)
                ShotPhase.RESULT -> s.result?.let { ShotResult(it, actions) }
                ShotPhase.NO_TEXT -> Problem(Copy.SHOT_NO_TEXT_TITLE, Copy.SHOT_NO_TEXT_BODY) {
                    PrimaryButton(Copy.SHOT_TYPE, onClick = actions::onShotClose, modifier = Modifier.fillMaxWidth())
                }
                ShotPhase.BAD_IMAGE -> Problem(Copy.SHOT_BAD_TITLE, Copy.SHOT_BAD_BODY) {
                    PrimaryButton(Copy.SHOT_TYPE, onClick = actions::onShotClose, modifier = Modifier.fillMaxWidth())
                }
                ShotPhase.ERROR -> Problem(
                    if (s.timedOut) Copy.SHOT_TIMEOUT_TITLE else Copy.SHOT_ERR_TITLE,
                    if (s.timedOut) Copy.SHOT_TIMEOUT_BODY else Copy.SHOT_ERR_BODY,
                ) {
                    PrimaryButton(Copy.TRY_AGAIN, onClick = actions::onShotRetry, modifier = Modifier.fillMaxWidth())
                    GhostButton(Copy.SHOT_READ_WORDS, onClick = actions::onShotReadWords, modifier = Modifier.fillMaxWidth())
                    GhostButton(Copy.SHOT_TYPE, onClick = actions::onShotClose, modifier = Modifier.fillMaxWidth())
                }
                ShotPhase.IDLE -> Unit
            }
        }
    }
}

/** The shared picture, small and quiet (sunk frame). Described for TalkBack. */
@Composable
fun ScreenshotThumb(bitmap: ImageBitmap, modifier: Modifier = Modifier, maxHeight: Dp = 180.dp) {
    val c = LocalScamShieldColors.current
    Box(
        modifier.background(c.sunk, RoundedCornerShape(12.dp)).border(1.dp, c.line, RoundedCornerShape(12.dp)).padding(8.dp),
        contentAlignment = Alignment.Center,
    ) {
        Image(
            bitmap, contentDescription = tr("shot.a11y"), contentScale = ContentScale.Fit,
            modifier = Modifier.heightIn(max = maxHeight).clip(RoundedCornerShape(6.dp)),
        )
    }
}

@Composable
private fun Working(line: String, startedAtMs: Long, local: Boolean) {
    val c = LocalScamShieldColors.current
    val secs = elapsedSeconds(startedAtMs, true)
    Column(
        Modifier.fillMaxWidth().background(c.surface, RoundedCornerShape(12.dp)).border(1.dp, c.line, RoundedCornerShape(12.dp)).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            CircularProgressIndicator(modifier = Modifier.size(20.dp), color = c.green, strokeWidth = 2.5.dp, trackColor = c.sunk)
            Text(line, style = SsType.body, color = c.ink, modifier = Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite })
            if (secs >= 3) Text(tr("check.secs", "n" to secs), style = SsType.bodyMedium, color = c.ink2, modifier = Modifier.semantics { hideFromAccessibility() })
        }
        Tag(if (local) tr("shot.tagNano") else tr("tag.onThisPhone"), TagKind.LOCAL, icon = SsIcons.Phone)
    }
}

@Composable
private fun ShotResult(r: ScreenshotResult, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    val stamp = L.screenshotStamp(r.editSignal)
    // Always the amber stamp: the verdict passed in is SUSPICIOUS only to pick "Check first" in amber.
    VerdictStamp(Verdict.SUSPICIOUS, r.confidence, small = stamp.small, landKey = r, modifier = Modifier.padding(start = 10.dp, top = 8.dp, bottom = 4.dp))
    Text(
        curly(if (r.verdict == Verdict.SAFE) Copy.SHOT_SAFE_HEADING else if (r.advice == SCREENSHOT_FALLBACK_ADVICE) Copy.SHOT_FALLBACK_ADVICE else r.advice), style = SsType.h2.forContent(if (r.verdict == Verdict.SAFE) Copy.SHOT_SAFE_HEADING else if (r.advice == SCREENSHOT_FALLBACK_ADVICE) Copy.SHOT_FALLBACK_ADVICE else r.advice), color = c.ink,
        modifier = Modifier.semantics { heading(); liveRegion = LiveRegionMode.Polite },
    )
    ReadAloud("shot@${System.identityHashCode(r)}", emptyList()) { l -> screenshotSpeech(r, l) }
    if (r.findings.isNotEmpty()) {
        Column {
            Divider()
            r.findings.forEachIndexed { i, f ->
                Row(Modifier.fillMaxWidth().padding(vertical = 12.dp).semantics(mergeDescendants = true) {}, verticalAlignment = Alignment.Top) {
                    // Ink on amber: the white of the mockup is too faint (about 2.2:1) for older eyes.
                    Box(Modifier.padding(top = 1.dp).size(26.dp).background(c.amberInk, CircleShape), contentAlignment = Alignment.Center) {
                        Text("${i + 1}", color = c.ink, style = SsType.Latin.meta.copy(fontWeight = FontWeight.SemiBold))
                    }
                    Box(Modifier.width(12.dp))
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(curly(f.finding), style = SsType.body.forContent(f.finding), color = c.ink)
                        if (f.why.isNotEmpty()) Text(curly(f.why), style = SsType.meta.forContent(f.why), color = c.ink2)
                    }
                }
                Divider()
            }
        }
    }
    DoThisInstead()
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
        Tag(tr("tag.checkedOnPhone"), TagKind.LOCAL, icon = SsIcons.Phone)
        Text(L.formatLatencyIn(r.latencyMs.toDouble()), style = SsType.meta, color = c.ink2)
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
        SsIcon(SsIcons.Phone, tint = c.green, size = 18.dp, modifier = Modifier.padding(top = 2.dp))
        Text(tr("shot.neverLeft"), style = SsType.meta, color = c.ink2)
    }
    GhostButton(Copy.SHOT_ANOTHER, onClick = actions::onShotClose, modifier = Modifier.fillMaxWidth())
}

/** "Do this instead": the one plain next step for any payment screenshot. */
@Composable
fun DoThisInstead() {
    val c = LocalScamShieldColors.current
    Text(
        buildAnnotatedString {
            withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(Copy.SHOT_DO_INSTEAD_LEAD) }
            append(" ")
            append(Copy.SHOT_DO_INSTEAD)
        },
        style = SsType.body,
        color = c.amberText,
        modifier = Modifier.fillMaxWidth().background(c.amberWash, RoundedCornerShape(10.dp)).padding(horizontal = 16.dp, vertical = 14.dp),
    )
}

@Composable
private fun Problem(title: String, body: String, buttons: @Composable () -> Unit) {
    val c = LocalScamShieldColors.current
    Column(
        Modifier.fillMaxWidth().background(c.surface, RoundedCornerShape(12.dp)).border(1.dp, c.line, RoundedCornerShape(12.dp)).padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(title, style = SsType.h2, color = c.ink, modifier = Modifier.semantics { heading(); liveRegion = LiveRegionMode.Assertive })
        Text(body, style = SsType.body, color = c.ink2)
        buttons()
    }
}
