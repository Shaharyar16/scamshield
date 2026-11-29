package com.scamshield.app.ui

import com.scamshield.app.i18n.tr
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import kotlinx.coroutines.delay
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.hideFromAccessibility
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.scamshield.app.check.Copy
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.check.curly
import com.scamshield.app.check.headlineFor
import com.scamshield.app.check.notCheckedYet
import com.scamshield.app.history.CheckOrigin
import com.scamshield.app.history.CheckRecord
import com.scamshield.app.history.HistoryFilter
import com.scamshield.app.history.NOT_KEPT
import com.scamshield.app.history.SCREENSHOT_SNIPPET
import com.scamshield.app.history.stampSmallInUiLang
import com.scamshield.app.i18n.L
import com.scamshield.app.i18n.localFlagReason
import com.scamshield.app.ui.theme.inUiLang
import com.scamshield.app.history.categoryLabel
import com.scamshield.app.history.filtered
import com.scamshield.app.history.flags
import com.scamshield.app.history.formatWhen
import com.scamshield.app.history.originValue
import com.scamshield.app.history.quickReasonValue
import com.scamshield.app.history.sourceValue
import com.scamshield.app.history.toResult
import com.scamshield.app.history.verdictValue
import com.scamshield.app.ui.components.Card
import com.scamshield.app.ui.components.Divider
import com.scamshield.app.ui.components.GhostButton
import com.scamshield.app.ui.components.Meter
import com.scamshield.app.ui.components.MaskedText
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
import com.scamshield.app.ui.components.toneColor
import com.scamshield.app.ui.theme.Bitter
import com.scamshield.app.ui.theme.LocalScamShieldColors
import com.scamshield.app.ui.theme.SsType
import com.scamshield.app.ui.theme.forContent
import com.scamshield.core.Source
import com.scamshield.core.VERDICT_STAMP
import com.scamshield.core.VERDICT_TONE
import com.scamshield.core.Verdict
import com.scamshield.core.confidenceLabel
import com.scamshield.core.formatLatency

/** "Now" for relative dates; screenshot tests pin it with LocalFixedNow. */
@Composable
private fun now(): Long = LocalFixedNow.current ?: System.currentTimeMillis()

private val VERDICTS: List<Pair<Verdict?, String>> get() = listOf<Pair<Verdict?, String>>(null to tr("filter.all")) + listOf(Verdict.SCAM, Verdict.SUSPICIOUS, Verdict.SAFE).map { it to L.verdictStamp(it) }
private val SOURCES: List<Pair<Source?, String>> get() = listOf(null to tr("filter.any"), Source.ON_DEVICE to tr("tag.onThisPhone"), Source.CLOUD to tr("tag.cloudMasked"), Source.RULES to tr("stamp.quickCheck"))
private val ORIGINS: List<Pair<CheckOrigin?, String>> get() = listOf<Pair<CheckOrigin?, String>>(null to tr("filter.anywhere")) + CheckOrigin.entries.map { it to it.label }

