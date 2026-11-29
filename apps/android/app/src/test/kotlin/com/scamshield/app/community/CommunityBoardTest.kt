package com.scamshield.app.community

import com.scamshield.core.Language
import com.scamshield.core.ReportLite
import com.scamshield.core.ReportSite
import com.scamshield.core.ScamCategory
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

private class FakeSource : CommunitySource {
    val events = MutableSharedFlow<BoardEvent>(replay = 0, extraBufferCapacity = 8)
    var subscriptions = 0
    override fun observe(nowMs: Long): Flow<BoardEvent> { subscriptions++; return events }
}

private const val NOW = 1_764_417_600_000L // 2026-11-29 12:00 UTC

private fun r(cat: ScamCategory, site: ReportSite, daysAgo: Int, lang: Language = Language.EN, seed: Boolean = false) =
    ReportLite(cat, "Example [PHONE_1] $daysAgo", site, lang, NOW - daysAgo * 86_400_000L - 3_600_000L, seed)

@OptIn(ExperimentalCoroutinesApi::class)
class CommunityBoardTest {
    @Test fun statesFiltersAndAggregation() = runTest {
        val scope = CoroutineScope(StandardTestDispatcher(testScheduler) + SupervisorJob())
        val online = MutableStateFlow(true)
        val src = FakeSource()
        val b = CommunityController(src, scope, online, clock = { NOW }, tzOffsetMinutes = { 300 })
        b.open(); runCurrent()
        assertEquals(BoardPhase.LOADING, b.ui.value.phase)
        // An empty cache while online: keep loading until the server answers.
        src.events.emit(BoardEvent.Data(emptyList(), fromCache = true)); runCurrent()
        assertEquals(BoardPhase.LOADING, b.ui.value.phase)
        val reports = listOf(
            r(ScamCategory.FAKE_PRIZE, ReportSite.WHATSAPP, 0, Language.ROMAN_URDU, seed = true), r(ScamCategory.FAKE_PRIZE, ReportSite.SMS, 1),
            r(ScamCategory.FAKE_PRIZE, ReportSite.WHATSAPP, 9), r(ScamCategory.ACCOUNT_BLOCKED, ReportSite.SMS, 2),
        )
        src.events.emit(BoardEvent.Data(reports, fromCache = false)); runCurrent()
        val ui = b.ui.value
        assertEquals(BoardPhase.READY, ui.phase)
        assertFalse(ui.stale)
        assertEquals(listOf(ScamCategory.FAKE_PRIZE, ScamCategory.ACCOUNT_BLOCKED), ui.summary.rows.map { it.category })
        assertEquals("up from 1", ui.summary.rows[0].trendText)
        assertEquals(1, ui.seedCount)
        assertEquals(100, ui.summary.sites.sumOf { it.percent })
        b.setFilter(BoardFilter.SMS)
        assertEquals(2, b.ui.value.summary.total)
        b.setFilter(BoardFilter.EMAIL)
        assertTrue("filter empty", b.ui.value.summary.rows.isEmpty())
        b.setFilter(BoardFilter.ROMAN_URDU)
        assertEquals(1, b.ui.value.summary.total)
        assertEquals("No reports from Roman Urdu messages in the last two weeks.", BoardCopy.filterEmpty(BoardFilter.ROMAN_URDU))
        // Offline with data: keep it, with the banner.
        online.value = false; runCurrent()
        assertEquals(BoardPhase.READY, b.ui.value.phase)
        assertTrue(b.ui.value.stale)
        b.stop()
    }

    @Test fun offlineEmptyErrorAndTurnedOff() = runTest {
        val scope = CoroutineScope(StandardTestDispatcher(testScheduler) + SupervisorJob())
        val online = MutableStateFlow(false)
        val src = FakeSource()
        val b = CommunityController(src, scope, online, clock = { NOW }, tzOffsetMinutes = { 0 })
        b.open(); runCurrent()
        src.events.emit(BoardEvent.Data(emptyList(), fromCache = true)); runCurrent()
        assertEquals(BoardPhase.OFFLINE_EMPTY, b.ui.value.phase)
        online.value = true
        b.retry(); runCurrent()
        src.events.emit(BoardEvent.Failed(offline = false)); runCurrent()
        assertEquals(BoardPhase.ERROR, b.ui.value.phase)
        src.events.emit(BoardEvent.Data(emptyList(), fromCache = false)); runCurrent()
        assertEquals("no reports in 14 days = the empty state", BoardPhase.READY, b.ui.value.phase)
        assertTrue(b.ui.value.reports.isEmpty())
        // Remote Config community_enabled = false.
        b.setEnabled(false)
        assertEquals(BoardPhase.OFF, b.ui.value.phase)
        val before = src.subscriptions
        b.open(); runCurrent()
        assertEquals("no query while turned off", before, src.subscriptions)
    }
}
