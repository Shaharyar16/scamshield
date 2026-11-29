package com.scamshield.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

// ScamShield tokens, ported from docs/design/base.css (see docs/modules/design-system.md).
// Red is for scams only; the verdict stamp is the one loud element. Bitter + Fira Sans arrive in 7b.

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
    val amber: Color = Color(0xFFA86F00),
    val amberInk: Color = Color(0xFFE3A21A),
    val amberWash: Color = Color(0xFFFDF3DC),
    val green: Color = Color(0xFF1E7A4C),
    val greenWash: Color = Color(0xFFE3F1E8),
    val cloud: Color = Color(0xFF2F6DB5),
    val cloudWash: Color = Color(0xFFE7EFF9),
)

val LocalScamShieldColors = staticCompositionLocalOf { ScamShieldColors() }

@Composable
fun ScamShieldTheme(content: @Composable () -> Unit) {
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
    androidx.compose.runtime.CompositionLocalProvider(LocalScamShieldColors provides c) {
        MaterialTheme(colorScheme = scheme, content = content)
    }
}
