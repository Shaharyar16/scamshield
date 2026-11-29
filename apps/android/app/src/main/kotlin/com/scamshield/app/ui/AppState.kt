package com.scamshield.app.ui

import com.scamshield.app.i18n.tr
import com.scamshield.app.history.CheckRecord
import com.scamshield.app.history.HistoryFilter

/** The four destinations in the bottom bar. Labels are always visible. */
enum class Tab(private val key: String) {
    CHECK("tab.check"), HISTORY("tab.history"), PRIVACY("tab.privacy"), MORE("tab.more");
    val label: String get() = tr(key)
}

/** Where the user is. Share, SMS and notification taps always land on [Tab.CHECK]. */
data class NavState(
    val tab: Tab = Tab.CHECK,
    /** A past check opened from History (read-only slip). */
    val recordId: String? = null,
    /** "Under the hood", opened from More. */
    val hood: Boolean = false,
    /** "Scams this week", opened from More. */
    val community: Boolean = false,
    /** "Family circle", opened from More. */
    val family: Boolean = false,
    /** The "Delete all checks?" dialog. */
    val confirmDeleteAll: Boolean = false,
)

data class HistoryUi(
    val records: List<CheckRecord> = emptyList(),
    val loaded: Boolean = true,
    val filter: HistoryFilter = HistoryFilter(),
    val filtersOpen: Boolean = false,
    /** "Your history was deleted." after Delete all. */
    val deleted: Boolean = false,
    /** "Check deleted. Undo" after deleting one row (QA7-P2-03). */
    val undoDeleted: Boolean = false,
)

/** "Download Gemini Nano" progress (AICore owns the model; the SDK never starts a download by itself). */
data class NanoDownloadUi(
    val running: Boolean = false,
    val bytesDone: Long = 0,
    val bytesTotal: Long = 0,
    val failed: Boolean = false,
) {
    /** 0..100, or null while the size is not known yet. */
    val percent: Int? get() = if (bytesTotal > 0) ((bytesDone * 100) / bytesTotal).toInt().coerceIn(0, 100) else null
}

data class PrefsUi(
    val largeText: Boolean = false,
    val shareReports: Boolean = false,
    val download: NanoDownloadUi = NanoDownloadUi(),
    /** "0.1.0" */
    val appVersion: String = "",
    /** The UI language (Phase 9.1), saved in DataStore. */
    val lang: com.scamshield.core.UiLang = com.scamshield.core.UiLang.DEFAULT,
)
