package com.scamshield.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.scamshield.app.ui.theme.LocalScamShieldColors
import com.scamshield.app.ui.theme.ScamShieldTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContent { ScamShieldTheme { PlaceholderScreen() } }
    }
}

/** Placeholder until the check screen lands (Phase 7b). Text sizes are in sp, so they follow the font scale. */
@Composable
fun PlaceholderScreen() {
    val c = LocalScamShieldColors.current
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(c.paper)
            .safeDrawingPadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 32.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text(
            "ScamShield",
            color = c.ink,
            fontFamily = FontFamily.Serif,
            fontWeight = FontWeight.Bold,
            fontSize = 30.sp,
            modifier = Modifier.semantics { heading() },
        )
        Text(
            "A private scam checker for your messages.",
            color = c.ink2,
            fontSize = 18.sp,
            lineHeight = 26.sp,
        )
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(c.surface, RoundedCornerShape(8.dp))
                .border(1.dp, c.line, RoundedCornerShape(8.dp))
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text("Checks stay on this phone when they can.", color = c.green, fontSize = 17.sp, fontWeight = FontWeight.Medium)
            Text(
                "When a deeper look is needed, names, numbers and account details are hidden on the phone first.",
                color = c.ink,
                fontSize = 17.sp,
                lineHeight = 25.sp,
            )
        }
        Text("The message check is coming in the next version.", color = c.ink3, fontSize = 15.sp)
    }
}

@Preview(showBackground = true)
@Composable
private fun PlaceholderPreview() {
    ScamShieldTheme { PlaceholderScreen() }
}
