package com.scamshield.app.ui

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
import com.scamshield.core.Source
import com.scamshield.core.VERDICT_STAMP
import com.scamshield.core.VERDICT_TONE
import com.scamshield.core.Verdict
import com.scamshield.core.confidenceLabel
import com.scamshield.core.formatLatency

/** "Now" for relative dates; screenshot tests pin it with LocalFixedNow. */
@Composable
private fun now(): Long = LocalFixedNow.current ?: System.currentTimeMillis()

private val VERDICTS = listOf<Pair<Verdict?, String>>(null to "All", Verdict.SCAM to "Scam", Verdict.SUSPICIOUS to "Check first", Verdict.SAFE to "Looks safe")
private val SOURCES = listOf<Pair<Source?, String>>(null to "Any", Source.ON_DEVICE to "On this phone", Source.CLOUD to "Cloud, masked", Source.RULES to "Quick check")
private val ORIGINS = listOf<Pair<CheckOrigin?, String>>(null to "Anywhere") + CheckOrigin.entries.map { it to it.label }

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
            item { PageTitle("Your past checks", "Saved only on this phone. Nothing here is sent anywhere.") }
            if (h.deleted && h.records.isEmpty()) {
                item { Text("Your history was deleted.", style = SsType.bodyMedium, color = c.ink, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) }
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
                            h.filtersOpen -> "Hide filters"
                            h.filter.active > 0 -> "Show filters (${h.filter.active} on)"
                            else -> "Show filters"
                        },
                        onClick = actions::onToggleFilters, icon = SsIcons.Gears,
                    )
                    if (h.filtersOpen) {
                        ChipGroup("Verdict", VERDICTS, h.filter.verdict) { actions.onHistoryFilter(h.filter.copy(verdict = it)) }
                        ChipGroup("Where checked", SOURCES, h.filter.source) { actions.onHistoryFilter(h.filter.copy(source = it)) }
                        ChipGroup("Came from", ORIGINS, h.filter.origin) { actions.onHistoryFilter(h.filter.copy(origin = it)) }
                    }
                }
            }
            item {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(
                        if (shown.size == 1) "1 check" else "${shown.size} checks", style = SsType.bodyMedium, color = c.ink,
                        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                    )
                    QuietButton("Delete all history", onClick = actions::onAskDeleteAll, color = c.red)
                }
            }
            if (shown.isEmpty()) {
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        val q = h.filter.query.trim()
                        if (q.isNotEmpty() && h.filter.active == 0) {
                            Text(
                                "Nothing matches “$q”. Names and numbers are hidden in your history, so try a word from the message instead.",
                                style = SsType.body, color = c.ink,
                            )
                        } else {
                            Text("No checks match these filters.", style = SsType.body, color = c.ink)
                        }
                        GhostButton("Clear filters", onClick = { actions.onHistoryFilter(HistoryFilter()) })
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
        Text("Check deleted.", style = SsType.bodyMedium, color = c.surface, modifier = Modifier.weight(1f))
        QuietButton("Undo", onClick = actions::onUndoDelete, color = c.surface)
    }
}

@Composable
private fun EmptyHistory(actions: CheckActions) {
    val c = LocalScamShieldColors.current
    Card {
        Text("No checks yet", style = SsType.h2, color = c.ink, modifier = Modifier.semantics { heading() })
        VSpace(8.dp)
        Text(
            "Messages you check here, and warnings about text messages and notifications, will show up here. They stay on this phone.",
            style = SsType.body, color = c.ink2,
        )
        VSpace(14.dp)
        PrimaryButton("Check a message", onClick = { actions.onTab(Tab.CHECK) }, modifier = Modifier.fillMaxWidth())
    }
}

