package com.scamshield.app.ui

import com.scamshield.app.i18n.AppLang
import com.scamshield.app.i18n.tr
import com.scamshield.app.ui.theme.headlineInset
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import com.scamshield.app.ui.components.MinTouch
import com.scamshield.app.ui.components.SsIcon
import com.scamshield.app.ui.components.SsIcons
import com.scamshield.app.ui.theme.LocalScamShieldColors
import com.scamshield.app.ui.theme.SsType
import com.scamshield.app.ui.theme.urdu
import com.scamshield.core.UiLang
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.contentDescription

/** Bar labels follow the font size up to this scale, so four labels always fit side by side. */
private const val BAR_MAX_FONT_SCALE = 1.6f

/** Calm bottom bar: four destinations, icon + label always visible, the whole cell is the (64 dp) target. */
@Composable
fun BottomBar(current: Tab, onTab: (Tab) -> Unit) {
    val c = LocalScamShieldColors.current
    val d = LocalDensity.current
    CompositionLocalProvider(LocalDensity provides Density(d.density, d.fontScale.coerceAtMost(BAR_MAX_FONT_SCALE))) {
        Column(Modifier.fillMaxWidth().background(c.surface).navigationBarsPadding()) {
            Box(Modifier.fillMaxWidth().height(1.dp).background(c.line))
            Row(Modifier.fillMaxWidth().selectableGroup()) {
                for (t in Tab.entries) {
                    val on = t == current
                    Column(
                        Modifier
                            .weight(1f)
                            .heightIn(min = 64.dp)
                            .selectable(selected = on, role = Role.Tab, onClick = { onTab(t) })
                            .padding(vertical = 8.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
                    ) {
                        Box(
                            Modifier.background(if (on) c.sunk else c.surface, RoundedCornerShape(14.dp)).padding(horizontal = 16.dp, vertical = 3.dp),
                            contentAlignment = Alignment.Center,
                        ) { SsIcon(iconFor(t), tint = if (on) c.ink else c.ink2, size = 22.dp) }
                        Text(
                            t.label,
                            style = SsType.tag.copy(fontWeight = if (on) FontWeight.SemiBold else FontWeight.Normal),
                            color = if (on) c.ink else c.ink2,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            }
        }
    }
}

private fun iconFor(t: Tab) = when (t) {
    Tab.CHECK -> SsIcons.Quick
    Tab.HISTORY -> SsIcons.History
    Tab.PRIVACY -> SsIcons.Lock
    Tab.MORE -> SsIcons.More
}

/** Page title under the top bar ("Your past checks"), with one plain line under it. */
@Composable
fun PageTitle(title: String, sub: String? = null) {
    val c = LocalScamShieldColors.current
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(title, style = SsType.h1, color = c.ink, modifier = Modifier.headlineInset().semantics { heading() })
        if (sub != null) Text(sub, style = SsType.body, color = c.ink2)
    }
}

/** Single-choice chip group (Verdict / Where checked / Came from). Chips are radio buttons, 48 dp tall. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun <T> ChipGroup(label: String, options: List<Pair<T, String>>, selected: T, onSelect: (T) -> Unit) {
    val c = LocalScamShieldColors.current
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(label, style = SsType.meta, color = c.ink2)
        FlowRow(Modifier.selectableGroup(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for ((value, text) in options) {
                val on = value == selected
                Box(
                    Modifier
                        .heightIn(min = MinTouch)
                        .background(if (on) c.ink else c.surface, RoundedCornerShape(24.dp))
                        .border(1.dp, if (on) c.ink else c.line2, RoundedCornerShape(24.dp))
                        .selectable(selected = on, role = Role.RadioButton, onClick = { onSelect(value) })
                        // 9.1c: Nastaliq fills its whole (2x) line box; at large text the chip is only as tall as the
                        // line, so ک and گ touched the edge. Urdu gets 4 dp above and below (English unchanged).
                        .padding(horizontal = 16.dp, vertical = if (AppLang.rtl) 4.dp else 0.dp),
                    contentAlignment = Alignment.Center,
                ) { Text(text, style = SsType.label, color = if (on) c.surface else c.ink) }
            }
        }
    }
}

/**
 * "English | اردو" (Phase 9.1). Each language is written in its own script and font, so someone who reads only Urdu
 * can find it. Two radio buttons, each at least 48 dp; switching is live (no restart).
 */
@Composable
fun LanguageSwitch(current: UiLang, onSelect: (UiLang) -> Unit, modifier: Modifier = Modifier, showHint: Boolean = true) {
    val c = LocalScamShieldColors.current
    val shape = RoundedCornerShape(24.dp)
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(tr("lang.label"), style = SsType.bodyMedium, color = c.ink, modifier = Modifier.semantics { heading() })
        Row(Modifier.fillMaxWidth().selectableGroup().clip(shape).border(1.dp, c.ink, shape)) {
            for (l in listOf(UiLang.EN, UiLang.UR)) {
                val on = l == current
                Box(
                    Modifier
                        .weight(1f)
                        .heightIn(min = 52.dp)
                        .background(if (on) c.ink else c.surface)
                        .selectable(selected = on, role = Role.RadioButton, onClick = { onSelect(l) })
                        .semantics { contentDescription = tr(if (l == UiLang.UR) "lang.urA11y" else "lang.enA11y") }
                        .padding(horizontal = 12.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        l.nativeName,
                        style = if (l == UiLang.UR) SsType.Latin.label.urdu() else SsType.Latin.label,
                        color = if (on) c.surface else c.ink,
                    )
                }
            }
        }
        if (showHint) Text(tr("lang.hint"), style = SsType.meta, color = c.ink2)
    }
}

/** "Delete all {n} checks?": "Keep them" is the safe, first-focused choice. */
@Composable
fun DeleteAllDialog(count: Int, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    AlertDialog(
        onDismissRequest = actions::onCancelDeleteAll,
        containerColor = c.surface,
        shape = RoundedCornerShape(14.dp),
        title = { Text(if (count == 1) tr("history.deleteOneTitle") else tr("history.deleteAllTitle", "count" to count), style = SsType.h2, color = c.ink) },
        text = { Text(tr("history.deleteAllBody"), style = SsType.body, color = c.ink2) },
        dismissButton = {
            OutlinedButton(
                onClick = actions::onConfirmDeleteAll,
                modifier = Modifier.heightIn(min = 52.dp),
                shape = RoundedCornerShape(8.dp),
                border = BorderStroke(1.dp, c.redLine),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = c.red),
            ) { Text(tr("history.deleteAllYes"), style = SsType.button) }
        },
        confirmButton = {
            TextButton(onClick = actions::onCancelDeleteAll, modifier = Modifier.heightIn(min = 52.dp)) {
                Text(tr("history.deleteAllNo"), style = SsType.button, color = c.ink)
            }
        },
    )
}

/** A tappable row that opens another screen (More). */
@Composable
fun LinkRow(title: String, body: String, onClick: () -> Unit) {
    val c = LocalScamShieldColors.current
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 72.dp)
            .background(c.surface, RoundedCornerShape(12.dp))
            .border(1.dp, c.line, RoundedCornerShape(12.dp))
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = 18.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(title, style = SsType.h3, color = c.ink)
            Text(body, style = SsType.meta, color = c.ink2)
        }
        SsIcon(SsIcons.Chevron, tint = c.ink2, size = 20.dp, modifier = Modifier.size(20.dp))
    }
}
