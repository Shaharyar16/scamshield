package com.scamshield.app.ui.components

import com.scamshield.app.i18n.tr
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.BaselineShift
import androidx.compose.ui.unit.em
import com.scamshield.app.ui.theme.FiraSans
import com.scamshield.app.ui.theme.LocalScamShieldColors
import com.scamshield.app.ui.theme.SsType
import com.scamshield.core.PlacedFlag
import com.scamshield.core.RedFlag
import com.scamshield.core.orderFlags
import com.scamshield.app.i18n.AppLang
import com.scamshield.app.i18n.L

/**
 * The checked message with each red flag underlined and numbered in reading order (core orderFlags). The numbers
 * are the same as in the slip's list, so colour is never the only signal.
 */
@Composable
fun FlaggedMessage(message: String, flags: List<PlacedFlag>, modifier: Modifier = Modifier, style: TextStyle = SsType.message) {
    val c = LocalScamShieldColors.current
    val bands = mutableListOf<Band>()
    val a11y = StringBuilder()
    val text = buildAnnotatedString {
        var last = 0
        flags.forEachIndexed { i, f ->
            if (f.start > last) { append(message.substring(last, f.start)); a11y.append(message.substring(last, f.start)) }
            val bandStart = length
            append(message.substring(f.start, f.end))
            pushStyle(SpanStyle(fontFamily = FiraSans, fontWeight = FontWeight.SemiBold, fontSize = 0.62.em, color = c.red, baselineShift = BaselineShift.Superscript))
            append(" ${i + 1}")
            pop()
            bands.add(Band(bandStart, length, c.redLine, BandStyle.UNDER))
            a11y.append(tr("flag.a11y", "quote" to message.substring(f.start, f.end), "n" to (i + 1)))
            last = f.end
        }
        if (last < message.length) { append(message.substring(last)); a11y.append(message.substring(last)) }
    }
    BandedText(text, bands, style, c.ink, modifier, a11y = if (flags.isEmpty()) null else a11y.toString())
}

/** Red flags placed in the message (overlaps keep the first). Flags without a quote in the text are dropped. */
fun placedFlags(message: String, flags: List<RedFlag>): List<PlacedFlag> = orderFlags(message, flags)

/** Masked text with placeholders as blue chips ("Person 1"); links shown as their website name only. */
@Composable
fun MaskedText(masked: String, modifier: Modifier = Modifier, style: TextStyle = SsType.content, chip: androidx.compose.ui.graphics.Color? = null) {
    val c = LocalScamShieldColors.current
    val chipColor = chip ?: c.cloudWash
    val bands = mutableListOf<Band>()
    val a11y = StringBuilder()
    val text: AnnotatedString = buildAnnotatedString {
        for (p in L.splitMasked(masked)) {
            val ph = p.placeholder
            when {
                ph == null -> { append(p.text); a11y.append(p.text) }
                ph.kind == "LINK" -> {
                    val shown = p.text.removePrefix("[link: ").removeSuffix("]")
                    append(shown); a11y.append(tr("mask.linkA11y", "site" to shown))
                }
                else -> {
                    val s = length
                    pushStyle(SpanStyle(fontFamily = FiraSans, fontWeight = FontWeight.SemiBold, fontSize = 0.88.em, color = c.cloud))
                    // Urdu: a no-break space keeps "شخص 1" in one chip at a line end.
                    append(" ${if (AppLang.rtl) ph.label.replace(' ', '\u00A0') else ph.label} ")
                    pop()
                    bands.add(Band(s, length, chipColor, BandStyle.BOX))
                    a11y.append(tr("mask.chipA11y", "label" to ph.label, "aria" to ph.aria))
                }
            }
        }
    }
    BandedText(text, bands, style, c.ink, modifier, a11y = a11y.toString())
}

/** The original message with every value that was masked highlighted yellow (it never left the phone). */
@Composable
fun PiiText(text: String, values: Collection<String>, modifier: Modifier = Modifier, style: TextStyle = SsType.content) {
    val c = LocalScamShieldColors.current
    val lower = text.lowercase()
    val ranges = mutableListOf<IntRange>()
    for (v in values.filter { it.isNotBlank() }.sortedByDescending { it.length }) {
        val needle = v.lowercase()
        var from = 0
        while (true) {
            val i = lower.indexOf(needle, from)
            if (i < 0) break
            val r = i until i + needle.length
            if (ranges.none { it.first <= r.last && r.first <= it.last }) ranges.add(r)
            from = i + needle.length
        }
    }
    val bands = ranges.map { Band(it.first, it.last + 1, c.pii, BandStyle.BOX) }
    BandedText(AnnotatedString(text), bands, style, c.ink, modifier)
}
