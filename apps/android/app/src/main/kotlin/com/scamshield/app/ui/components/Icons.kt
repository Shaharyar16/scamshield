package com.scamshield.app.ui.components

import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

// Line icons from the design files (24-unit viewBox, 2-unit round strokes). The laptop becomes a phone.

/** [mirror]: flipped in right-to-left (Urdu) layouts, for icons that point "back" or "forward". */
private fun lineIcon(name: String, vararg paths: String, stroke: Float = 2f, mirror: Boolean = false): ImageVector {
    val b = ImageVector.Builder(name = name, defaultWidth = 24.dp, defaultHeight = 24.dp, viewportWidth = 24f, viewportHeight = 24f, autoMirror = mirror)
    for (d in paths) {
        b.addPath(
            pathData = addPathNodes(d),
            fill = null,
            stroke = SolidColor(Color.Black),
            strokeLineWidth = stroke,
            strokeLineCap = StrokeCap.Round,
            strokeLineJoin = StrokeJoin.Round,
        )
    }
    return b.build()
}

object SsIcons {
    val Phone = lineIcon("phone", "M9 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M11 18h2")
    val Cloud = lineIcon("cloud", "M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.1 9.5 4.25 4.25 0 0 0 7 18z")
    val Quick = lineIcon("quick", "M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14z", "M20 20l-4-4")
    val ArrowDown = lineIcon("arrow-down", "M12 4v16", "M6 14l6 6 6-6")
    val Back = lineIcon("back", "M15 18l-6-6 6-6", mirror = true)
    val Paste = lineIcon("paste", "M9 4h6v3H9z", "M15 5h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2")
    val Check = lineIcon("check", "M5 12.5l4.5 4.5L19 7.5", stroke = 3.2f)
    // Bottom bar and settings (7f)
    val History = lineIcon("history", "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z", "M12 7.5V12l3 2")
    val Lock = lineIcon("lock", "M6 11h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z", "M8.5 11V8a3.5 3.5 0 0 1 7 0v3")
    val More = lineIcon("more", "M5 11a1 1 0 1 0 0 2a1 1 0 1 0 0-2z", "M12 11a1 1 0 1 0 0 2a1 1 0 1 0 0-2z", "M19 11a1 1 0 1 0 0 2a1 1 0 1 0 0-2z", stroke = 2.4f)
    val Never = lineIcon("never", "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z", "M6 6l12 12", stroke = 2.2f)
    val Chevron = lineIcon("chevron", "M9 6l6 6-6 6", mirror = true)
    val Gears = lineIcon("gears", "M4 7h10", "M18 7h2", "M16 5v4", "M4 17h4", "M12 17h8", "M10 15v4")
    /** "Read this to me" (web SpeakerIcon). */
    val Speaker = lineIcon("speaker", "M4 9.5h3.5L12 6v12l-4.5-3.5H4z", "M15.5 9.5a3.5 3.5 0 0 1 0 5", "M18 7a7 7 0 0 1 0 10")
    /** "Stop reading" (web StopIcon). */
    val Stop = lineIcon("stop", "M8.5 7h7a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 15.5v-7A1.5 1.5 0 0 1 8.5 7z")
    val Share = lineIcon("share", "M18 3a3 3 0 1 0 0 6a3 3 0 1 0 0-6z", "M6 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z", "M18 15a3 3 0 1 0 0 6a3 3 0 1 0 0-6z", "M8.6 13.5l6.8 4", "M15.4 6.5l-6.8 4")
    val Image = lineIcon("image", "M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z", "M4 16l5-5 4 4 2.5-2.5L20 17", "M15 7.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3z")
}

/** Decorative icon (the text next to it carries the meaning, so TalkBack skips it). */
@Composable
fun SsIcon(icon: ImageVector, tint: Color, size: Dp = 18.dp, modifier: Modifier = Modifier) {
    Icon(icon, contentDescription = null, tint = tint, modifier = modifier.size(size))
}
