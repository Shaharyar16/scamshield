package com.scamshield.app.history

import android.app.Application
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** Room DAO on an in-memory database (Robolectric's SQLite): order, upsert, retention, delete one, delete all. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [36], application = Application::class)
class HistoryDaoTest {
    private lateinit var db: HistoryDatabase
    private lateinit var dao: HistoryDao

    @Before fun open() {
        db = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext<Application>(), HistoryDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        dao = db.dao()
    }

    @After fun close() = db.close()

    @Test fun newestFirstAndUpsertKeepsOneRow() = runBlocking {
        dao.save(record("a", 1_000))
        dao.save(record("b", 3_000))
        dao.save(record("c", 2_000))
        assertEquals(listOf("b", "c", "a"), dao.observeAll().first().map { it.id })
        // The same check sent again after consent (or with a second opinion) updates its row.
        dao.save(record("a", 1_000).copy(source = "cloud", stage = 2, opinionTitle = "Fake prize"))
        val all = dao.all()
        assertEquals(3, all.size)
        assertEquals("cloud", all.first { it.id == "a" }.source)
        assertEquals(2, all.first { it.id == "a" }.stage)
    }

    @Test fun keepsOnlyTheNewest200() = runBlocking {
        for (i in 1..205) dao.save(record("r$i", i * 1_000L))
        assertEquals(HISTORY_LIMIT, dao.count())
        val ids = dao.all().map { it.id }.toSet()
        for (i in 1..5) assertTrue("the oldest (r$i) is gone", "r$i" !in ids)
        assertTrue("r6" in ids && "r205" in ids)
        assertEquals("r205", dao.all().first().id)
    }

    @Test fun deleteOneAndDeleteAll() = runBlocking {
        for (i in 1..3) dao.save(record("r$i", i * 1_000L))
        dao.delete("r2")
        assertNull(dao.get("r2"))
        assertEquals(listOf("r3", "r1"), dao.all().map { it.id })
        dao.deleteAll()
        assertEquals(0, dao.count())
        assertEquals(emptyList<CheckRecord>(), dao.observeAll().first())
    }

    /** QA7-P2-03: "Delete this check", then Undo puts the very same masked row back (same id and time). */
    @Test fun deleteOneThenUndoRestoresTheSameRow() = runBlocking {
        val repo = HistoryRepository(dao, this)
        val rows = listOf(record("a", 1_000), record("b", 2_000))
        for (r in rows) dao.save(r)
        val undo = DeleteWithUndo(delete = repo::delete, restore = repo::save)
        undo.delete(rows[1])
        waitFor { dao.get("b") == null }
        undo.undo()
        waitFor { dao.get("b") != null }
        assertEquals(rows[1], dao.get("b"))
        assertEquals(listOf("b", "a"), dao.all().map { it.id })
        // Dismissed: nothing to undo any more.
        undo.delete(rows[0]); waitFor { dao.get("a") == null }
        undo.dismiss()
        assertEquals(false, undo.undo())
        assertNull(dao.get("a"))
    }

    @Test fun repositoryWritesAndDeletes() = runBlocking {
        val repo = HistoryRepository(dao, this)
        repo.save(record("x", 5_000))
        repo.save(record("y", 6_000))
        kotlinx.coroutines.yield()
        waitFor { dao.count() == 2 }
        repo.delete("x")
        waitFor { dao.count() == 1 }
        repo.deleteAll()
        waitFor { dao.count() == 0 }
    }

    /** Every fixture's quick-check row, written to SQLite and read back column by column: no fixture PII on disk. */
    @Test fun noFixturePiiReachesTheDatabase() = runBlocking {
        for ((i, f) in com.scamshield.app.check.FIXTURES.withIndex()) {
            val h = com.scamshield.core.analyzeHeuristics(f.text)
            val result = com.scamshield.core.rulesOnlyVerdict(h, 2)
            val names = com.scamshield.core.detectNames(f.text)
            dao.save(
                buildRecord(
                    HistoryInput(
                        "f$i", i.toLong(), CheckOrigin.SMS, f.text, result, names, emptyList(), null, emptyList(), null,
                        com.scamshield.app.check.NanoStatus.UNAVAILABLE, "gemini-3.5-flash-lite", "v7",
                    ),
                ),
                keep = 1000,
            )
        }
        val c = db.openHelper.readableDatabase.query("SELECT * FROM checks")
        var n = 0
        c.use {
            while (it.moveToNext()) {
                val id = it.getString(it.getColumnIndexOrThrow("id"))
                val f = com.scamshield.app.check.FIXTURES[id.removePrefix("f").toInt()]
                val row = (0 until it.columnCount).filter { col -> it.getColumnName(col) != "id" && it.getType(col) == android.database.Cursor.FIELD_TYPE_STRING }
                    .joinToString("\n") { col -> it.getString(col) }
                for (p in f.pii) assertTrue("${f.id}: '$p' is in the database", !com.scamshield.app.check.leaks(row, p))
                assertTrue("${f.id}: long digits in the database", !com.scamshield.app.check.LONG_DIGITS.containsMatchIn(row.replace(Regex("[\\s-]"), "")))
                n++
            }
        }
        assertEquals(com.scamshield.app.check.FIXTURES.size, n)
    }

    private suspend fun waitFor(cond: suspend () -> Boolean) {
        repeat(200) { if (cond()) return; kotlinx.coroutines.delay(10) }
        assertTrue("condition not met", cond())
    }

    companion object {
        fun record(id: String, at: Long) = CheckRecord(
            id = id, createdAt = at, origin = "typed", verdict = "scam", confidence = 0.9, category = "fake_prize", source = "rules",
            latencyMs = 3, stage = 0, maskedText = "Congratulations [PERSON_1]", snippet = "Congratulations [PERSON_1]", flagsJson = "[]",
            advice = "Don't reply.", signals = "prize", quickReason = null, callsJson = "[]", bytesSent = 0, sentPayload = null,
            opinionTitle = null, opinionPayload = null, nanoStatus = "UNAVAILABLE", cloudModel = "gemini-3.5-flash-lite", promptVersion = "v7",
            stampSmall = null,
        )
    }
}
