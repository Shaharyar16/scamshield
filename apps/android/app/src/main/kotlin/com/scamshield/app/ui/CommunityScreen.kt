package com.scamshield.app.ui

import com.scamshield.app.i18n.tr
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.runtime.Composable
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.community.BoardCopy
import com.scamshield.app.community.BoardFilter
import com.scamshield.app.community.BoardPhase
import com.scamshield.app.community.BoardUi
import com.scamshield.core.COMMUNITY_LABEL
import com.scamshield.core.CommunityRow
import com.scamshield.core.SITE_LABEL
import com.scamshield.core.SiteShare
import com.scamshield.core.Trend
import com.scamshield.app.ui.components.Card
import com.scamshield.app.ui.components.GhostButton
import com.scamshield.app.ui.components.MaskedText
import com.scamshield.app.ui.components.Notice
import com.scamshield.app.ui.components.NoticeTone
import com.scamshield.app.ui.components.PrimaryButton
import com.scamshield.app.ui.components.QuietButton
import com.scamshield.app.ui.components.SsIcons
import com.scamshield.app.ui.components.VSpace
import com.scamshield.app.ui.theme.Bitter
import com.scamshield.app.ui.theme.LocalScamShieldColors
import com.scamshield.app.ui.theme.SsType
import com.scamshield.core.truncateMasked
import com.scamshield.app.i18n.L
import com.scamshield.app.i18n.ltr
import com.scamshield.app.ui.theme.inUiLang

// "Scams this week" (07-community.html, the 375px layout: one block per scam, then "Where they arrive" and
// "Got one we haven't seen?"). Masked reports only; placeholders show as chips.

@Composable
fun CommunityScreen(b: BoardUi, nano: NanoStatus, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        TopBar(nano)
        LazyColumn(
            Modifier.fillMaxSize().semantics { if (b.phase == BoardPhase.LOADING) contentDescription = tr("board.loadingA11y") },
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            item { QuietButton(tr("nav.backToMore"), onClick = actions::onCloseCommunity, icon = SsIcons.Back) }
            item { PageTitle(BoardCopy.TITLE, BoardCopy.SUB) }
            when (b.phase) {
                BoardPhase.OFF -> item { StateBlock(BoardCopy.OFF, BoardCopy.CHECK_A_MESSAGE) { actions.onTab(Tab.CHECK) } }
                BoardPhase.OFFLINE_EMPTY -> item { StateBlock(BoardCopy.OFFLINE_EMPTY, BoardCopy.CHECK_A_MESSAGE) { actions.onTab(Tab.CHECK) } }
                BoardPhase.ERROR -> item { StateBlock(BoardCopy.ERROR, BoardCopy.TRY_AGAIN, actions::onCommunityRetry) }
                BoardPhase.LOADING -> items(5) { SkeletonRow() }
                BoardPhase.READY -> {
                    val sum = b.summary
                    if (b.stale) item {
                        Notice(BoardCopy.OFFLINE_STALE, tone = NoticeTone.AMBER, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
                    }
                    if (b.reports.isNotEmpty()) item {
                        ChipGroup(tr("board.show"), BoardFilter.entries.map { it to it.label }, b.filter, actions::onCommunityFilter)
                    }
                    when {
                        b.reports.isEmpty() -> item { StateBlock(BoardCopy.EMPTY, BoardCopy.REPORT_A_SCAM, actions::onCommunityReport) }
                        sum.rows.isEmpty() -> item { StateBlock(BoardCopy.filterEmpty(b.filter), BoardCopy.SHOW_ALL) { actions.onCommunityFilter(BoardFilter.ALL) } }
                        else -> {
                            item { Text(tr("board.reported7"), style = SsType.h2, color = c.ink, modifier = Modifier.semantics { heading() }) }
                            items(sum.rows, key = { it.category.wire }) { ScamBlock(it) }
                            if (b.seedCount > 0) item { Text(BoardCopy.seedNote(b.seedCount), style = SsType.meta, color = c.ink3) }
                            if (sum.sites.isNotEmpty()) item { WhereCard(sum.sites) }
                        }
                    }
                    if (b.reports.isNotEmpty()) item { GotOneCard(actions) }
                }
            }
        }
    }
}

@Composable
private fun StateBlock(text: String, button: String, onClick: () -> Unit) {
    val c = LocalScamShieldColors.current
    Card(Modifier.semantics { liveRegion = LiveRegionMode.Polite }) {
        Text(text, style = SsType.body, color = c.ink)
        VSpace(12.dp)
        PrimaryButton(button, onClick = onClick, modifier = Modifier.fillMaxWidth())
    }
}

