package com.scamshield.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Density
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.TextUnit
import com.scamshield.app.i18n.AppLang
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.scamshield.app.R

// ScamShield tokens, ported from docs/design/base.css (see docs/modules/design-system.md).
// Red is for scams only; the verdict stamp is the one loud element. Everything else is flat and quiet.

@Immutable
data class ScamShieldColors(
    val paper: Color = Color(0xFFEEF1EC),
    val surface: Color = Color(0xFFFFFFFF),
    val sunk: Color = Color(0xFFE4E8E2),
    val ink: Color = Color(0xFF1B2A35),
    val ink2: Color = Color(0xFF4A5A66),
    val ink3: Color = Color(0xFF7F8C97),
    val line: Color = Color(0xFFD3D9D3),
    val line2: Color = Color(0xFFC2CAC3),
    val red: Color = Color(0xFFC4162A),
    val redWash: Color = Color(0xFFFBEAEC),
    val redLine: Color = Color(0xFFF0C3C9),
    /** Text-safe amber (large/bold text only). */
    val amber: Color = Color(0xFFA86F00),
    /** "Check first" stamp, rings and fills. Not for text on white (about 2.2:1). */
    val amberInk: Color = Color(0xFFE3A21A),
    val amberWash: Color = Color(0xFFFDF3DC),
    /** One-off values from the mockups (design-system.md): amber banner border and text. */
    val amberLine: Color = Color(0xFFF1DDA8),
    val amberText: Color = Color(0xFF5E4700),
    val green: Color = Color(0xFF1E7A4C),
    val greenWash: Color = Color(0xFFE3F1E8),
    val cloud: Color = Color(0xFF2F6DB5),
    val cloudWash: Color = Color(0xFFE7EFF9),
    /** Dashed border of the "Sent to Gemini" box. */
    val cloudLine: Color = Color(0xFF9DB9DD),
    /** Yellow highlight on a real value that stayed on the phone. */
    val pii: Color = Color(0xFFFFF0C2),
)

/** Bitter (slab serif): headlines, verdicts, big numbers, stamps. Static 700/800/900 instances. */
val Bitter = FontFamily(
    Font(R.font.bitter_bold, FontWeight.Bold),
    Font(R.font.bitter_extrabold, FontWeight.ExtraBold),
    Font(R.font.bitter_black, FontWeight.Black),
)

/** Fira Sans: UI and body. */
val FiraSans = FontFamily(
    Font(R.font.fira_sans_regular, FontWeight.Normal),
    Font(R.font.fira_sans_medium, FontWeight.Medium),
    Font(R.font.fira_sans_semibold, FontWeight.SemiBold),
)

/**
 * Noto Nastaliq Urdu (OFL, github.com/google/fonts ofl/notonastaliqurdu, the variable wght 400..700 file): Urdu text
 * only. Nastaliq has tall ascenders and deep descenders, so every Urdu style gets a line height of [URDU_LINE_HEIGHT]
 * times its size (see [urdu]); otherwise buttons, chips, the stamp and the bottom bar clip the words.
 */
val NastaliqUrdu = FontFamily(
    Font(R.font.noto_nastaliq_urdu, FontWeight.Normal, variationSettings = FontVariation.Settings(FontVariation.weight(400))),
    Font(R.font.noto_nastaliq_urdu, FontWeight.Medium, variationSettings = FontVariation.Settings(FontVariation.weight(500))),
    Font(R.font.noto_nastaliq_urdu, FontWeight.SemiBold, variationSettings = FontVariation.Settings(FontVariation.weight(600))),
    Font(R.font.noto_nastaliq_urdu, FontWeight.Bold, variationSettings = FontVariation.Settings(FontVariation.weight(700))),
)

/** Line height of Urdu text, as a multiple of its font size (Nastaliq needs about 1.9 to 2.1). */
const val URDU_LINE_HEIGHT = 2.0f

/**
 * The same style for Urdu: Noto Nastaliq Urdu (ExtraBold and Black become Bold, the font’s heaviest), line height
 * [URDU_LINE_HEIGHT] x size, no letter spacing (it breaks the joined script). Sizes stay in sp, so the font scale and
 * "Larger text" still apply.
 */
fun TextStyle.urdu(): TextStyle {
    val w = fontWeight ?: FontWeight.Normal
    val size: TextUnit = fontSize
    return copy(
        fontFamily = NastaliqUrdu,
        fontWeight = if (w.weight > 700) FontWeight.Bold else w,
        lineHeight = if (size.isSp) (size.value * URDU_LINE_HEIGHT).sp else lineHeight,
        letterSpacing = 0.sp,
    )
}

