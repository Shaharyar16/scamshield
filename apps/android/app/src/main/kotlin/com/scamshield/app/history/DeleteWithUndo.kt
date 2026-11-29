package com.scamshield.app.history

/**
 * "Delete this check" with an Undo (QA7-P2-03). The row is deleted at once; the masked copy that was already on the
 * phone is held in memory until the snackbar goes away, so Undo puts the very same row back (same id and time).
 * Nothing new is stored: it is the History row itself, already masked.
 */
class DeleteWithUndo(private val delete: (String) -> Unit, private val restore: (CheckRecord) -> Unit) {
    var pending: CheckRecord? = null
        private set

    fun delete(record: CheckRecord) {
        delete(record.id)
        pending = record
    }

    /** True when a row was put back. */
    fun undo(): Boolean {
        val r = pending ?: return false
        pending = null
        restore(r)
        return true
    }

    fun dismiss() { pending = null }
}
