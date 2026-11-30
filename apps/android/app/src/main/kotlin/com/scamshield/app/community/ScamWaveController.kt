package com.scamshield.app.community

import com.scamshield.core.CommunityRow
import com.scamshield.core.ScamWave
import com.scamshield.core.ScamWaveConfig
import com.scamshield.core.aggregateReports
import com.scamshield.core.pickScamWave
import com.scamshield.core.scamWaveDismissKey
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import java.util.TimeZone

// "Going around this week" (Phase 9.4, docs/features/scam-wave.md), pure part (no android.*). Remote Config decides
// whether it shows (scam_wave_enabled), the threshold and an optional forced category; the wave itself comes from the
// masked community reports the board reads (same 14-day query, aggregateReports, core pickScamWave). Nothing about the
// user's own messages is read or sent. "Hide this for a week" keeps one key (category + local week) on the phone.

/** "Hide this for a week": the dismiss key the banner was hidden with (DataStore `scam_wave_hidden`). */
interface WaveDismissStore {
    val scamWaveHidden: Flow<String?>
    suspend fun setScamWaveHidden(key: String)
}

/** The banner to show: the wave and its dismiss key for this local week. */
data class WaveUi(val wave: ScamWave, val key: String)

class ScamWaveController(
    private val source: CommunitySource,
    private val store: WaveDismissStore,
    private val scope: CoroutineScope,
    private val clock: () -> Long = System::currentTimeMillis,
    private val tzOffsetMinutes: (Long) -> Int = { TimeZone.getDefault().getOffset(it) / 60_000 },
    /** How long to wait for the server's answer before keeping what the cache (or nothing) gave. */
    private val timeoutMs: Long = 20_000,
) {
    private var cfg: ScamWaveConfig? = null
    private var communityEnabled = true
    private var job: Job? = null
    private var failed = false
    private val picked = MutableStateFlow<ScamWave?>(null)

    /** The banner, or null (no wave, switched off, or hidden this week). */
    val state: StateFlow<WaveUi?> = combine(picked, store.scamWaveHidden) { wave, hidden ->
        wave?.let { WaveUi(it, scamWaveDismissKey(it.category, clock(), tzOffsetMinutes(clock()))) }?.takeIf { it.key != hidden }
    }.stateIn(scope, SharingStarted.Eagerly, null)

    /** Remote Config (scam_wave_*, community_enabled) arrived or changed: pick again only when something changed. */
    fun setConfig(next: ScamWaveConfig, community: Boolean) {
        if (next == cfg && community == communityEnabled) return
        cfg = next
        communityEnabled = community
        load()
    }

    private var override: String? = null

    /** Debug builds only (`--es wave <category>`): force a category like scam_wave_category; "auto" clears it. */
    fun debugOverride(category: String) {
        override = category.takeUnless { it == "auto" || it.isBlank() }
        load()
    }

    /** Back online after a failed read. */
    fun retryIfFailed() {
        if (failed) load()
    }

    private fun effective(): ScamWaveConfig? = cfg?.let { c -> override?.let { c.copy(category = it) } ?: c }

    private fun pick(rows: List<CommunityRow>) {
        picked.value = effective()?.let { pickScamWave(rows, it) }
    }

    private fun load() {
        job?.cancel()
        val c = effective() ?: return
        failed = false
        if (!c.enabled || !communityEnabled) {
            picked.value = null
            return
        }
        job = scope.launch {
            val now = clock()
            var got = false
            val last = try {
                withTimeoutOrNull(timeoutMs) {
                    source.observe(now)
                        .onEach { if (it is BoardEvent.Data) { pick(aggregateReports(it.reports.filter { r -> !r.seed }, now, tzOffsetMinutes(now)).rows); got = true } }
                        .first { it is BoardEvent.Failed || (it is BoardEvent.Data && !it.fromCache) }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                BoardEvent.Failed(offline = false)
            }
            if (last is BoardEvent.Failed) failed = true
            // Offline or blocked: a wave forced by Remote Config can still show, without counts.
            if (!got) pick(emptyList())
        }
    }

    fun hide() {
        val ui = state.value ?: return
        scope.launch { store.setScamWaveHidden(ui.key) }
    }
}
