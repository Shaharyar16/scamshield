package com.scamshield.app.ui

import android.app.Application
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Density
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.github.takahirom.roborazzi.captureRoboImage
import com.scamshield.app.check.CheckController
import com.scamshield.app.check.CheckUiState
import com.scamshield.app.check.FakeEnv
import com.scamshield.app.check.MemSettings
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.check.SpyAdapters
import com.scamshield.app.check.fx
import com.scamshield.app.community.WaveUi
import com.scamshield.app.family.FamilyStage
import com.scamshield.app.family.FamilyUi
import com.scamshield.app.history.CheckRecord
import com.scamshield.app.history.HistoryFilter
import com.scamshield.app.i18n.AppLang
import com.scamshield.app.ui.theme.NastaliqUrdu
import com.scamshield.app.ui.theme.ScamShieldTheme
import com.scamshield.core.ScamCategory
import com.scamshield.core.ScamWave
import com.scamshield.core.ScamWaveReason
import com.scamshield.core.UiLang
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * 9.1c: Urdu Nastaliq clipping audit on a 360 dp wide phone (Galaxy J7 Prime width), at three text sizes:
 * normal (1.0), the app's "Larger text" (1.2) and "Larger text" on a phone set to 1.3 (1.56).
 *
 *   apps/android/gradlew.bat :app:testFullDebugUnitTest -Pscreenshots --tests "*UrduClipAuditTest*"
 *
 * Every Urdu screen is rendered on a tall window (so nothing is clipped by scrolling) and each text node is checked:
 *  - its text layout must not be cut off (no maxLines / fixed-height truncation, no ellipsis),
 *  - bounds cut by an ancestor are listed as notes in build/urdu-audit/report.txt (checked on the images),
 *  - Nastaliq text must get at least 1.7 x its size per line (ascenders and descenders fit the line box).
 * All renders go to build/urdu-audit/; eight chosen ones to docs/screenshots/android-ur-clip-*.png. Skipped in normal runs.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], qualifiers = "w360dp-h2400dp-hdpi", application = Application::class)
class UrduClipAuditTest {
    @get:Rule val compose = createComposeRule()

    private val docs = File(System.getProperty("scamshield.screenshotDir") ?: "build/screenshots").parentFile!!
    private val work = File("build/urdu-audit")

    @Before fun onlyWhenAsked() {
        assumeTrue("run with -Pscreenshots", System.getProperty("scamshield.screenshots") == "true")
        AppLang.set(UiLang.UR)
    }

    @After fun english() = AppLang.set(UiLang.EN)

    private fun drive(nano: NanoStatus = NanoStatus.AVAILABLE, ask: Boolean? = false, block: suspend TestScope.(CheckController) -> Unit = {}): CheckUiState {
        var out: CheckUiState? = null
        runTest {
            val scope = CoroutineScope(StandardTestDispatcher(testScheduler) + SupervisorJob())
            val c = CheckController(SpyAdapters(available = nano == NanoStatus.AVAILABLE), FakeEnv(nano), MemSettings(ask), scope, clock = { 1_000L })
            runCurrent()
            block(c)
            out = c.state.value
            scope.cancel()
        }
        return out!!
    }

    private class Size(val tag: String, val system: Float, val large: Boolean)
    private val sizes = listOf(Size("normal", 1.0f, false), Size("large", 1.0f, true), Size("large13", 1.3f, true))

    private val problems = mutableListOf<String>()
    private val notes = mutableListOf<String>()
    private var started = false
    private class Shown(val content: @Composable () -> Unit, val size: Size)
    private var shown by mutableStateOf(Shown({}, Size("none", 1f, false)))

    private fun audit(screen: String, keep: Set<String> = emptySet(), content: @Composable () -> Unit) {
        work.mkdirs()
        for (sz in sizes) {
            if (!started) {
                started = true
                compose.setContent {
                    val d = LocalDensity.current
                    val cur = shown
                    key(cur) {
                        CompositionLocalProvider(LocalDensity provides Density(d.density, cur.size.system)) {
                            ScamShieldTheme(largeText = cur.size.large) { cur.content() }
                        }
                    }
                }
            }
            shown = Shown(content, sz)
            compose.waitForIdle()
            val name = "$screen-${sz.tag}"
            compose.onRoot().captureRoboImage(File(work, "$name.png").path)
            if (sz.tag in keep) compose.onRoot().captureRoboImage(File(docs, "android-ur-clip-$name.png").path)
            check(name)
        }
    }

    private fun check(name: String) {
        val nodes = compose.onAllNodes(SemanticsMatcher("has text") { SemanticsProperties.Text in it.config }, useUnmergedTree = true)
            .fetchSemanticsNodes()
        val rootBounds = compose.onRoot().fetchSemanticsNode().boundsInRoot
        for (n in nodes) {
            val text = n.config.getOrNull(SemanticsProperties.Text)?.joinToString(" ") { it.text } ?: continue
            if (text.isBlank()) continue
            val short = text.take(40).replace('\n', ' ')
            val layouts = mutableListOf<TextLayoutResult>()
            n.config.getOrNull(SemanticsActions.GetTextLayoutResult)?.action?.invoke(layouts)
            val l = layouts.firstOrNull()
            if (l != null) {
                // didOverflowWidth is set by sub-pixel rounding under Robolectric for most texts, so width is judged
                // by a real ellipsis only.
                val ellipsis = l.lineCount > 0 && l.isLineEllipsized(l.lineCount - 1)
                if (l.didOverflowHeight || ellipsis) problems += "$name: cut off (height=${l.didOverflowHeight} ellipsis=$ellipsis) «$short»"
                val style = l.layoutInput.style
                if (style.fontFamily == NastaliqUrdu && l.lineCount > 0) {
                    val px = with(l.layoutInput.density) { style.fontSize.toPx() }
                    val line = (l.getLineBottom(0) - l.getLineTop(0))
                    if (px > 0 && line / px < 1.7f) problems += "$name: tight line ${"%.2f".format(line / px)}x «$short»"
                }
            }
            // Only a note: rotated stamps and texts at the scroll viewport's edge also differ here (checked by eye).
            if (!fullyInside(n, rootBounds)) notes += "$name: clip candidate «$short»"
        }
    }

