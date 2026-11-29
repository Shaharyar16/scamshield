package com.scamshield.app.history

import android.app.Application
import android.database.sqlite.SQLiteDatabase
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * Room v1 -> v2 (9.2b: learnedScore, learnedUsed). A History database written by the 1.0.9 app (the exact v1 schema
 * and identity hash Room generated) opens with its rows intact, and new rows keep the learned check's score.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [36], application = Application::class)
class HistoryMigrationTest {
    private val v1Table = "CREATE TABLE IF NOT EXISTS `checks` (`id` TEXT NOT NULL, `createdAt` INTEGER NOT NULL, `origin` TEXT NOT NULL, " +
        "`verdict` TEXT NOT NULL, `confidence` REAL NOT NULL, `category` TEXT NOT NULL, `source` TEXT NOT NULL, `latencyMs` INTEGER NOT NULL, " +
        "`stage` INTEGER NOT NULL, `maskedText` TEXT NOT NULL, `snippet` TEXT NOT NULL, `flagsJson` TEXT NOT NULL, `advice` TEXT NOT NULL, " +
        "`signals` TEXT NOT NULL, `quickReason` TEXT, `callsJson` TEXT NOT NULL, `bytesSent` INTEGER NOT NULL, `sentPayload` TEXT, " +
        "`opinionTitle` TEXT, `opinionPayload` TEXT, `nanoStatus` TEXT NOT NULL, `cloudModel` TEXT NOT NULL, `promptVersion` TEXT NOT NULL, " +
        "`stampSmall` TEXT, PRIMARY KEY(`id`))"

    @Test fun v1DatabaseMigratesAndKeepsItsRows() = runBlocking {
        val app = ApplicationProvider.getApplicationContext<Application>()
        val file = app.getDatabasePath(HistoryDatabase.NAME)
        file.parentFile!!.mkdirs()
        SQLiteDatabase.openOrCreateDatabase(file, null).use { db ->
            db.execSQL(v1Table)
            db.execSQL("CREATE INDEX IF NOT EXISTS `index_checks_createdAt` ON `checks` (`createdAt`)")
            db.execSQL("CREATE TABLE IF NOT EXISTS room_master_table (id INTEGER PRIMARY KEY,identity_hash TEXT)")
            db.execSQL("INSERT OR REPLACE INTO room_master_table (id,identity_hash) VALUES(42, '68d951ed772131e565bad1a568ad4017')")
            db.execSQL(
                "INSERT INTO checks VALUES ('old', 1000, 'typed', 'scam', 0.9, 'fake_prize', 'rules', 0, 0, 'Win [PHONE_1]', 'Win [PHONE_1]', '[]', " +
                    "'Delete it.', 'prize', NULL, '[]', 0, NULL, NULL, NULL, 'UNAVAILABLE', 'm', 'v1', NULL)",
            )
            db.version = 1
        }
        val room = HistoryDatabase.open(app)
        try {
            val old = room.dao().get("old")!!
            assertEquals("Win [PHONE_1]", old.maskedText)
            assertNull(old.learnedScore)
            assertNull(old.learnedUsed)
            room.dao().save(old.copy(id = "new", createdAt = 2000, learnedScore = 0.8731, learnedUsed = false))
            val fresh = room.dao().get("new")!!
            assertEquals(0.8731, fresh.learnedScore!!, 0.0)
            assertEquals(false, fresh.learnedUsed)
            assertEquals(2, room.dao().count())
        } finally {
            room.close()
        }
    }

    /** A finished check's row keeps the learned score (4 dp) and nothing else from it (its n-grams come from the raw text). */
    @Test fun rowKeepsTheLearnedScoreOnly() = runBlocking {
        val text = com.scamshield.app.check.fx("s01").text
        val off = object : com.scamshield.core.ModelAdapters {
            override suspend fun isOnDeviceAvailable() = false
            override suspend fun runOnDevice(prompt: String, schema: com.scamshield.core.SchemaRef): com.scamshield.core.OnDeviceText = error("no")
            override suspend fun runHybrid(prompt: String, schema: com.scamshield.core.SchemaRef): com.scamshield.core.HybridText = error("no")
            override suspend fun runCloud(prompt: String, schema: com.scamshield.core.SchemaRef): com.scamshield.core.ModelText = error("no")
        }
        val out = com.scamshield.core.checkMessage(text, off, com.scamshield.core.CheckOptions(cloudEscalationEnabled = false))
        val learned = out.result.learned!!
        val row = buildRecord(
            HistoryInput("id", 1, CheckOrigin.TYPED, text, out.result, out.names, emptyList(), null, emptyList(), null,
                com.scamshield.app.check.NanoStatus.UNAVAILABLE, "m", "v"),
        )
        assertEquals(learned.score, row.learnedScore!!, 0.0)
        assertEquals(false, row.learnedUsed)
        // The row has no place for the n-grams: only these two learned columns exist.
        val learnedColumns = CheckRecord::class.java.declaredFields.map { it.name }.filter { it.startsWith("learned") }.toSet()
        assertEquals(setOf("learnedScore", "learnedUsed"), learnedColumns)
    }
}
