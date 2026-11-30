package com.scamshield.app.community

import com.scamshield.app.remote.REMOTE_DEFAULTS
import com.scamshield.app.remote.parseRemoteValues
import com.scamshield.core.Language
import com.scamshield.core.ReportLite
import com.scamshield.core.ReportSite
import com.scamshield.core.SCAM_WAVE_DEFAULTS
import com.scamshield.core.ScamCategory
import com.scamshield.core.ScamWaveConfig
import com.scamshield.core.ScamWaveReason
import com.scamshield.core.UiLang
import com.scamshield.core.scamWaveDismissKey
import com.scamshield.core.scamWaveText
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** "Going around this week" (9.4): Remote Config + masked reports -> core pickScamWave -> banner, hidden for a week. */
@OptIn(ExperimentalCoroutinesApi::class)
class ScamWaveControllerTest {
    private val day = 86_400_000L
    private val now = 1_795_000_000_000L // a fixed instant

    private class MemStore : WaveDismissStore {
        val flow = MutableStateFlow<String?>(null)
        override val scamWaveHidden: Flow<String?> = flow
        override suspend fun setScamWaveHidden(key: String) { flow.value = key }
    }

    /** Emits [events] once each (like Firestore: cache first, then the server), then stays open. */
    private class FakeSource(val events: List<BoardEvent>) : CommunitySource {
        var opened = 0
        override fun observe(nowMs: Long): Flow<BoardEvent> = flow {
            opened++
            for (e in events) emit(e)
            CompletableDeferred<Unit>().await()
        }
    }

    private fun report(cat: ScamCategory, daysAgo: Int) = ReportLite(cat, "Pay to [PHONE_1]", ReportSite.SMS, Language.EN, now - daysAgo * day - 3_600_000)

    private val courierWave = listOf(0, 1, 2, 3).map { report(ScamCategory.COURIER_FEE, it) } + report(ScamCategory.COURIER_FEE, 9) +
        listOf(0, 1, 2, 4, 5).map { report(ScamCategory.OTHER, it) }

    private fun run(block: suspend TestScope.(CoroutineScope) -> Unit) = runTest {
        val scope = CoroutineScope(StandardTestDispatcher(testScheduler) + SupervisorJob())
        try { block(scope) } finally { scope.cancel() }
    }

    private fun controller(scope: CoroutineScope, source: CommunitySource, store: MemStore = MemStore(), clock: () -> Long = { now }) =
        ScamWaveController(source, store, scope, clock = clock, tzOffsetMinutes = { 300 })

    @Test fun risingCategoryFromServerReportsShowsWithItsCount() = run { scope ->
        val source = FakeSource(listOf(BoardEvent.Data(emptyList(), fromCache = true), BoardEvent.Data(courierWave, fromCache = false)))
        val c = controller(scope, source)
        c.setConfig(SCAM_WAVE_DEFAULTS, community = true)
        advanceUntilIdle()
        val ui = assertNotNullAnd(c.state.value)
        assertEquals(ScamCategory.COURIER_FEE, ui.wave.category)
        assertEquals(4, ui.wave.thisWeek)
        assertEquals(ScamWaveReason.COMPUTED, ui.wave.reason)
        assertEquals(scamWaveDismissKey(ScamCategory.COURIER_FEE, now, 300), ui.key)
        val t = scamWaveText(ui.wave, UiLang.EN)
        assertEquals("Going around this week: Courier fee", t.title)
        assertEquals("4 masked reports in the last 7 days.", t.body)
        // "other" never counts as a wave, even with more reports.
        assertTrue(ui.wave.category != ScamCategory.OTHER)
    }

    @Test fun seededExampleReportsNeverMakeAWave() = run { scope ->
        // QA10-P1-04: the board's seeded examples are labelled there; the banner must not count them as real reports.
        val source = FakeSource(listOf(BoardEvent.Data(courierWave.map { it.copy(seed = true) }, fromCache = false)))
        val c = controller(scope, source)
        c.setConfig(SCAM_WAVE_DEFAULTS, community = true)
        advanceUntilIdle()
        assertEquals(null, c.state.value)
    }

