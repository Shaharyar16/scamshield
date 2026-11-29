package com.scamshield.app.history

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Index
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.Transaction
import kotlinx.coroutines.flow.Flow

/**
 * One past check, kept ONLY on this phone (Room, app-private storage, allowBackup is off). Never sent anywhere.
 *
 * PRIVACY: there is no raw message here. [maskedText] is core maskText() output (names, numbers, accounts, cards,
 * emails, hidden words and links reduced to placeholders), checked again with containsPii and a long-digit scrub
 * before it is written (see [buildRecord]). Flag quotes, reasons, advice and the second-opinion title are masked with
 * the same map. Built only by [buildRecord] / [buildScreenshotRecord].
 */
@Entity(tableName = "checks", indices = [Index("createdAt")])
data class CheckRecord(
    @PrimaryKey val id: String,
    val createdAt: Long,
    /** [CheckOrigin.wire]: typed, shared, sms, notification, screenshot. */
    val origin: String,
    /** Verdict.wire */
    val verdict: String,
    val confidence: Double,
    /** ScamCategory.wire */
    val category: String,
    /** Source.wire: rules, on-device, cloud. */
    val source: String,
    val latencyMs: Long,
    /** 0 = quick check, 1 = verdict model, 2 = cloud second opinion. */
    val stage: Int,
    /** The whole message, masked. Empty when it could not be masked safely (then nothing of it is kept). */
    val maskedText: String,
    /** At most 120 characters of [maskedText], never cut inside a placeholder. */
    val snippet: String,
    /** JSON list of [StoredFlag] (masked quote + masked reason). */
    val flagsJson: String,
    val advice: String,
    /** Stage-0 signal ids, comma separated (rule names, no message text). */
    val signals: String,
    /** QuickReason name when the answer is the quick check only although a model should have read it. */
    val quickReason: String?,
    /** JSON list of CallTrace: adapter, inference mode, SDK inferenceSource, ms, bytes. No prompts. */
    val callsJson: String,
    /** Bytes of masked prompt that may have left the phone for this check (0 = nothing left). */
    val bytesSent: Long,
    /** Exactly the masked message that went to the cloud for the verdict (CheckResult.sentToCloud), if any. */
    val sentPayload: String?,
    /** The second opinion's title, masked again on the phone. */
    val opinionTitle: String?,
    /** Exactly the masked message sent for the second opinion (SecondOpinion.maskedPayload). */
    val opinionPayload: String?,
    /** Gemini Nano status when the check ran (NanoStatus name). */
    val nanoStatus: String,
    val cloudModel: String,
    val promptVersion: String,
    /** Second stamp line for payment screenshots ("Looks edited"), else null. */
    val stampSmall: String?,
    /** 9.2b: the learned first check's score (0..1, 4 dp), null when it did not run. No n-grams (raw text). */
    val learnedScore: Double? = null,
    /** True only if the learned check changed the verdict (never while its ship gate is closed). */
    val learnedUsed: Boolean? = null,
)

@Dao
interface HistoryDao {
    /** Newest first. */
    @Query("SELECT * FROM checks ORDER BY createdAt DESC, id DESC")
    fun observeAll(): Flow<List<CheckRecord>>

    @Query("SELECT * FROM checks WHERE id = :id")
    suspend fun get(id: String): CheckRecord?

    @Query("SELECT * FROM checks ORDER BY createdAt DESC, id DESC")
    suspend fun all(): List<CheckRecord>

    @Query("SELECT COUNT(*) FROM checks")
    suspend fun count(): Int

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(record: CheckRecord)

    @Query("DELETE FROM checks WHERE id NOT IN (SELECT id FROM checks ORDER BY createdAt DESC, id DESC LIMIT :keep)")
    suspend fun trimTo(keep: Int)

    /** Insert or update, then keep only the newest [keep] checks. */
    @Transaction
    suspend fun save(record: CheckRecord, keep: Int = HISTORY_LIMIT) {
        upsert(record)
        trimTo(keep)
    }

    @Query("DELETE FROM checks WHERE id = :id")
    suspend fun delete(id: String)

    @Query("DELETE FROM checks")
    suspend fun deleteAll()
}

/** Retention: the last 200 checks. */
const val HISTORY_LIMIT = 200

/** v2 (9.2b): two nullable columns for the learned check. Old rows keep null; nothing else changes. */
val MIGRATION_1_2 = object : androidx.room.migration.Migration(1, 2) {
    override fun migrate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
        db.execSQL("ALTER TABLE checks ADD COLUMN learnedScore REAL")
        db.execSQL("ALTER TABLE checks ADD COLUMN learnedUsed INTEGER")
    }
}

@Database(entities = [CheckRecord::class], version = 2, exportSchema = false)
abstract class HistoryDatabase : RoomDatabase() {
    abstract fun dao(): HistoryDao

    companion object {
        const val NAME = "history.db"

        fun open(context: Context): HistoryDatabase =
            Room.databaseBuilder(context.applicationContext, HistoryDatabase::class.java, NAME).addMigrations(MIGRATION_1_2).build()
    }
}
