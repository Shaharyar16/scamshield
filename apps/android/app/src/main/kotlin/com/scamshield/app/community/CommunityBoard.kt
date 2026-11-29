package com.scamshield.app.community

import com.scamshield.app.i18n.tr
import com.scamshield.core.CommunitySummary
import com.scamshield.core.Language
import com.scamshield.core.ReportLite
import com.scamshield.core.ReportSite
import com.scamshield.core.aggregateReports
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

// "Scams this week" (docs/features/community-board.md), pure part: states, filters, aggregation via core.

sealed interface BoardEvent {
    data class Data(val reports: List<ReportLite>, val fromCache: Boolean) : BoardEvent
    data class Failed(val offline: Boolean) : BoardEvent
}

interface CommunitySource {
    fun observe(nowMs: Long): Flow<BoardEvent>
}

/** Filter chips (single select), same as the web. */
enum class BoardFilter(private val key: String) {
    ALL("board.f.all"), WHATSAPP("board.f.whatsapp"), SMS("board.f.sms"), EMAIL("board.f.email"), ROMAN_URDU("board.f.romanUrdu");

    val label: String get() = tr(key)

    fun matches(r: ReportLite): Boolean = when (this) {
        ALL -> true
        WHATSAPP -> r.site == ReportSite.WHATSAPP
        SMS -> r.site == ReportSite.SMS
        EMAIL -> r.site == ReportSite.GMAIL
        ROMAN_URDU -> r.language == Language.ROMAN_URDU
    }

    /** "No reports from {WhatsApp / SMS / email / Roman Urdu messages} in the last two weeks." */
    val emptyWords: String get() = when (this) {
        ALL -> ""
        WHATSAPP -> tr("board.fe.whatsapp")
        SMS -> tr("board.fe.sms")
        EMAIL -> tr("board.fe.email")
        ROMAN_URDU -> tr("board.fe.romanUrdu")
    }
}

enum class BoardPhase { LOADING, READY, OFFLINE_EMPTY, ERROR, OFF }

data class BoardUi(
    val phase: BoardPhase = BoardPhase.LOADING,
    val reports: List<ReportLite> = emptyList(),
    /** Showing reports loaded earlier while offline. */
    val stale: Boolean = false,
    val filter: BoardFilter = BoardFilter.ALL,
    val nowMs: Long = 0,
    val tzOffsetMinutes: Int = 0,
) {
    /** Aggregated for the current filter. */
    val summary: CommunitySummary get() = aggregateReports(reports.filter(filter::matches), nowMs, tzOffsetMinutes)
    /** "Includes {n} example reports added by the ScamShield team" counts all reports (not only the filtered ones). */
    val seedCount: Int get() = aggregateReports(reports, nowMs, tzOffsetMinutes).seedCount
}

object BoardCopy {
    val TITLE: String get() = tr("board.title")
    val SUB: String get() = tr("board.sub")
    val ROW_TITLE: String get() = tr("board.rowTitle")
    val ROW_BODY: String get() = tr("board.rowBody")
    val EMPTY: String get() = tr("board.empty")
    val REPORT_A_SCAM: String get() = tr("board.reportAScam")
    val SHOW_ALL: String get() = tr("board.showAll")
    val OFFLINE_STALE: String get() = tr("board.offlineStale")
    val OFFLINE_EMPTY: String get() = tr("board.offlineEmpty")
    val CHECK_A_MESSAGE: String get() = tr("board.checkAMessage")
    val ERROR: String get() = tr("board.error")
    val TRY_AGAIN: String get() = tr("board.tryAgain")
    val OFF: String get() = tr("board.off")
    val WHERE: String get() = tr("board.where")
    val GOT_ONE: String get() = tr("board.gotOne")
    val GOT_ONE_BODY: String get() = tr("board.gotOneBody")
    val REPORT_HINT: String get() = tr("board.reportHint")
    fun filterEmpty(f: BoardFilter) = tr("board.filterEmpty", "name" to f.emptyWords)
    fun seedNote(n: Int) = if (n == 1) tr("board.seedOne") else tr("board.seedMany", "n" to n)
        /**
     * Core trendFor() words in the UI language. Same thresholds as core (Community.kt trendFor, kept English for parity).
     */
    fun trendWords(trend: com.scamshield.core.Trend, thisWeek: Int, lastWeek: Int): String = when {
        trend == com.scamshield.core.Trend.NEW -> tr("board.trendNew")
        trend == com.scamshield.core.Trend.SAME -> tr("board.trendSame")
        thisWeek >= 3 && lastWeek >= 3 -> tr(
            if (trend == com.scamshield.core.Trend.UP) "board.trendUpPct" else "board.trendDownPct",
            "p" to kotlin.math.floor((Math.abs(thisWeek - lastWeek).toDouble() / lastWeek) * 100 + 0.5).toLong(),
        )
        else -> tr(if (trend == com.scamshield.core.Trend.UP) "board.trendUpFrom" else "board.trendDownFrom", "n" to lastWeek)
    }
    fun reportsLine(n: Int, trend: String) = tr("board.reportsLine", "reports" to (if (n == 1) tr("board.reportOne") else tr("board.reportMany", "n" to n)), "trend" to trend)
}