/** [urdu] when the app is in Urdu, else unchanged. For styles built at the call site. */
fun TextStyle.inUiLang(): TextStyle = if (AppLang.rtl) urdu() else this

private val URDU_LETTER = Regex("[؀-ۿ]")

/**
 * For text that may not be Urdu inside the Urdu UI (model output such as red-flag reasons, Gemini's explanation and
 * steps; they are never translated): Urdu-script text keeps this style; anything else goes back to the English face
 * (Bitter for bold headings, Fira Sans otherwise), its normal line height, and its own direction (left to right for
 * English). Unchanged in English.
 */
fun TextStyle.forContent(text: String): TextStyle {
    if (!AppLang.rtl || fontFamily != NastaliqUrdu || URDU_LETTER.containsMatchIn(text)) return this
    val bold = (fontWeight ?: FontWeight.Normal).weight >= 700
    val size = fontSize
    return copy(
        fontFamily = if (bold) Bitter else FiraSans,
        lineHeight = if (size.isSp) (size.value * (if (bold) 1.21f else 1.47f)).sp else lineHeight,
        textDirection = TextDirection.Content,
    )
}

/** Bitter for headlines in English; Nastaliq in Urdu (for call sites that set the family directly). */
val HeadlineFamily: FontFamily get() = if (AppLang.rtl) NastaliqUrdu else Bitter

/**
 * Type scale for older readers. Everything is in sp, so it follows the system font scale. Body text is 17 sp
 * (never under 16 sp for anything that must be read); meta lines are 15 sp.
 */
object SsType {
    private val en_h1 = TextStyle(fontFamily = Bitter, fontWeight = FontWeight.ExtraBold, fontSize = 28.sp, lineHeight = 33.sp, letterSpacing = (-0.01).em)
    private val en_h2 = TextStyle(fontFamily = Bitter, fontWeight = FontWeight.Bold, fontSize = 24.sp, lineHeight = 29.sp, letterSpacing = (-0.01).em)
    private val en_h3 = TextStyle(fontFamily = FiraSans, fontWeight = FontWeight.SemiBold, fontSize = 17.sp, lineHeight = 24.sp)
    private val en_stat = TextStyle(fontFamily = Bitter, fontWeight = FontWeight.Bold, fontSize = 24.sp, lineHeight = 28.sp)
    private val en_body = TextStyle(fontFamily = FiraSans, fontWeight = FontWeight.Normal, fontSize = 17.sp, lineHeight = 25.sp)
    private val en_bodyMedium = en_body.copy(fontWeight = FontWeight.Medium)
    private val en_message = TextStyle(fontFamily = FiraSans, fontWeight = FontWeight.Normal, fontSize = 18.sp, lineHeight = 30.sp)
    private val en_label = TextStyle(fontFamily = FiraSans, fontWeight = FontWeight.Medium, fontSize = 16.sp, lineHeight = 22.sp)
    private val en_meta = TextStyle(fontFamily = FiraSans, fontWeight = FontWeight.Normal, fontSize = 15.sp, lineHeight = 21.sp)
    private val en_tag = TextStyle(fontFamily = FiraSans, fontWeight = FontWeight.Medium, fontSize = 15.sp, lineHeight = 20.sp)
    private val en_button = TextStyle(fontFamily = FiraSans, fontWeight = FontWeight.Medium, fontSize = 17.sp, lineHeight = 22.sp)
    private val ur_h1 = en_h1.urdu()
    private val ur_h2 = en_h2.urdu()
    private val ur_h3 = en_h3.urdu()
    private val ur_stat = en_stat.urdu()
    private val ur_body = en_body.urdu()
    private val ur_bodyMedium = en_bodyMedium.urdu()
    // The message itself is the user's own text (English, Roman Urdu or Urdu): same font as in English, its own direction.
    private val ur_message = en_message.copy(textDirection = TextDirection.Content)
    private val ur_label = en_label.urdu()
    private val ur_meta = en_meta.urdu()
    private val ur_tag = en_tag.urdu()
    private val ur_button = en_button.urdu()

