package com.scamshield.app.sms

import android.content.Context
import com.scamshield.app.check.ErrorLog
import java.io.File
import java.util.UUID

/**
 * Hands a warned text message from the SMS receiver to the Check screen, keyed by a random id. The notification's
 * PendingIntent carries only the id (never the text), so no other app can read the message from the intent.
 *
 * The text lives in memory and, in case Android stops the app between the warning and the tap, in one file in the
 * app's private no-backup folder (other apps can't read it; allowBackup is off). An entry is deleted as soon as it
 * is opened, after [maxAgeMs], or when more than [maxEntries] are waiting. Only warned messages are kept here.
 */
class PendingSmsStore(private val dir: File, private val clock: () -> Long = System::currentTimeMillis) {
    private val memory = LinkedHashMap<String, Pair<Long, String>>()

    @Synchronized
    fun put(text: String): String {
        prune()
        val id = UUID.randomUUID().toString()
        val now = clock()
        memory[id] = now to text
        runCatching {
            dir.mkdirs()
            File(dir, id).writeText(text, Charsets.UTF_8)
        }.onFailure { ErrorLog.w("ScamShield.Pending", "Could not save the warned message", it) }
        return id
    }

    /** The message for [id], removed from the store. Null if unknown, expired or not a valid id. */
    @Synchronized
    fun take(id: String?): String? {
        if (id == null || !ID.matches(id)) return null // never touch a path built from an unchecked string
        val file = File(dir, id)
        val mem = memory.remove(id)
        val fromFile = if (mem == null && file.isFile && clock() - file.lastModified() <= maxAgeMs) runCatching { file.readText(Charsets.UTF_8) }.onFailure { ErrorLog.w("ScamShield.Pending", "Could not read the warned message", it) }.getOrNull() else null
        file.delete()
        val text = mem?.takeIf { clock() - it.first <= maxAgeMs }?.second ?: fromFile
        return text
    }

    /** Drop everything (for example when SMS protection is switched off). */
    @Synchronized
    fun clear() {
        memory.clear()
        dir.listFiles()?.forEach { it.delete() }
    }

    @Synchronized
    fun size(): Int = memory.size

    private fun prune() {
        val now = clock()
        memory.entries.removeAll { now - it.value.first > maxAgeMs }
        val files = dir.listFiles()?.filter { it.isFile }.orEmpty()
        files.filter { now - it.lastModified() > maxAgeMs || !ID.matches(it.name) }.forEach { it.delete() }
        val left = files.filter { it.exists() }.sortedBy { it.lastModified() }
        if (left.size >= maxEntries) left.take(left.size - maxEntries + 1).forEach { f -> f.delete(); memory.remove(f.name) }
        while (memory.size >= maxEntries) memory.remove(memory.keys.first())
    }

    companion object {
        val maxAgeMs: Long = 24L * 60 * 60 * 1000
        const val maxEntries = 20
        private val ID = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")

        @Volatile private var instance: PendingSmsStore? = null

        fun get(context: Context): PendingSmsStore = instance ?: synchronized(this) {
            instance ?: PendingSmsStore(File(context.applicationContext.noBackupFilesDir, "pending_sms")).also { instance = it }
        }
    }
}