@Composable
fun HistoryScreen(h: HistoryUi, nano: NanoStatus, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    val nowMs = now()
    val shown = h.records.filtered(h.filter)
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        TopBar(nano)
        Box(Modifier.fillMaxSize()) {
        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 16.dp, vertical = 20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            item { PageTitle(tr("history.title"), tr("history.sub")) }
            if (h.deleted && h.records.isEmpty()) {
                item { Text(tr("history.deleted"), style = SsType.bodyMedium, color = c.ink, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) }
            }
            if (h.records.isEmpty()) {
                item { EmptyHistory(actions) }
                return@LazyColumn
            }
            item { SearchBox(h.filter.query) { actions.onHistoryFilter(h.filter.copy(query = it)) } }
            item {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    QuietButton(
                        when {
                            h.filtersOpen -> tr("history.hideFilters")
                            h.filter.active > 0 -> tr("history.showFiltersOn", "n" to h.filter.active)
                            else -> tr("history.showFilters")
                        },
                        onClick = actions::onToggleFilters, icon = SsIcons.Gears,
                    )
                    if (h.filtersOpen) {
                        ChipGroup(tr("history.fVerdict"), VERDICTS, h.filter.verdict) { actions.onHistoryFilter(h.filter.copy(verdict = it)) }
                        ChipGroup(tr("history.fWhere"), SOURCES, h.filter.source) { actions.onHistoryFilter(h.filter.copy(source = it)) }
                        ChipGroup(tr("history.fFrom"), ORIGINS, h.filter.origin) { actions.onHistoryFilter(h.filter.copy(origin = it)) }
                    }
                }
            }
            item {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(
                        if (shown.size == 1) tr("history.countOne") else tr("history.countMany", "n" to shown.size), style = SsType.bodyMedium, color = c.ink,
                        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                    )
                    QuietButton(tr("history.deleteAll"), onClick = actions::onAskDeleteAll, color = c.red)
                }
            }
            if (shown.isEmpty()) {
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        val q = h.filter.query.trim()
                        if (q.isNotEmpty() && h.filter.active == 0) {
                            Text(
                                tr("history.noMatch", "q" to q),
                                style = SsType.body, color = c.ink,
                            )
                        } else {
                            Text(tr("history.noFilterMatch"), style = SsType.body, color = c.ink)
                        }
                        GhostButton(tr("history.clearFilters"), onClick = { actions.onHistoryFilter(HistoryFilter()) })
                    }
                }
            } else {
                item { Divider() }
                items(shown, key = { it.id }) { r ->
                    HistoryRow(r, nowMs) { actions.onOpenRecord(r.id) }
                    Divider()
                }
            }
            // Room for the undo bar, so it never covers the last row.
            if (h.undoDeleted) item { VSpace(72.dp) }
        }
        if (h.undoDeleted) UndoBar(actions, Modifier.align(Alignment.BottomCenter))
        }
    }
}

/** "Check deleted. Undo" (QA7-P2-03): quiet, at the bottom of the list, gone after 10 s or when the user moves on. */
@Composable
private fun UndoBar(actions: CheckActions, modifier: Modifier = Modifier) {
    val c = LocalScamShieldColors.current
    LaunchedEffect(Unit) {
        delay(10_000)
        actions.onDismissUndo()
    }
    Row(
        modifier
            .padding(horizontal = 16.dp, vertical = 12.dp)
            .fillMaxWidth()
            .background(c.ink, RoundedCornerShape(10.dp))
            .padding(start = 16.dp, end = 4.dp)
            .heightIn(min = 52.dp)
            .semantics(mergeDescendants = false) { liveRegion = LiveRegionMode.Polite },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(tr("history.undoLine"), style = SsType.bodyMedium, color = c.surface, modifier = Modifier.weight(1f))
        QuietButton(tr("history.undo"), onClick = actions::onUndoDelete, color = c.surface)
    }
}

@Composable
private fun EmptyHistory(actions: CheckActions) {
    val c = LocalScamShieldColors.current
    Card {
        Text(tr("history.emptyTitle"), style = SsType.h2, color = c.ink, modifier = Modifier.semantics { heading() })
        VSpace(8.dp)
        Text(
            tr("history.emptyBody"),
            style = SsType.body, color = c.ink2,
        )
        VSpace(14.dp)
        PrimaryButton(tr("board.checkAMessage"), onClick = { actions.onTab(Tab.CHECK) }, modifier = Modifier.fillMaxWidth())
    }
}