    @Test fun remoteConfigSwitchesItOffAndOnWithoutARelease() = run { scope ->
        val source = FakeSource(listOf(BoardEvent.Data(courierWave, fromCache = false)))
        val c = controller(scope, source)
        val off = parseRemoteValues { if (it == "scam_wave_enabled") "false" else REMOTE_DEFAULTS.getValue(it) }.scamWave
        c.setConfig(off, community = true)
        advanceUntilIdle()
        assertNull(c.state.value)
        assertEquals("nothing is read while it is off", 0, source.opened)
        c.setConfig(parseRemoteValues { REMOTE_DEFAULTS.getValue(it) }.scamWave, community = true)
        advanceUntilIdle()
        assertNotNull(c.state.value)
        // A higher threshold hides it again; community_enabled = false hides it too.
        c.setConfig(ScamWaveConfig(true, 5, ""), community = true); advanceUntilIdle()
        assertNull(c.state.value)
        c.setConfig(SCAM_WAVE_DEFAULTS, community = false); advanceUntilIdle()
        assertNull(c.state.value)
    }

    @Test fun forcedCategoryShowsEvenOfflineWithoutCounts() = run { scope ->
        val source = FakeSource(listOf(BoardEvent.Failed(offline = true)))
        val c = controller(scope, source)
        val forced = parseRemoteValues { if (it == "scam_wave_category") "fake_job" else REMOTE_DEFAULTS.getValue(it) }.scamWave
        c.setConfig(forced, community = true)
        advanceUntilIdle()
        val ui = assertNotNullAnd(c.state.value)
        assertEquals(ScamCategory.FAKE_JOB, ui.wave.category)
        assertEquals(ScamWaveReason.CONFIG, ui.wave.reason)
        assertEquals("Many people are getting this kind of message right now.", scamWaveText(ui.wave, UiLang.EN).body)
        // Not forced: offline means no banner.
        c.setConfig(SCAM_WAVE_DEFAULTS, community = true); advanceUntilIdle()
        assertNull(c.state.value)
    }

    @Test fun serverNeverAnswersKeepsTheCachedPick() = run { scope ->
        val source = FakeSource(listOf(BoardEvent.Data(courierWave, fromCache = true)))
        val c = controller(scope, source)
        c.setConfig(SCAM_WAVE_DEFAULTS, community = true)
        advanceTimeBy(25_000); advanceUntilIdle()
        assertEquals(ScamCategory.COURIER_FEE, c.state.value?.wave?.category)
    }

    @Test fun hideThisForAWeekLastsUntilNextMonday() = run { scope ->
        var clock = now
        val store = MemStore()
        val source = FakeSource(listOf(BoardEvent.Data(courierWave, fromCache = false)))
        val c = controller(scope, source, store) { clock }
        c.setConfig(SCAM_WAVE_DEFAULTS, community = true)
        advanceUntilIdle()
        val key = assertNotNullAnd(c.state.value).key
        c.hide(); advanceUntilIdle()
        assertEquals(key, store.flow.value)
        assertNull(c.state.value)
        // A new controller (app restart) with the same stored key: still hidden.
        val again = controller(scope, source, store) { clock }
        again.setConfig(SCAM_WAVE_DEFAULTS, community = true); advanceUntilIdle()
        assertNull(again.state.value)
        // Next local week: the key changes, so it shows again.
        clock = now + 7 * day
        val nextWeek = controller(scope, FakeSource(listOf(BoardEvent.Data(courierWave.map { it.copy(createdAtMs = it.createdAtMs + 7 * day) }, false))), store) { clock }
        nextWeek.setConfig(SCAM_WAVE_DEFAULTS, community = true); advanceUntilIdle()
        assertNotNull(nextWeek.state.value)
    }

    private fun <T> assertNotNullAnd(v: T?): T { assertNotNull(v); return v!! }
}
