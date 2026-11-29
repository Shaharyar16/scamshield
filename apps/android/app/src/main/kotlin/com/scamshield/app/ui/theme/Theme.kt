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
import androidx.compose.ui.text.font.FontWeight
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
 * Type scale for older readers. Everything is in sp, so it follows the system font scale. Body text is 17 sp
 * (never under 16 sp for anything that must be read); meta lines are 15 sp.
 */
object SsType {
    val h1 = TextStyle(fontFamily = Bitter, fontWeight = FontWeight.ExtraBold, fontSize = 28.sp, lineHeight = 33.sp, letterSpacing = (-0.01).em)
    val h2 = TextStyle(fontFamily = Bitter, fontWeight = FontWeight.Bold, fontSize = 24.sp, lineHeight = 29.sp, letterSpacing = (-0.01).em)
    val h3 = TextStyle(fontFamily = FiraSans, fontWeight = FontWeight.SemiBold, fontSize = 17.sp, lineHeight = 24.sp)
    val stat = TextStyle(fontFamily = Bitter, fontWeight = FontWeight.Bold, fontSize = 24.sp, lineHeight = 28.sp)
    val body = TextStyle(fontFamily = FiraSans, fontWeight = FontWeight.Normal, fontSize = 17.sp, lineHeight = 25.sp)
    val bodyMedium = body.copy(fontWeight = FontWeight.Medium)
    val message = TextStyle(fontFamily = FiraSans, fontWeight = FontWeight.Normal, fontSize = 18.sp, lineHeight = 30.sp)
    val label = TextStyle(fontFamily = FiraSans, fontWeight = FontWeight.Medium, fontSize = 16.sp, lineHeight = 22.sp)
    val meta = TextStyle(fontFamily = FiraSans, fontWeight = FontWeight.Normal, fontSize = 15.sp, lineHeight = 21.sp)
    val tag = TextStyle(fontFamily = FiraSans, fontWeight = FontWeight.Medium, fontSize = 15.sp, lineHeight = 20.sp)
    val button = TextStyle(fontFamily = FiraSans, fontWeight = FontWeight.Medium, fontSize = 17.sp, lineHeight = 22.sp)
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
    CompositionLocalProvider(LocalScamShieldColors provides c, LocalDensity provides density) {
        MaterialTheme(colorScheme = scheme, typography = type, content = content)
    }
}
