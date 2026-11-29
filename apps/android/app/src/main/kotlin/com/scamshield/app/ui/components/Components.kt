package com.scamshield.app.ui.components

import com.scamshield.app.i18n.tr
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.scamshield.app.ui.theme.LocalScamShieldColors
import com.scamshield.app.ui.theme.SsType
import com.scamshield.app.ui.theme.forContent

// Quiet building blocks: flat surfaces, 1 dp lines, no gradients, no shadows. Every touch target is at least 48 dp.

val MinTouch = 48.dp

@Composable
fun PrimaryButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, icon: ImageVector? = null) {
    val c = LocalScamShieldColors.current
    Button(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.heightIn(min = 52.dp),
        shape = RoundedCornerShape(8.dp),
        colors = ButtonDefaults.buttonColors(containerColor = c.ink, contentColor = c.surface, disabledContainerColor = c.line2, disabledContentColor = c.ink2),
        contentPadding = PaddingValues(horizontal = 20.dp, vertical = 12.dp),
    ) {
        if (icon != null) { SsIcon(icon, tint = if (enabled) c.surface else c.ink2); Box(Modifier.width(8.dp)) }
        // A label that wraps (or has a planned second line, like the Urdu cloud button) stays centred: QA8B-P2-01.
        Text(text, style = SsType.button, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
    }
}

@Composable
fun GhostButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, icon: ImageVector? = null) {
    val c = LocalScamShieldColors.current
    OutlinedButton(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.heightIn(min = 52.dp),
        shape = RoundedCornerShape(8.dp),
        border = BorderStroke(1.dp, c.line2),
        colors = ButtonDefaults.outlinedButtonColors(contentColor = c.ink, disabledContentColor = c.ink3),
        contentPadding = PaddingValues(horizontal = 18.dp, vertical = 12.dp),
    ) {
        if (icon != null) { SsIcon(icon, tint = if (enabled) c.ink else c.ink3); Box(Modifier.width(8.dp)) }
        Text(text, style = SsType.button)
    }
}

/** Text-only button (still 48 dp tall). */
@Composable
fun QuietButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, color: Color = LocalScamShieldColors.current.ink, icon: ImageVector? = null) {
    TextButton(
        onClick = onClick,
        modifier = modifier.heightIn(min = MinTouch),
        shape = RoundedCornerShape(8.dp),
        colors = ButtonDefaults.textButtonColors(contentColor = color),
        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 10.dp),
    ) {
        if (icon != null) { SsIcon(icon, tint = color); Box(Modifier.width(6.dp)) }
        Text(text, style = SsType.button)
    }
}

enum class TagKind { LOCAL, CLOUD, NEUTRAL, RED }

/** Pill tag ("Checked on this phone", "Cloud, masked", "Quick check"). Always text, never colour alone. */
@Composable
fun Tag(text: String, kind: TagKind, modifier: Modifier = Modifier, icon: ImageVector? = null, singleLine: Boolean = false) {
    val c = LocalScamShieldColors.current
    val (bg, fg) = when (kind) {
        TagKind.LOCAL -> c.greenWash to c.green
        TagKind.CLOUD -> c.cloudWash to c.cloud
        TagKind.NEUTRAL -> c.sunk to c.ink2
        TagKind.RED -> c.redWash to c.red
    }
    Row(
        modifier
            .heightIn(min = 32.dp)
            .background(bg, RoundedCornerShape(16.dp))
            .padding(horizontal = 12.dp, vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        if (icon != null) SsIcon(icon, tint = fg, size = 16.dp)
        if (singleLine) Text(text, color = fg, style = SsType.tag, maxLines = 1, softWrap = false, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
        else Text(text, color = fg, style = SsType.tag)
    }
}

/** "How sure we are" meter. Width = confidence, colour = stamp colour, plus the words. */
@Composable
fun Meter(value: Double, color: Color, label: String, modifier: Modifier = Modifier) {
    val c = LocalScamShieldColors.current
    Row(
        modifier.fillMaxWidth().semantics(mergeDescendants = true) {
            contentDescription = tr("meter.label")
            stateDescription = label
            progressBarRangeInfo = ProgressBarRangeInfo(value.toFloat().coerceIn(0f, 1f), 0f..1f)
        },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(tr("meter.label"), color = c.ink2, style = SsType.meta)
        Box(
            Modifier
                .weight(1f)
                .height(8.dp)
                .clip(RoundedCornerShape(4.dp))
                .background(c.sunk),
        ) {
            Box(Modifier.fillMaxHeight().fillMaxWidth(value.toFloat().coerceIn(0.02f, 1f)).background(color))
        }
        Text(label, color = c.ink2, style = SsType.meta)
    }
}

enum class NoticeTone { AMBER, CLOUD, PLAIN }

/** A calm banner (amber wash for "quick check only", blue for cloud notes). */
@Composable
fun Notice(title: String, modifier: Modifier = Modifier, tone: NoticeTone = NoticeTone.AMBER, body: String? = null, content: @Composable ColumnScope.() -> Unit = {}) {
    val c = LocalScamShieldColors.current
    val (bg, line, fg) = when (tone) {
        NoticeTone.AMBER -> Triple(c.amberWash, c.amberLine, c.amberText)
        NoticeTone.CLOUD -> Triple(c.cloudWash, c.cloudLine, c.ink)
        NoticeTone.PLAIN -> Triple(c.paper, c.line, c.ink)
    }
    Column(
        modifier.fillMaxWidth().background(bg, RoundedCornerShape(10.dp)).border(1.dp, line, RoundedCornerShape(10.dp)).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(title, color = fg, style = SsType.bodyMedium.forContent(title))
        if (body != null) Text(body, color = fg, style = SsType.body.forContent(body))
        content()
    }
}

/** White card with a 1 dp line. */
@Composable
fun Card(modifier: Modifier = Modifier, padding: Dp = 18.dp, content: @Composable ColumnScope.() -> Unit) {
    val c = LocalScamShieldColors.current
    Column(
        modifier.fillMaxWidth().background(c.surface, RoundedCornerShape(12.dp)).border(1.dp, c.line, RoundedCornerShape(12.dp)).padding(padding),
        content = content,
    )
}

/** Numbered row: red number for red flags, ink circle for steps. */
@Composable
fun NumberedRow(n: Int, text: String, color: Color, circle: Boolean = false, modifier: Modifier = Modifier) {
    val c = LocalScamShieldColors.current
    Row(modifier.fillMaxWidth().padding(vertical = 10.dp), verticalAlignment = Alignment.Top) {
        if (circle) {
            Box(Modifier.padding(top = 1.dp).size(26.dp).background(c.ink, CircleShape), contentAlignment = Alignment.Center) {
                Text("$n", color = c.surface, style = SsType.Latin.meta.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.SemiBold))
            }
            Box(Modifier.width(12.dp))
        } else {
            Text("$n", color = color, style = SsType.Latin.label.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.SemiBold), modifier = Modifier.widthIn(min = 28.dp))
        }
        Text(text, color = c.ink, style = SsType.body.forContent(text), modifier = Modifier.weight(1f))
    }
}

