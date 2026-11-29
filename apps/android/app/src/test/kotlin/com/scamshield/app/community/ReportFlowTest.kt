package com.scamshield.app.community

import com.scamshield.app.check.FIXTURES
import com.scamshield.app.check.LONG_DIGITS
import com.scamshield.app.check.fx
import com.scamshield.app.check.leaks
import com.scamshield.app.history.CheckOrigin
import com.scamshield.core.Language
import com.scamshield.core.ReportFields
import com.scamshield.core.ReportSite
import com.scamshield.core.ScamCategory
import com.scamshield.core.reportDoc
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

internal class FakeWriter(var result: ReportWriteResult = ReportWriteResult.Ok("doc-1")) : ReportWriter {
    val written = mutableListOf<ReportFields>()
    override suspend fun write(fields: ReportFields): ReportWriteResult { written += fields; return result }
}

internal class MemHashes : ReportedHashes {
    val set = linkedSetOf<String>()
    override fun contains(hash: String) = hash in set
    override fun add(hash: String) { set += hash }
}

/** category / lang per fixture id (the shared TestFakes Fx has neither). */
internal val FIXTURE_META: Map<String, Pair<ScamCategory, Language>> by lazy {
    val path = System.getProperty("scamshield.fixtures") ?: "../../../packages/core/test/fixtures/messages.json"
    Json.parseToJsonElement(File(path).readText(Charsets.UTF_8)).jsonArray.associate { e ->
        val o = e.jsonObject
        o.getValue("id").jsonPrimitive.content to (
            (ScamCategory.of(o["category"]?.jsonPrimitive?.content) ?: ScamCategory.OTHER) to (Language.of(o["lang"]?.jsonPrimitive?.content) ?: Language.EN)
        )
    }
}

private val NUMBERISH = Regex("[0-9۰-۹@]")

@OptIn(ExperimentalCoroutinesApi::class)
class ReportFlowTest {
    private class Rig(scope: CoroutineScope, val writer: FakeWriter) {
        var online = true
        var share = true
        var community = true
        val hashes = MemHashes()
        val flow = ReportFlow(writer, hashes, scope, { online }, { share }, { community })
    }

    private fun TestScope.rig(writer: FakeWriter = FakeWriter()): Rig = Rig(CoroutineScope(StandardTestDispatcher(testScheduler) + SupervisorJob()), writer)

    private fun live(id: String, origin: CheckOrigin = CheckOrigin.TYPED, hidden: List<String> = emptyList()): ReportSource.Live {
        val f = fx(id)
        val (cat, lang) = FIXTURE_META.getValue(id)
        return ReportSource.Live(f.text, f.pii.filter { !NUMBERISH.containsMatchIn(it) }, hidden, cat, lang, origin)
    }

    @Test fun previewIsExactlyWhatIsWrittenAndHasNoPii() = runTest {
        val r = rig()
        r.flow.open(live("s04", CheckOrigin.SMS))
        val ui = r.flow.ui.value
        assertEquals(ReportStage.PREVIEW, ui.stage)
        assertEquals(ReportSite.SMS, ui.site)
        assertTrue("SMS is set automatically", ui.siteFixed)
        for (p in fx("s04").pii) assertFalse("'$p' in the preview", leaks(ui.masked, p))
        assertTrue(ui.canShare)
        r.flow.confirm()
        advanceUntilIdle()
        assertEquals(ReportStage.SUCCESS, r.flow.ui.value.stage)
        assertEquals(1, r.writer.written.size)
        val w = r.writer.written.single()
        assertEquals(ui.masked, w.maskedText)
        assertEquals(ScamCategory.FAMILY_EMERGENCY, w.category)
        assertEquals(ReportSite.SMS, w.site)
        // The document the app writes: exactly the six rule keys.
        assertEquals(listOf("category", "maskedText", "site", "language", "uid", "createdAt"), reportDoc(w, "u", "ts").keys.toList())
    }

    @Test fun typedMessagesNeedAChoiceOfWhereTheyArrived() = runTest {
        val r = rig()
        r.flow.open(live("s01", CheckOrigin.TYPED))
        assertNull(r.flow.ui.value.site)
        assertFalse(r.flow.ui.value.canShare)
        r.flow.confirm(); advanceUntilIdle()
        assertTrue("no choice, no write", r.writer.written.isEmpty())
        r.flow.setSite(ReportSite.WHATSAPP)
        r.flow.confirm(); advanceUntilIdle()
        assertEquals(ReportSite.WHATSAPP, r.writer.written.single().site)
        // SMS can't be changed by the chips.
        val r2 = rig()
        r2.flow.open(live("s01", CheckOrigin.SMS))
        r2.flow.setSite(ReportSite.WEB)
        assertEquals(ReportSite.SMS, r2.flow.ui.value.site)
        assertEquals(null, reportSiteFor(CheckOrigin.NOTIFICATION))
        assertEquals(null, reportSiteFor(CheckOrigin.SHARED))
        assertEquals(null, reportSiteFor(CheckOrigin.SCREENSHOT))
    }