@Composable
private fun SearchBox(value: String, onChange: (String) -> Unit) {
    val c = LocalScamShieldColors.current
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(tr("history.search"), style = SsType.label, color = c.ink)
        BasicTextField(
            value = value,
            onValueChange = onChange,
            singleLine = true,
            textStyle = SsType.body.copy(color = c.ink),
            cursorBrush = SolidColor(c.ink),
            modifier = Modifier.fillMaxWidth().semantics { contentDescription = tr("history.search") },
            decorationBox = { inner ->
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 52.dp).background(c.surface, RoundedCornerShape(10.dp))
                        .border(1.dp, c.line2, RoundedCornerShape(10.dp)).padding(horizontal = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    SsIcon(SsIcons.Quick, tint = c.ink2, size = 18.dp)
                    Box(Modifier.weight(1f)) {
                        if (value.isEmpty()) Text(tr("history.searchHint"), style = SsType.body, color = c.ink3, modifier = Modifier.semantics { hideFromAccessibility() })
                        inner()
                    }
                }
            },
        )
    }
}

/** Where it was checked, as a tag (never colour alone). */
@Composable
internal fun SourceTag(r: CheckRecord) = when (r.sourceValue) {
    Source.ON_DEVICE -> Tag(tr("tag.checkedOnPhone"), TagKind.LOCAL, icon = SsIcons.Phone)
    Source.CLOUD -> Tag(tr("tag.cloudMasked"), TagKind.CLOUD, icon = SsIcons.Cloud)
    Source.RULES -> Tag(tr("stamp.quickCheck"), TagKind.NEUTRAL, icon = SsIcons.Quick)
}

private fun sourceWords(r: CheckRecord) = when (r.sourceValue) {
    Source.ON_DEVICE -> tr("history.srcDevice")
    Source.CLOUD -> tr("history.srcCloud")
    Source.RULES -> tr("history.srcQuick")
}

/** Not a real verdict: the quick check was kept although a model should have read the message. */
private fun unchecked(r: CheckRecord) = notCheckedYet(r.toResult(), r.quickReasonValue != null)

@Composable
private fun RowStamp(r: CheckRecord) {
    if (unchecked(r)) Tag(tr("tag.notCheckedYet"), TagKind.NEUTRAL)
    else VerdictStamp(r.verdictValue, r.confidence, size = StampSize.MINI, modifier = Modifier.padding(6.dp))
}

@Composable
private fun HistoryRow(r: CheckRecord, nowMs: Long, onOpen: () -> Unit) {
    val c = LocalScamShieldColors.current
    val whenText = formatWhen(r.createdAt, nowMs, use24Hour = use24Hour())
    val verdictWord = if (unchecked(r)) tr("tag.notCheckedYet") else L.verdictStamp(r.verdictValue)
    val a11y = tr("history.rowA11y", "verdict" to verdictWord, "category" to r.categoryLabel, "when" to whenText, "origin" to r.originValue.label.lowercase(), "source" to sourceWords(r))
    Column(
        Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClickLabel = tr("history.openA11y"), onClick = onOpen)
            .clearAndSetSemantics { contentDescription = a11y }
            .padding(vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            RowStamp(r)
            Text(r.categoryLabel, style = SsType.h3.copy(fontFamily = Bitter).inUiLang(), color = c.ink, modifier = Modifier.weight(1f))
        }
        if (r.snippet == NOT_KEPT) Text(Copy.NOT_KEPT, style = SsType.meta, color = c.ink2)
        else if (r.snippet == SCREENSHOT_SNIPPET) Text(tr("history.shotSnippet"), style = SsType.meta, color = c.ink2)
        else MaskedText(r.snippet, style = SsType.contentMeta.copy(color = c.ink2))
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(tr("history.whenOrigin", "when" to whenText, "origin" to r.originValue.label), style = SsType.meta, color = c.ink2, modifier = Modifier.weight(1f, fill = false))
            SourceTag(r)
        }
    }
}

