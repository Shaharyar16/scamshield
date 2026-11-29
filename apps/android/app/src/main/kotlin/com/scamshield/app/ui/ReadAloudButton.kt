package com.scamshield.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.scamshield.app.check.CheckUiState
import com.scamshield.app.check.curly
import com.scamshield.app.check.headlineFor
import com.scamshield.app.i18n.AppLang
import com.scamshield.app.i18n.localFlagReason
import com.scamshield.app.i18n.tr
import com.scamshield.app.i18n.trIn
import com.scamshield.app.read.ReadAloudController
import com.scamshield.app.ui.components.GhostButton
import com.scamshield.app.ui.components.Notice
import com.scamshield.app.ui.components.NoticeTone
import com.scamshield.app.ui.components.QuietButton
import com.scamshield.app.ui.components.SsIcons
import com.scamshield.app.ui.theme.LocalScamShieldColors
import com.scamshield.app.ui.theme.SsType
import com.scamshield.core.CheckResult
import com.scamshield.core.PlacedFlag
import com.scamshield.core.SCREENSHOT_FALLBACK_ADVICE
import com.scamshield.core.ScreenshotResult
import com.scamshield.core.SecondOpinion
import com.scamshield.core.Source
import com.scamshield.core.SpokenInput
import com.scamshield.core.SpokenKind
import com.scamshield.core.UiLang
import com.scamshield.core.Verdict
import com.scamshield.core.labelsFor

/** The app's one reader (MainActivity provides it). Null = no button (tests, previews). */
val LocalReadAloud = staticCompositionLocalOf<ReadAloudController?> { null }

/**
 * "Read this to me" under a verdict's heading (Phase 9.2, web `ReadAloud.tsx`). Toggles to "Stop reading"; stops when
 * this part of the screen leaves (a new check, another screen) and when the UI language changes. No Urdu voice: a calm
 * note with "Read in English instead" (when an English voice exists) and "Open speech settings". No engine: nothing.
 * [build] says what the screen shows, in a given language (the UI language, or English for "Read in English instead").
 */
@Composable
fun ReadAloud(owner: String, names: List<String>, build: (UiLang) -> SpokenInput) {
    val ra = LocalReadAloud.current ?: return
    val lang = AppLang.current
    DisposableEffect(ra, owner) { onDispose { ra.stopFor(owner) } }
    LaunchedEffect(ra, owner, lang) { ra.resetFor(owner) }
    val ui = ra.ui
    if (!ui.supported) return
    val c = LocalScamShieldColors.current
    val reading = ui.reading == owner
    val missing = ui.missing?.takeIf { it.owner == owner }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        GhostButton(
            if (reading) tr("read.stop") else tr("read.button"),
            icon = if (reading) SsIcons.Stop else SsIcons.Speaker,
            onClick = { ra.toggle(owner, lang, names, build) },
        )
        if (ui.onlineFor == owner && missing == null) Text(tr("read.online"), style = SsType.meta, color = c.ink2)
        if (missing != null) {
            Notice(
                if (missing.lang == UiLang.UR) tr("read.noUrdu") else tr("read.noVoice"),
                tone = NoticeTone.PLAIN,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            ) {
                if (missing.englishAvailable) {
                    GhostButton(tr("read.inEnglish"), icon = SsIcons.Speaker, onClick = { ra.start(owner, UiLang.EN, names, build) }, modifier = Modifier.fillMaxWidth())
                }
                QuietButton(tr("read.openSettings"), onClick = ra::openSpeechSettings, icon = SsIcons.Gears)
            }
        }
    }
}

/** What the Check slip shows, in [l] (web VerdictSlip `speech`). */
fun checkSpeech(s: CheckUiState, r: CheckResult, flags: List<PlacedFlag>, l: UiLang): SpokenInput {
    val labels = labelsFor(l)
    val small = s.payment?.let { labels.screenshotStamp(it.edit).small } ?: if (r.source == Source.RULES) trIn(l, "stamp.quickCheck") else null
    val heading = if (s.payment != null) trIn(l, "check.shotFallbackAdvice") else headlineFor(r, l)
    return SpokenInput(
        verdict = r.verdict,
        confidence = r.confidence,
        category = r.category,
        stampSmall = small,
        nextStep = curly(heading),
        detail = if (s.payment != null) doThisInstead(l) else null,
        reasons = flags.map { curly(localFlagReason(it.reason, l)) },
    )
}

/** What the screenshot result shows, in [l] (web ScreenshotCheck). */
fun screenshotSpeech(r: ScreenshotResult, l: UiLang): SpokenInput = SpokenInput(
    kind = SpokenKind.SCREENSHOT,
    verdict = r.verdict,
    confidence = r.confidence,
    editSignal = r.editSignal,
    nextStep = curly(
        when {
            r.verdict == Verdict.SAFE -> trIn(l, "check.shotSafeHeading")
            r.advice == SCREENSHOT_FALLBACK_ADVICE -> trIn(l, "check.shotFallbackAdvice")
            else -> r.advice
        },
    ),
    reasons = r.findings.map { curly(if (it.why.isNotEmpty()) "${sentenceEnd(it.finding)} ${it.why}" else it.finding) },
    detail = doThisInstead(l),
)

/** What the second-opinion answer shows: Gemini's title, explanation and steps (model words as returned). */
fun opinionSpeech(op: SecondOpinion): SpokenInput = SpokenInput(
    verdict = op.verdict,
    confidence = op.confidence,
    category = op.category,
    nextStep = curly(op.title),
    detail = op.explanation.takeIf { it.isNotBlank() }?.let(::curly),
    steps = op.steps.map(::curly),
)

private fun doThisInstead(l: UiLang) = "${trIn(l, "check.shotDoInsteadLead")} ${trIn(l, "check.shotDoInstead")}"

private val URDU = Regex("[؀-ۿ]")

/** web ScreenshotCheck `sentenceEnd`: a finding ends with a full stop in its own script before its "why". */
internal fun sentenceEnd(s: String): String {
    val t = s.trim()
    return if (Regex("[.!?۔؟]$").containsMatchIn(t)) t else t + if (URDU.containsMatchIn(s)) "۔" else "."
}