    @Test fun everyFixtureReportIsMaskedAndPassesTheRulesChecks() = runTest {
        var shared = 0
        for (f in FIXTURES) {
            val r = rig()
            r.flow.open(live(f.id, CheckOrigin.SMS))
            val ui = r.flow.ui.value
            if (ui.stage != ReportStage.PREVIEW) { assertEquals(f.id, ReportStage.REFUSED, ui.stage); continue }
            for (p in f.pii) assertFalse("${f.id}: '$p' in the preview", leaks(ui.masked, p))
            assertFalse("${f.id}: 7+ digits", LONG_DIGITS.containsMatchIn(ui.masked.replace(Regex("[\\s.-]"), "")))
            r.flow.confirm(); advanceUntilIdle()
            if (ui.hasLongNumber) { assertTrue(f.id, r.writer.written.isEmpty()); continue }
            val w = r.writer.written.single()
            val doc = reportDoc(w, "u", "ts").values.joinToString("\n")
            for (p in f.pii) assertFalse("${f.id}: '$p' in the Firestore payload", leaks(doc, p))
            shared++
        }
        assertTrue("almost every fixture can be shared ($shared)", shared >= 110)
    }

    @Test fun refusedWhenNotMasked() = runTest {
        // A past row that still has a long number (or an email) can't be shared: the rules' own test, before any write.
        for (bad in listOf("Send Rs 500 to 0321 000-0917 now", "Mail me at someone@example.com", "Account 0110.0000.4455 blocked")) {
            val r = rig()
            r.flow.open(ReportSource.Past("id", bad, ScamCategory.FAKE_PRIZE, CheckOrigin.SMS))
            assertTrue(bad, r.flow.ui.value.hasLongNumber)
            assertFalse(bad, r.flow.ui.value.canShare)
            r.flow.confirm(); advanceUntilIdle()
            assertTrue(bad, r.writer.written.isEmpty())
        }
        // The redactor still finds a CNIC-shaped number in "masked" text: refused even though it has no 7-digit run.
        assertFalse(safeToUpload("CNIC 35202-000000-1 please", emptyMap()))
        // A known value from the map is still there: refused.
        assertFalse(safeToUpload("it's me Bilal", mapOf("[PERSON_1]" to "Bilal")))
        assertTrue(safeToUpload("it's me [PERSON_1], send Rs 35,000 to [ACCOUNT_1] [link: x-pk.top/…]", mapOf("[PERSON_1]" to "Bilal")))
    }

    @Test fun sharingOffMeansNoWrite() = runTest {
        val r = rig()
        r.share = false
        r.flow.open(live("s04", CheckOrigin.SMS))
        assertEquals(ReportStage.SHARING_OFF, r.flow.ui.value.stage)
        r.flow.confirm(); advanceUntilIdle()
        assertTrue(r.writer.written.isEmpty())
        // Turned off while the preview is open: still no write.
        val r2 = rig()
        r2.flow.open(live("s04", CheckOrigin.SMS))
        r2.share = false
        r2.flow.confirm(); advanceUntilIdle()
        assertTrue(r2.writer.written.isEmpty())
        assertEquals(ReportStage.SHARING_OFF, r2.flow.ui.value.stage)
        // Remote Config community_enabled = false: nothing opens, nothing is written.
        val r3 = rig()
        r3.community = false
        r3.flow.open(live("s04", CheckOrigin.SMS))
        assertEquals(ReportStage.CLOSED, r3.flow.ui.value.stage)
    }

    @Test fun duplicateOfflineDeniedAndHide() = runTest {
        val r = rig()
        r.flow.open(live("s06", CheckOrigin.SMS)); r.flow.confirm(); advanceUntilIdle()
        r.flow.close()
        r.flow.open(live("s06", CheckOrigin.SMS)); r.flow.confirm(); advanceUntilIdle()
        assertEquals(ReportStage.ALREADY, r.flow.ui.value.stage)
        assertEquals("same message twice = one write", 1, r.writer.written.size)

        val off = rig()
        off.online = false
        off.flow.open(live("s04", CheckOrigin.SMS)); off.flow.confirm(); advanceUntilIdle()
        assertEquals(ReportWriteError.OFFLINE, off.flow.ui.value.error)
        assertTrue(off.writer.written.isEmpty())

        val denied = rig(FakeWriter(ReportWriteResult.Failed(ReportWriteError.DENIED)))
        denied.flow.open(live("s04", CheckOrigin.SMS)); denied.flow.confirm(); advanceUntilIdle()
        assertEquals(ReportWriteError.DENIED, denied.flow.ui.value.error)
        assertTrue("permission-denied is not remembered", denied.hashes.set.isEmpty())

        // "Anything else to hide?": the typed word becomes a box at once (live text and a past masked row).
        val h = rig()
        h.flow.open(live("s04", CheckOrigin.SMS))
        assertTrue(h.flow.ui.value.masked.contains("Ammi"))
        h.flow.setHideField("Ammi"); h.flow.hide()
        assertFalse(h.flow.ui.value.masked.contains("Ammi"))
        assertEquals("it's me [PERSON_1], [PERSON_2] here", hideInMasked("it's me [PERSON_1], Ammi here", "ammi"))
        assertEquals("no match, unchanged", "hello", hideInMasked("hello", "Ammi"))
    }
}