/**
 * Subscribes while the board is open (live, so a new report shows up without a reload) and stops when it closes.
 * Offline with nothing loaded: the offline state; offline with data: the data plus the amber banner.
 */
class CommunityController(
    private val source: CommunitySource,
    private val scope: CoroutineScope,
    private val online: StateFlow<Boolean>,
    private val clock: () -> Long = System::currentTimeMillis,
    private val tzOffsetMinutes: () -> Int = { java.util.TimeZone.getDefault().getOffset(System.currentTimeMillis()) / 60_000 },
) {
    private val _ui = MutableStateFlow(BoardUi())
    val ui: StateFlow<BoardUi> = _ui.asStateFlow()
    private var job: Job? = null
    private var enabled = true

    fun setEnabled(on: Boolean) {
        enabled = on
        if (!on) { stop(); _ui.update { it.copy(phase = BoardPhase.OFF) } }
        else if (_ui.value.phase == BoardPhase.OFF) _ui.update { it.copy(phase = BoardPhase.LOADING) }
    }

    fun open() {
        if (!enabled) return _ui.update { it.copy(phase = BoardPhase.OFF) }
        if (job?.isActive == true) return
        val now = clock()
        _ui.update { it.copy(phase = if (it.reports.isEmpty()) BoardPhase.LOADING else it.phase, nowMs = now, tzOffsetMinutes = tzOffsetMinutes()) }
        job = scope.launch {
            launch { online.collect { o -> if (!o) _ui.update { s -> settleOffline(s) } } }
            source.observe(now).collect { e ->
                _ui.update { s ->
                    when (e) {
                        is BoardEvent.Failed -> if (s.reports.isNotEmpty()) s.copy(phase = BoardPhase.READY, stale = true)
                            else s.copy(phase = if (e.offline || !online.value) BoardPhase.OFFLINE_EMPTY else BoardPhase.ERROR)
                        is BoardEvent.Data -> when {
                            !e.fromCache -> s.copy(phase = BoardPhase.READY, reports = e.reports, stale = false)
                            // Only the cache so far: wait for the server when online; show it (or the offline state) when not.
                            online.value -> if (e.reports.isEmpty()) s else s.copy(phase = BoardPhase.READY, reports = e.reports, stale = false)
                            e.reports.isEmpty() -> s.copy(phase = BoardPhase.OFFLINE_EMPTY, reports = emptyList())
                            else -> s.copy(phase = BoardPhase.READY, reports = e.reports, stale = true)
                        }
                    }
                }
            }
        }
    }

    private fun settleOffline(s: BoardUi): BoardUi = when {
        s.phase == BoardPhase.OFF -> s
        s.reports.isNotEmpty() -> s.copy(phase = BoardPhase.READY, stale = true)
        s.phase == BoardPhase.LOADING -> s.copy(phase = BoardPhase.OFFLINE_EMPTY)
        else -> s
    }

    fun retry() {
        stop()
        _ui.update { it.copy(phase = BoardPhase.LOADING) }
        open()
    }

    fun stop() {
        job?.cancel()
        job = null
    }

    fun setFilter(f: BoardFilter) = _ui.update { it.copy(filter = f) }
}