@Composable
fun Divider(modifier: Modifier = Modifier) {
    val c = LocalScamShieldColors.current
    Box(modifier.fillMaxWidth().height(1.dp).background(c.line))
}

@Composable
fun VSpace(height: Dp) = Box(Modifier.height(height))

// ---- Text with drawn highlights (red-flag underlines, PII highlight, placeholder chips) ----

enum class BandStyle {
    /** Lower part of the glyphs, like `mark.flag` (a hard-stop underline band). */
    UNDER,
    /** A rounded box around the text, like `.pii` and `.mask`. */
    BOX,
}

data class Band(val start: Int, val end: Int, val color: Color, val style: BandStyle)

/**
 * Text with highlight bands drawn behind given character ranges. Uses the text layout, so it wraps and follows
 * the font scale. The bands are decoration only; the words (and the flag numbers) carry the meaning.
 */
@Composable
fun BandedText(text: AnnotatedString, bands: List<Band>, style: TextStyle, color: Color, modifier: Modifier = Modifier, a11y: String? = null) {
    var layout by remember { mutableStateOf<TextLayoutResult?>(null) }
    val fontPx = with(LocalDensity.current) { style.fontSize.toPx() }
    val semanticsMod = if (a11y != null) Modifier.clearAndSetSemantics { contentDescription = a11y } else Modifier
    Text(
        text,
        style = style,
        color = color,
        onTextLayout = { layout = it },
        modifier = modifier.then(semanticsMod).drawBehind {
            val l = layout ?: return@drawBehind
            val len = l.layoutInput.text.length
            for (b in bands) {
                val start = b.start.coerceIn(0, len)
                val end = b.end.coerceIn(0, len)
                if (end <= start) continue
                val first = l.getLineForOffset(start)
                val last = l.getLineForOffset(end - 1)
                for (line in first..last) {
                    val ls = if (line == first) start else l.getLineStart(line)
                    val le = if (line == last) end else l.getLineEnd(line, visibleEnd = true)
                    if (le <= ls) continue
                    val x0 = l.getHorizontalPosition(ls, usePrimaryDirection = true)
                    val x1 = if (line == last || le < l.getLineEnd(line)) l.getHorizontalPosition(le, usePrimaryDirection = true) else l.getLineRight(line)
                    val left = minOf(x0, x1)
                    val right = maxOf(x0, x1)
                    val base = l.getLineBaseline(line)
                    when (b.style) {
                        BandStyle.UNDER -> drawRect(b.color, Offset(left - 1f, base - fontPx * 0.12f), Size(right - left + 2f, fontPx * 0.38f))
                        BandStyle.BOX -> drawRoundRect(
                            b.color, Offset(left - fontPx * 0.18f, base - fontPx * 0.96f), Size(right - left + fontPx * 0.36f, fontPx * 1.26f),
                            cornerRadius = CornerRadius(fontPx * 0.22f),
                        )
                    }
                }
            }
        },
    )
}
