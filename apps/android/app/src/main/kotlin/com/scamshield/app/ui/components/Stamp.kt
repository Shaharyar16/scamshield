package com.scamshield.app.ui.components

import android.graphics.Bitmap
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.ImageShader
import androidx.compose.ui.graphics.ShaderBrush
import androidx.compose.ui.graphics.TileMode
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.scamshield.app.platform.animationsOff
import com.scamshield.app.ui.theme.Bitter
import com.scamshield.app.ui.theme.FiraSans
import com.scamshield.app.ui.theme.LocalScamShieldColors
import com.scamshield.core.Tone
import com.scamshield.core.Verdict
import com.scamshield.app.i18n.AppLang
import com.scamshield.app.i18n.L
import com.scamshield.app.i18n.tr
import com.scamshield.app.ui.theme.NastaliqUrdu
import com.scamshield.app.ui.theme.inUiLang
import kotlin.math.floor

enum class StampSize { BIG, MINI }

@Composable
fun toneColor(tone: Tone): Color {
    val c = LocalScamShieldColors.current
    return when (tone) {
        Tone.RED -> c.red
        Tone.AMBER -> c.amberInk
        Tone.GREEN -> c.green
    }
}

/**
 * The verdict stamp: the one loud element. Rotated -7 degrees, a 4 dp border plus a 2 dp outline 5 dp outside it,
 * uppercase Bitter Black, with an ink-grain mask (generated noise, like the SVG turbulence mask in base.css).
 * The words are always there (colour is never the only signal). It lands once with a 180 ms "thump", skipped
 * when the system "Remove animations" setting is on.
 *
 * @param small the line under the big word; null for the default from core's stampFor(), "" for none.
 * @param landKey the stamp animates once per key (for example the result's identity).
 */
@Composable
fun VerdictStamp(
    verdict: Verdict,
    confidence: Double,
    modifier: Modifier = Modifier,
    size: StampSize = StampSize.BIG,
    small: String? = null,
    landKey: Any? = verdict,
) {
    val st = L.stampFor(verdict, confidence)
    val color = toneColor(st.tone)
    val smallText = if (size == StampSize.MINI) "" else small ?: st.small
    val ctx = LocalContext.current
    val animate = size == StampSize.BIG && !LocalInspectionMode.current && remember { !animationsOff(ctx) }
    val land = remember(landKey) { Animatable(if (animate) 0f else 1f) }
    LaunchedEffect(landKey) { if (animate) land.animateTo(1f, tween(durationMillis = 180, easing = FastOutSlowInEasing)) }

    val mini = size == StampSize.MINI
    val border = if (mini) 2.5.dp else 4.dp
    val outline = if (mini) 1.5.dp else 2.dp
    val gap = if (mini) 3.dp else 5.dp
    val radius = if (mini) 7.dp else 12.dp
    // Follows the font scale, but the big word is capped at 1.15x so a long stamp ("Check first") still fits a phone.
    val scale = LocalDensity.current.fontScale
    val bigSize = (if (mini) 17f else 36f) / maxOf(1f, scale / 1.15f)
    val desc = if (smallText.isNotEmpty()) tr("stamp.descSmall", "big" to st.big, "small" to smallText) else tr("stamp.desc", "big" to st.big)

    Box(
        modifier
            .clearAndSetSemantics { contentDescription = desc }
            .graphicsLayer {
                rotationZ = -7f
                val s = 1.15f - 0.15f * land.value
                scaleX = s
                scaleY = s
                alpha = 0.25f + 0.75f * land.value
                compositingStrategy = CompositingStrategy.Offscreen
            }
            .drawWithContent {
                drawContent()
                drawRect(ShaderBrush(ImageShader(InkGrain.bitmap, TileMode.Repeated, TileMode.Repeated)), blendMode = BlendMode.DstIn)
            },
    ) {
        Box(Modifier.border(outline, color, RoundedCornerShape(radius + gap)).padding(gap)) {
            Column(
                Modifier
                    .border(border, color, RoundedCornerShape(radius))
                    .padding(
                        start = if (mini) 10.dp else 20.dp,
                        end = if (mini) 10.dp else 20.dp,
                        top = if (mini) 4.dp else 8.dp,
                        bottom = if (mini) 5.dp else 9.dp,
                    ),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(
                    if (AppLang.rtl) st.big else st.big.uppercase(), // all caps only inside the stamp (Urdu has no capitals)
                    color = color,
                    style = if (AppLang.rtl) {
                        // Urdu: Nastaliq Bold, a little smaller (the joined words are wide), with room for the tall letters.
                        TextStyle(fontFamily = NastaliqUrdu, fontWeight = FontWeight.Bold, fontSize = (bigSize * 0.86f).sp, lineHeight = 1.75.em)
                    } else {
                        TextStyle(
                            fontFamily = Bitter, fontWeight = FontWeight.Black, fontSize = bigSize.sp,
                            lineHeight = 1.0.em, letterSpacing = 0.08.em,
                        )
                    },
                )
                if (smallText.isNotEmpty()) {
                    Text(
                        smallText,
                        color = color,
                        modifier = Modifier.padding(top = if (AppLang.rtl) 0.dp else 6.dp),
                        style = TextStyle(fontFamily = FiraSans, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, lineHeight = 16.sp, letterSpacing = 0.02.em).inUiLang(),
                    )
                }
            }
        }
    }
}

/** A small tileable noise mask, generated once: mostly opaque with fine gaps, like rubber-stamp ink. */
internal object InkGrain {
    private const val SIZE = 160

    val bitmap: ImageBitmap by lazy { make() }

    private fun make(): ImageBitmap {
        val rnd = java.util.Random(4)
        fun lattice(cells: Int) = Array(cells) { FloatArray(cells) { rnd.nextFloat() } }
        val coarse = lattice(SIZE / 8)
        val fine = lattice(SIZE / 2)
        fun sample(l: Array<FloatArray>, cell: Int, x: Int, y: Int): Float {
            val n = l.size
            val fx = x.toFloat() / cell
            val fy = y.toFloat() / cell
            val x0 = floor(fx).toInt()
            val y0 = floor(fy).toInt()
            val tx = fx - x0
            val ty = fy - y0
            fun v(i: Int, j: Int) = l[((j % n) + n) % n][((i % n) + n) % n]
            val a = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * tx
            val b = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * tx
            return a + (b - a) * ty
        }
        val px = IntArray(SIZE * SIZE)
        for (y in 0 until SIZE) for (x in 0 until SIZE) {
            val n = 0.55f * sample(coarse, 8, x, y) + 0.3f * sample(fine, 2, x, y) + 0.15f * rnd.nextFloat()
            val a = ((2.05f - 2.2f * n).coerceIn(0f, 1f) * 255).toInt()
            px[y * SIZE + x] = (a shl 24) or 0x00FFFFFF
        }
        return Bitmap.createBitmap(px, SIZE, SIZE, Bitmap.Config.ARGB_8888).asImageBitmap()
    }
}