@Composable
private fun SearchBox(value: String, onChange: (String) -> Unit) {
    val c = LocalScamShieldColors.current
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("Search your checks", style = SsType.label, color = c.ink)
        BasicTextField(
            value = value,
            onValueChange = onChange,
            singleLine = true,
            textStyle = SsType.body.copy(color = c.ink),
            cursorBrush = SolidColor(c.ink),
            modifier = Modifier.fillMaxWidth().semantics { contentDescription = "Search your checks" },
            decorationBox = { inner ->
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 52.dp).background(c.surface, RoundedCornerShape(10.dp))
                        .border(1.dp, c.line2, RoundedCornerShape(10.dp)).padding(horizontal = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    SsIcon(SsIcons.Quick, tint = c.ink2, size = 18.dp)
                    Box(Modifier.weight(1f)) {
                        if (value.isEmpty()) Text("Search", style = SsType.body, color = c.ink3, modifier = Modifier.semantics { hideFromAccessibility() })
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
    Source.ON_DEVICE -> Tag("Checked on this phone", TagKind.LOCAL, icon = SsIcons.Phone)
    Source.CLOUD -> Tag("Cloud, masked", TagKind.CLOUD, icon = SsIcons.Cloud)
    Source.RULES -> Tag("Quick check", TagKind.NEUTRAL, icon = SsIcons.Quick)
}

private fun sourceWords(r: CheckRecord) = when (r.sourceValue) {
    Source.ON_DEVICE -> "checked on this phone"
    Source.CLOUD -> "checked in the cloud, masked"
    Source.RULES -> "quick check"
}

/** Not a real verdict: the quick check was kept although a model should have read the message. */
private fun unchecked(r: CheckRecord) = notCheckedYet(r.toResult(), r.quickReasonValue != null)

@Composable
private fun RowStamp(r: CheckRecord) {
    if (unchecked(r)) Tag("Not checked yet", TagKind.NEUTRAL)
    else VerdictStamp(r.verdictValue, r.confidence, size = StampSize.MINI, modifier = Modifier.padding(6.dp))
}

@Composable
private fun HistoryRow(r: CheckRecord, nowMs: Long, onOpen: () -> Unit) {
    val c = LocalScamShieldColors.current
    val whenText = formatWhen(r.createdAt, nowMs, use24Hour = use24Hour())
    val verdictWord = if (unchecked(r)) "Not checked yet" else VERDICT_STAMP.getValue(r.verdictValue)
    val a11y = "$verdictWord. ${r.categoryLabel}. $whenText, ${r.originValue.label.lowercase()}, ${sourceWords(r)}."
    Column(
        Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClickLabel = "Open this check", onClick = onOpen)
            .clearAndSetSemantics { contentDescription = a11y }
            .padding(vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            RowStamp(r)
            Text(r.categoryLabel, style = SsType.h3.copy(fontFamily = Bitter), color = c.ink, modifier = Modifier.weight(1f))
        }
        if (r.snippet == NOT_KEPT) Text(r.snippet, style = SsType.meta, color = c.ink2)
        else MaskedText(r.snippet, style = SsType.meta.copy(color = c.ink2))
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("$whenText · ${r.originValue.label}", style = SsType.meta, color = c.ink2, modifier = Modifier.weight(1f, fill = false))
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
            QuietButton("Back to history", onClick = actions::onCloseRecord, icon = SsIcons.Back)
            Text(
                "Checked ${formatWhen(r.createdAt, now(), use24Hour = use24Hour()).replaceFirstChar { it.lowercase() }} · ${r.originValue.label}",
                style = SsType.meta, color = c.ink2,
            )
            Slip(accent) {
                if (unchecked) {
                    Tag("Not checked yet", TagKind.NEUTRAL, icon = SsIcons.Quick)
                } else {
                    val small = r.stampSmall ?: if (r.sourceValue == Source.RULES) "Quick check" else null
                    VerdictStamp(r.verdictValue, r.confidence, small = small, landKey = r.id, modifier = Modifier.padding(start = 10.dp, top = 8.dp, bottom = 10.dp))
                }
                Text(r.categoryLabel, style = SsType.meta, color = c.ink2)
                Text(
                    curly(if (unchecked) Copy.NOT_CHECKED else headlineFor(result)), style = SsType.h2, color = c.ink,
                    modifier = Modifier.semantics { heading() },
                )
                if (r.quickReasonValue != null) Text("This was the quick check only. No AI read this message.", style = SsType.body, color = c.ink2)
                if (r.sourceValue != Source.RULES && r.verdictValue != Verdict.SAFE) {
                    Meter(r.confidence, accent, if (r.verdictValue == Verdict.SUSPICIOUS) "Not sure, check first" else confidenceLabel(r.confidence))
                }
                if (flags.isNotEmpty()) {
                    Column {
                        Divider()
                        flags.forEachIndexed { i, f ->
                            NumberedRow(i + 1, curly(f.reason), c.red)
                            Divider()
                        }
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                    SourceTag(r)
                    Text(if (r.sourceValue == Source.RULES) "instantly" else "in ${formatLatency(r.latencyMs.toDouble())}", style = SsType.meta, color = c.ink2)
                }
            }
            r.opinionTitle?.let { title ->
                Notice("Second opinion from Gemini", tone = NoticeTone.CLOUD, body = curly(title))
            }
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("The message, with names and numbers hidden", style = SsType.label, color = c.ink, modifier = Modifier.semantics { heading() })
                Box(
                    Modifier.fillMaxWidth().background(c.surface, RoundedCornerShape(12.dp)).border(1.dp, c.line2, RoundedCornerShape(12.dp))
                        .padding(horizontal = 18.dp, vertical = 16.dp),
                ) {
                    when {
                        r.maskedText.isNotEmpty() -> MaskedText(r.maskedText, style = SsType.message)
                        r.originValue == CheckOrigin.SCREENSHOT -> Text("Payment screenshot. The picture is never kept.", style = SsType.body, color = c.ink2)
                        else -> Text(NOT_KEPT, style = SsType.body, color = c.ink2)
                    }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
                SsIcon(SsIcons.Phone, tint = c.green, size = 18.dp, modifier = Modifier.padding(top = 2.dp))
                Text("Saved only on this phone. Names and numbers were hidden before it was saved.", style = SsType.meta, color = c.ink2)
            }
            // Report a past scam: its masked copy (History never kept the raw message). Hidden while the board is off.
            if (communityEnabled && r.verdictValue != Verdict.SAFE && r.maskedText.isNotEmpty() && !unchecked && r.originValue != CheckOrigin.SAMPLE) {
                GhostButton(com.scamshield.app.community.ReportCopy.buttonFor(r.verdictValue), onClick = { actions.onReportRecord(r.id) }, modifier = Modifier.fillMaxWidth())
            }
            GhostButton("Delete this check", onClick = { actions.onDeleteRecord(r.id) }, modifier = Modifier.fillMaxWidth())
        }
    }
}
