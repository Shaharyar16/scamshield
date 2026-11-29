package com.scamshield.app.community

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
enum class BoardFilter(val label: String) {
    ALL("All"), WHATSAPP("WhatsApp"), SMS("SMS"), EMAIL("Email"), ROMAN_URDU("Roman Urdu");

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
        WHATSAPP -> "WhatsApp"
        SMS -> "SMS"
        EMAIL -> "email"
        ROMAN_URDU -> "Roman Urdu messages"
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
    const val TITLE = "Scams going around this week"
    const val SUB = "Shared by ScamShield users with names, numbers and accounts masked. Show this to your parents."
    const val ROW_TITLE = "Scams this week"
    const val ROW_BODY = "Which scams are going around right now, with names and numbers masked."
    const val EMPTY = "No scams reported in the last two weeks. That’s good news, but stay careful."
    const val REPORT_A_SCAM = "Report a scam"
    const val SHOW_ALL = "Show all"
    const val OFFLINE_STALE = "You’re offline. Showing the reports we loaded earlier."
    const val OFFLINE_EMPTY = "You’re offline. The scams board needs the internet. Checking messages still works on this phone."
    const val CHECK_A_MESSAGE = "Check a message"
    const val ERROR = "We couldn’t load the scams board. Try again in a minute."
    const val TRY_AGAIN = "Try again"
    const val OFF = "The scams board is turned off for now. Checking messages still works."
    const val WHERE = "Where they arrive"
    const val GOT_ONE = "Got one we haven’t seen?"
    const val GOT_ONE_BODY = "Share it and ScamShield hides names, numbers and accounts on your phone first. Your own name and number are never included."
    const val REPORT_HINT = "Check the message first. Then you can share a masked copy with “Report this scam”."
    fun filterEmpty(f: BoardFilter) = "No reports from ${f.emptyWords} in the last two weeks."
    fun seedNote(n: Int) = "Includes $n example reports added by the ScamShield team to show how the board works."
    fun reportsLine(n: Int, trend: String) = (if (n == 1) "1 report" else "$n reports") + ", $trend"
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