@Composable
private fun SkeletonRow() {
    val c = LocalScamShieldColors.current
    Card {
        Box(Modifier.fillMaxWidth(0.5f).height(18.dp).background(c.sunk, RoundedCornerShape(4.dp)))
        VSpace(10.dp)
        Box(Modifier.fillMaxWidth().height(14.dp).background(c.sunk, RoundedCornerShape(4.dp)))
        VSpace(6.dp)
        Box(Modifier.fillMaxWidth(0.8f).height(14.dp).background(c.sunk, RoundedCornerShape(4.dp)))
    }
}

/** One scam: title + subtitle, the masked example, "{n} reports, up from 1" with the sparkline on the right. */
@Composable
private fun ScamBlock(r: CommunityRow) {
    val c = LocalScamShieldColors.current
    val label = L.communityLabel(r.category)
    val example = truncateMasked(r.example, 160).text
    val trendColor = when (r.trend) {
        Trend.UP, Trend.NEW -> c.red
        Trend.DOWN -> c.green
        Trend.SAME -> c.ink3
    }
    Card {
        Text(label.title, style = SsType.h3.copy(fontFamily = Bitter, fontWeight = FontWeight.Bold, fontSize = 19.sp, lineHeight = 25.sp).inUiLang(), color = c.ink,
            modifier = Modifier.semantics { heading() })
        Text(label.subtitle, style = SsType.meta, color = c.ink2)
        VSpace(10.dp)
        Box(Modifier.fillMaxWidth().background(c.paper, RoundedCornerShape(10.dp)).padding(12.dp)) {
            MaskedText("“$example”", style = SsType.content, chip = c.surface)
        }
        VSpace(12.dp)
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(Modifier.weight(1f).semantics(mergeDescendants = true) {}) {
                Text("${r.thisWeek}", style = SsType.Latin.stat, color = c.ink)
                Text(BoardCopy.reportsLine(r.thisWeek, BoardCopy.trendWords(r.trend, r.thisWeek, r.lastWeek)), style = SsType.meta, color = if (r.trend == Trend.SAME) c.ink2 else trendColor)
            }
            Sparkline(r.daily, trendColor)
        }
    }
}

/** 7 daily buckets, oldest left. Same geometry as the web (96 x 30, 2 px padding), drawn on a Canvas. */
@Composable
private fun Sparkline(daily: List<Int>, color: androidx.compose.ui.graphics.Color) {
    val words = tr("board.sparkA11y", "list" to daily.joinToString(", "))
    Canvas(Modifier.width(96.dp).height(30.dp).semantics { contentDescription = words; role = Role.Image }) {
        if (daily.isEmpty()) return@Canvas
        val pad = 2.dp.toPx()
        val max = maxOf(1, daily.max()).toFloat()
        val step = if (daily.size > 1) (size.width - pad * 2) / (daily.size - 1) else 0f
        val pts = daily.mapIndexed { i, v -> Offset(pad + i * step, size.height - pad - (v / max) * (size.height - pad * 2)) }
        val path = Path().apply { moveTo(pts[0].x, pts[0].y); for (p in pts.drop(1)) lineTo(p.x, p.y) }
        drawPath(path, color, style = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
    }
}

/** "Where they arrive": bar width = count / top count; percents add up to 100 (core sitePercents). */
@Composable
private fun WhereCard(sites: List<SiteShare>) {
    val c = LocalScamShieldColors.current
    val top = sites.maxOf { it.count }.coerceAtLeast(1).toFloat()
    Card {
        Text(BoardCopy.WHERE, style = SsType.h3, color = c.ink, modifier = Modifier.semantics { heading() })
        VSpace(10.dp)
        for (s in sites) {
            val name = L.siteLabel(s.site)
            Column(Modifier.fillMaxWidth().padding(vertical = 6.dp).semantics(mergeDescendants = true) { contentDescription = tr("board.siteA11y", "name" to name, "percent" to s.percent, "count" to s.count) }) {
                Row(Modifier.fillMaxWidth()) {
                    Text(name, style = SsType.label, color = c.ink, modifier = Modifier.weight(1f))
                    Text(ltr("${s.percent}%"), style = SsType.label, color = c.ink)
                }
                VSpace(4.dp)
                Box(Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(4.dp)).background(c.sunk)) {
                    Box(Modifier.fillMaxWidth(s.count / top).fillMaxHeight().background(c.ink2))
                }
            }
        }
    }
}

@Composable
private fun GotOneCard(actions: CheckActions) {
    val c = LocalScamShieldColors.current
    Card {
        Text(BoardCopy.GOT_ONE, style = SsType.h3, color = c.ink, modifier = Modifier.semantics { heading() })
        VSpace(6.dp)
        Text(BoardCopy.GOT_ONE_BODY, style = SsType.body, color = c.ink2)
        VSpace(12.dp)
        GhostButton(BoardCopy.REPORT_A_SCAM, onClick = actions::onCommunityReport, modifier = Modifier.fillMaxWidth())
    }
}