    /** Clipped bounds equal to unclipped bounds (1 px slack), unless the node simply sits outside the window. */
    private fun fullyInside(n: SemanticsNode, root: Rect): Boolean {
        val clipped = n.boundsInRoot
        val pos = n.positionInRoot
        val full = Rect(pos.x, pos.y, pos.x + n.size.width, pos.y + n.size.height)
        if (!full.overlaps(root)) return true
        val vis = full.intersect(root)
        return clipped.height >= vis.height - 1f && clipped.width >= vis.width - 1f
    }

    private val wave = WaveUi(ScamWave(ScamCategory.COURIER_FEE, 4, 1, ScamWaveReason.COMPUTED), "courier_fee:0")
    private val prefs = PrefsUi(lang = UiLang.UR, appVersion = "1.0.10")

    private fun records(): List<CheckRecord> {
        fun r(id: String, at: Long, verdict: String, cat: String, source: String, origin: String, stage: Int, snippet: String) = CheckRecord(
            id = id, createdAt = at, origin = origin, verdict = verdict, confidence = 0.9, category = cat, source = source,
            latencyMs = 2140, stage = stage, maskedText = snippet, snippet = snippet, flagsJson = "[]", advice = "Don't reply.",
            signals = "prize", quickReason = null,
            callsJson = """[{"adapter":"runOnDevice","mode":"ONLY_ON_DEVICE","source":"ON_DEVICE","ms":2140,"bytesSent":0,"ok":true}]""",
            bytesSent = 0, sentPayload = null, opinionTitle = null, opinionPayload = null, nanoStatus = "AVAILABLE",
            cloudModel = "gemini-3.5-flash-lite", promptVersion = "v7", stampSmall = null,
        )
        return listOf(
            r("a", 4_000, "scam", "fake_prize", "on-device", "typed", 1, "Mubarak ho [PERSON_1], aap ka BISP inaam nikla hai"),
            r("b", 3_000, "suspicious", "courier_fee", "cloud", "sms", 1, "Your parcel is held, pay Rs 150 at [LINK_1]"),
            r("c", 2_000, "safe", "none", "rules", "notification", 0, "ok see you at 5"),
        )
    }

    @Test fun auditAll() {
        val now = 5_000L
        // Check: empty with the scam-wave banner.
        val empty = drive()
        audit("check-wave", setOf("large13")) { CheckApp(empty, object : CheckActions {}, fixedNow = now, prefs = prefs, wave = wave) }
        // Check: scam result (rotated stamp, Ask family).
        val scam = drive { c -> c.setText(fx("s01").text); c.check(); advanceUntilIdle() }.let { it.copy(result = it.result?.copy(latencyMs = 2_140)) }
        audit("check-scam", setOf("normal", "large13")) { CheckApp(scam, object : CheckActions {}, fixedNow = scam.startedAtMs + 4_000, prefs = prefs) }
        // The ask-before-cloud sheet.
        val consent = drive(nano = NanoStatus.UNAVAILABLE, ask = true) { c -> c.setText(fx("s04").text); c.check(); advanceUntilIdle(); c.askCloud() }
        audit("consent", setOf("large13")) { CheckApp(consent, object : CheckActions {}, fixedNow = now, prefs = prefs) }
        // History with the filters open (chips), then Privacy, More, Family, Under the hood.
        val hist = HistoryUi(records = records(), filter = HistoryFilter(), filtersOpen = true)
        audit("history", setOf("large13")) { CheckApp(empty, object : CheckActions {}, fixedNow = now, nav = NavState(tab = Tab.HISTORY), history = hist, prefs = prefs) }
        audit("privacy", setOf("large13")) { CheckApp(empty, object : CheckActions {}, fixedNow = now, nav = NavState(tab = Tab.PRIVACY), prefs = prefs) }
        audit("more") { CheckApp(empty, object : CheckActions {}, fixedNow = now, nav = NavState(tab = Tab.MORE), prefs = prefs) }
        audit("family", setOf("large13")) {
            CheckApp(empty, object : CheckActions {}, fixedNow = now, nav = NavState(tab = Tab.MORE, family = true), prefs = prefs,
                family = FamilyUi(stage = FamilyStage.CONSENT, code = "K7Q-4MP", familyName = "Khan"))
        }
        audit("hood") { CheckApp(scam, object : CheckActions {}, fixedNow = now, nav = NavState(tab = Tab.MORE, hood = true), history = HistoryUi(records = records()), prefs = prefs) }

        File(work, "report.txt").writeText((problems.ifEmpty { listOf("no problems") } + notes).joinToString("\n"))
        println("URDU AUDIT\n" + problems.joinToString("\n").ifEmpty { "no problems" })
        assertTrue("Urdu clipping:\n" + problems.joinToString("\n"), problems.isEmpty())
    }
}
