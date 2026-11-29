package com.scamshield.app.history

import com.scamshield.app.check.ErrorLog
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.launch

/** Where finished checks go. The check flow never waits for it, and a failure never breaks a check. */
fun interface HistorySink {
    fun save(record: CheckRecord)
}

/** Room-backed history: masked rows only, newest 200 kept, on this phone only. */
class HistoryRepository(
    private val dao: HistoryDao,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
) : HistorySink {
    val records: Flow<List<CheckRecord>> = dao.observeAll()

    override fun save(record: CheckRecord) {
        scope.launch {
            runCatching { dao.save(record) }.onFailure { ErrorLog.w(TAG, "Could not save a check to history", it) }
        }
    }

    suspend fun get(id: String): CheckRecord? = dao.get(id)

    fun delete(id: String) {
        scope.launch { runCatching { dao.delete(id) }.onFailure { ErrorLog.w(TAG, "Could not delete a check", it) } }
    }

    fun deleteAll() {
        scope.launch { runCatching { dao.deleteAll() }.onFailure { ErrorLog.w(TAG, "Could not delete history", it) } }
    }

    private companion object { const val TAG = "ScamShield.History" }
}