/** A past check, read-only: the slip as it was, with the masked message. */
@Composable
fun HistoryDetail(r: CheckRecord, nano: NanoStatus, actions: CheckActions, communityEnabled: Boolean = true) {
    val c = LocalScamShieldColors.current
    val result = r.toResult()
    val unchecked = unchecked(r)
    val accent = if (unchecked) c.line2 else toneColor(VERDICT_TONE.getValue(r.verdictValue))
    val flags = r.flags
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        TopBar(nano)
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp),
        ) {
            QuietButton(tr("history.back"), onClick = actions::onCloseRecord, icon = SsIcons.Back)
            Text(
                tr("history.checkedAt", "when" to formatWhen(r.createdAt, now(), use24Hour = use24Hour()).replaceFirstChar { it.lowercase() }, "origin" to r.originValue.label),
                style = SsType.meta, color = c.ink2,
            )
            Slip(accent) {
                if (unchecked) {
                    Tag(tr("tag.notCheckedYet"), TagKind.NEUTRAL, icon = SsIcons.Quick)
                } else {
                    val small = r.stampSmall?.let(::stampSmallInUiLang) ?: if (r.sourceValue == Source.RULES) tr("stamp.quickCheck") else null
                    VerdictStamp(r.verdictValue, r.confidence, small = small, landKey = r.id, modifier = Modifier.padding(start = 10.dp, top = 8.dp, bottom = 10.dp))
                }
                Text(r.categoryLabel, style = SsType.meta, color = c.ink2)
                Text(
                    curly(if (unchecked) Copy.NOT_CHECKED else headlineFor(result)), style = SsType.h2.forContent(if (unchecked) Copy.NOT_CHECKED else headlineFor(result)), color = c.ink,
                    modifier = Modifier.semantics { heading() },
                )
                if (r.quickReasonValue != null) Text(tr("history.quickOnly"), style = SsType.body, color = c.ink2)
                if (r.sourceValue != Source.RULES && r.verdictValue != Verdict.SAFE) {
                    Meter(r.confidence, accent, if (r.verdictValue == Verdict.SUSPICIOUS) tr("meter.notSure") else L.confidenceLabel(r.confidence))
                }
                if (flags.isNotEmpty()) {
                    Column {
                        Divider()
                        flags.forEachIndexed { i, f ->
                            NumberedRow(i + 1, curly(localFlagReason(f.reason)), c.red)
                            Divider()
                        }
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                    SourceTag(r)
                    Text(if (r.sourceValue == Source.RULES) tr("check.instantly") else L.formatLatencyIn(r.latencyMs.toDouble()), style = SsType.meta, color = c.ink2)
                }
            }
            r.opinionTitle?.let { title ->
                Notice(tr("check.opinionTag"), tone = NoticeTone.CLOUD, body = curly(title))
            }
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(tr("history.maskedHeading"), style = SsType.label, color = c.ink, modifier = Modifier.semantics { heading() })
                Box(
                    Modifier.fillMaxWidth().background(c.surface, RoundedCornerShape(12.dp)).border(1.dp, c.line2, RoundedCornerShape(12.dp))
                        .padding(horizontal = 18.dp, vertical = 16.dp),
                ) {
                    when {
                        r.maskedText.isNotEmpty() -> MaskedText(r.maskedText, style = SsType.message)
                        r.originValue == CheckOrigin.SCREENSHOT -> Text(tr("history.shotKept"), style = SsType.body, color = c.ink2)
                        else -> Text(Copy.NOT_KEPT, style = SsType.body, color = c.ink2)
                    }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
                SsIcon(SsIcons.Phone, tint = c.green, size = 18.dp, modifier = Modifier.padding(top = 2.dp))
                Text(tr("history.savedOnly"), style = SsType.meta, color = c.ink2)
            }
            // Report a past scam: its masked copy (History never kept the raw message). Hidden while the board is off.
            if (communityEnabled && r.verdictValue != Verdict.SAFE && r.maskedText.isNotEmpty() && !unchecked && r.originValue != CheckOrigin.SAMPLE) {
                GhostButton(com.scamshield.app.community.ReportCopy.buttonFor(r.verdictValue), onClick = { actions.onReportRecord(r.id) }, modifier = Modifier.fillMaxWidth())
            }
            GhostButton(tr("history.deleteThis"), onClick = { actions.onDeleteRecord(r.id) }, modifier = Modifier.fillMaxWidth())
        }
    }
}