    // Read in composition, so a language switch recomposes every text with the right font.
    val h1: TextStyle get() = if (AppLang.rtl) ur_h1 else en_h1
    val h2: TextStyle get() = if (AppLang.rtl) ur_h2 else en_h2
    val h3: TextStyle get() = if (AppLang.rtl) ur_h3 else en_h3
    val stat: TextStyle get() = if (AppLang.rtl) ur_stat else en_stat
    val body: TextStyle get() = if (AppLang.rtl) ur_body else en_body
    val bodyMedium: TextStyle get() = if (AppLang.rtl) ur_bodyMedium else en_bodyMedium
    val message: TextStyle get() = if (AppLang.rtl) ur_message else en_message
    val label: TextStyle get() = if (AppLang.rtl) ur_label else en_label
    val meta: TextStyle get() = if (AppLang.rtl) ur_meta else en_meta
    val tag: TextStyle get() = if (AppLang.rtl) ur_tag else en_tag
    val button: TextStyle get() = if (AppLang.rtl) ur_button else en_button

    /** The English styles in both languages: for digits and other Latin-only text (numbers in circles, codes). */
    object Latin {
        val meta: TextStyle get() = en_meta
        val label: TextStyle get() = en_label
        val stat: TextStyle get() = en_stat
        val body: TextStyle get() = en_body
    }

    /** The user’s own text and masked copies of it (any language): Fira Sans, laid out in its own direction. */
    val content: TextStyle get() = if (AppLang.rtl) ur_content else en_body
    /** [content] at the meta size (masked snippets in History, Under the hood, the family example). */
    val contentMeta: TextStyle get() = if (AppLang.rtl) ur_contentMeta else en_meta
    private val ur_content = en_body.copy(textDirection = TextDirection.Content)
    private val ur_contentMeta = en_meta.copy(textDirection = TextDirection.Content)
}

val LocalScamShieldColors = staticCompositionLocalOf { ScamShieldColors() }

/** "Larger text" multiplies the phone's own font scale by this (so it stacks with the system setting). */
const val LARGE_TEXT_FACTOR = 1.2f

/** The font scale the app uses: the system's, times [LARGE_TEXT_FACTOR] when "Larger text" is on. */
fun appFontScale(systemFontScale: Float, largeText: Boolean): Float = if (largeText) systemFontScale * LARGE_TEXT_FACTOR else systemFontScale

@Composable
fun ScamShieldTheme(largeText: Boolean = false, content: @Composable () -> Unit) {
    val c = ScamShieldColors()
    val scheme = lightColorScheme(
        primary = c.ink, onPrimary = c.surface,
        secondary = c.green, onSecondary = c.surface,
        tertiary = c.cloud, onTertiary = c.surface,
        error = c.red, onError = c.surface,
        background = c.paper, onBackground = c.ink,
        surface = c.surface, onSurface = c.ink,
        surfaceVariant = c.sunk, onSurfaceVariant = c.ink2,
        outline = c.line2, outlineVariant = c.line,
    )
    val base = Typography()
    val type = Typography(
        displayLarge = base.displayLarge.copy(fontFamily = Bitter, fontWeight = FontWeight.ExtraBold),
        headlineLarge = SsType.h1, headlineMedium = SsType.h2,
        titleLarge = SsType.h2, titleMedium = SsType.h3,
        bodyLarge = SsType.body, bodyMedium = SsType.body, bodySmall = SsType.meta,
        labelLarge = SsType.button, labelMedium = SsType.label, labelSmall = SsType.meta,
    )
    val d = LocalDensity.current
    // Every size in SsType is in sp, so scaling the font scale scales all text (and the 48 dp targets grow with it
    // wherever they are sized by their text). Lines, borders and icons stay in dp.
    val density = Density(d.density, appFontScale(d.fontScale, largeText))
    // Urdu lays the whole app out right to left (Phase 9.1). Numbers, URLs and masked chips are isolated LTR where they sit.
    val dir = if (AppLang.rtl) LayoutDirection.Rtl else LayoutDirection.Ltr
    CompositionLocalProvider(LocalScamShieldColors provides c, LocalDensity provides density, LocalLayoutDirection provides dir) {
        MaterialTheme(colorScheme = scheme, typography = type, content = content)
    }
}

/**
 * QA8B-P2-07: Nastaliq headlines that start with ک or ل swing their first stroke about 8 dp (at 1.0) past the start edge. In
 * Urdu, big headings get that much extra room, times the font scale, on the start side so the flourish stays inside the gutter.
 */
@Composable
fun androidx.compose.ui.Modifier.headlineInset(): androidx.compose.ui.Modifier =
    if (AppLang.rtl) this.then(androidx.compose.ui.Modifier.padding(start = 8.dp * LocalDensity.current.fontScale)) else this
