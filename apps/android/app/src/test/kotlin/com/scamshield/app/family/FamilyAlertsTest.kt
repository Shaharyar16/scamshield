package com.scamshield.app.family

import com.scamshield.app.check.CheckController
import com.scamshield.app.check.FIXTURES
import com.scamshield.app.check.FakeEnv
import com.scamshield.app.check.LONG_DIGITS
import com.scamshield.app.check.MemSettings
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.check.Phase
import com.scamshield.app.check.SpyAdapters
import com.scamshield.app.check.fx
import com.scamshield.app.check.leaks
import com.scamshield.app.community.FIXTURE_META
import com.scamshield.app.history.CheckOrigin
import com.scamshield.core.ALERT_DOC_KEYS
import com.scamshield.core.AlertAction
import com.scamshield.core.AlertSite
import com.scamshield.core.FamilyAlertFields
import com.scamshield.core.ScamCategory
import com.scamshield.core.Source
import com.scamshield.core.Verdict
import com.scamshield.core.alertDoc
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

internal class MemFamilyStore(var s: FamilyState? = null) : FamilyStore {
    var l: List<AlertLogEntry> = emptyList()
    override fun state() = s
    override fun setState(s: FamilyState?) { this.s = s }
    override fun log() = l
    override fun setLog(log: List<AlertLogEntry>) { l = log }
}

internal class FakeBackend : FamilyBackend {
    val sent = mutableListOf<Triple<String, FamilyAlertFields, Long>>()
    var lookupResult: LookupResult = LookupResult.Found("fam-1", "Khan family", "K7Q4MP")
    var joinError: FamilyError? = null
    val joins = mutableListOf<Triple<String, String, String>>()
    val leaves = mutableListOf<String>()
    override suspend fun lookup(code: String) = lookupResult
    override suspend fun join(familyId: String, code: String, deviceLabel: String): FamilyError? { joins += Triple(familyId, code, deviceLabel); return joinError }
    override suspend fun leave(familyId: String): FamilyError? { leaves += familyId; return null }
    override suspend fun send(familyId: String, alert: FamilyAlertFields, caughtAt: Long): FamilyError? { sent += Triple(familyId, alert, caughtAt); return null }
}

private val LINKED = FamilyState("fam-1", "Khan family", "Ammi’s phone", 0, alertsEnabled = true)
private val NUMBERISH = Regex("[0-9۰-۹@]")

@OptIn(ExperimentalCoroutinesApi::class)
class FamilyAlertsTest {
    private fun TestScope.scope() = CoroutineScope(StandardTestDispatcher(testScheduler) + SupervisorJob())

    private fun caught(id: String, verdict: Verdict = Verdict.SCAM, site: AlertSite = AlertSite.WEB): ScamCaught {
        val f = fx(id)
        return ScamCaught(f.text, verdict, FIXTURE_META.getValue(id).first, Source.RULES, emptyList(), site)
    }

    @Test fun everyScamFixtureGivesAMaskedAlertWithExactlyTheRuleKeys() = runTest {
        var sent = 0
        for (f in FIXTURES) {
            val store = MemFamilyStore(LINKED)
            val backend = FakeBackend()
            val sender = FamilyAlertSender(store, backend, scope(), clock = { 1_000_000L })
            val verdict = Verdict.of(f.label)!!
            // Names unknown (a background SMS check has no model names): numbers, accounts and emails must still be masked.
            val out = sender.onScam(ScamCaught(f.text, verdict, FIXTURE_META.getValue(f.id).first, Source.RULES, emptyList(), AlertSite.WEB))
            advanceUntilIdle()
            if (verdict != Verdict.SCAM) { assertEquals(f.id, AlertOutcome.NOT_SCAM, out); assertTrue(backend.sent.isEmpty()); continue }
            assertEquals(f.id, AlertOutcome.SENT, out)
            val (_, alert, caughtAt) = backend.sent.single()
            val doc = alertDoc(alert, "uid-1", caughtAt, "server")
            assertEquals(ALERT_DOC_KEYS, doc.keys.toList())
            val payload = doc.values.joinToString("\n")
            for (p in f.pii.filter { NUMBERISH.containsMatchIn(it) }) assertFalse("${f.id}: '$p' in the alert", leaks(payload, p))
            assertFalse("${f.id}: 7+ digits", LONG_DIGITS.containsMatchIn(alert.maskedSnippet.replace(Regex("[\\s.-]"), "")))
            assertTrue(alert.maskedSnippet.length <= 120)
            assertEquals(AlertAction.FLAGGED, alert.action)
            assertEquals("Ammi’s phone", alert.deviceLabel)
            assertEquals("caughtAt is a little before now (clock skew)", 998_000L, caughtAt)
            sent++
        }
        assertEquals(54, sent)
        // With the model's names, names are masked too (s04: Bilal).
        val backend = FakeBackend()
        FamilyAlertSender(MemFamilyStore(LINKED), backend, scope()).onScam(caught("s04").copy(names = listOf("Bilal")))
        advanceUntilIdle()
        assertFalse(backend.sent.single().second.maskedSnippet.contains("Bilal"))
    }

    @Test fun throttling() = runTest {
        var now = 0L
        val store = MemFamilyStore(LINKED)
        val backend = FakeBackend()
        val sender = FamilyAlertSender(store, backend, scope(), clock = { now })
        val prize = FIXTURES.filter { it.label == "scam" && FIXTURE_META.getValue(it.id).first == ScamCategory.FAKE_PRIZE }
        assertEquals(AlertOutcome.SENT, sender.onScam(caught(prize[0].id)))
        assertEquals("never twice for the same message", AlertOutcome.THROTTLED, sender.onScam(caught(prize[0].id)))
        now += 60_000
        assertEquals("one per category per 10 minutes", AlertOutcome.THROTTLED, sender.onScam(caught(prize[1].id)))
        val other = FIXTURES.first { it.label == "scam" && FIXTURE_META.getValue(it.id).first == ScamCategory.FAMILY_EMERGENCY }
        assertEquals("another category is fine", AlertOutcome.SENT, sender.onScam(caught(other.id)))
        now += TEN_MIN_MS
        assertEquals(AlertOutcome.SENT, sender.onScam(caught(prize[1].id)))
        now += DAY_MS
        assertEquals("the same message after a day", AlertOutcome.SENT, sender.onScam(caught(prize[0].id)))
        advanceUntilIdle()
        assertEquals(4, backend.sent.size)
        // 20 a day per device.
        val log = (0 until MAX_ALERTS_PER_DAY).map { AlertLogEntry("h$it", "cat$it", 5_000L) }
        assertFalse(mayAlert(log, "new", "other", 6_000L))
        assertTrue(mayAlert(log.drop(1), "new", "other", 6_000L))
        assertTrue("old entries drop out", mayAlert(log, "new", "other", 5_000L + DAY_MS))
        // The id is a hash of the text: whitespace changes don't make a new message, and no text is kept.
        assertEquals(messageHash("Win  Rs 50,000\nnow"), messageHash("Win Rs 50,000 now"))
        assertEquals(64, store.log().first().id.length)
    }

    @Test fun pausedNotLinkedAndNotScamSendNothing() = runTest {
        val backend = FakeBackend()
        assertEquals(AlertOutcome.NOT_LINKED, FamilyAlertSender(MemFamilyStore(null), backend, scope()).onScam(caught("s04")))
        assertEquals(AlertOutcome.PAUSED, FamilyAlertSender(MemFamilyStore(LINKED.copy(alertsEnabled = false)), backend, scope()).onScam(caught("s04")))
        assertEquals(AlertOutcome.NOT_SCAM, FamilyAlertSender(MemFamilyStore(LINKED), backend, scope()).onScam(caught("s04", Verdict.SUSPICIOUS)))
        advanceUntilIdle()
        assertTrue(backend.sent.isEmpty())
    }

    @Test fun siteMapping() {
        assertEquals(AlertSite.WHATSAPP, alertSiteFor(CheckOrigin.NOTIFICATION, "WhatsApp"))
        assertEquals(AlertSite.WHATSAPP, alertSiteFor(CheckOrigin.NOTIFICATION, "WhatsApp Business"))
        assertEquals(AlertSite.WEB, alertSiteFor(CheckOrigin.NOTIFICATION, "Telegram"))
        assertEquals(AlertSite.WEB, alertSiteFor(CheckOrigin.NOTIFICATION))
        for (o in listOf(CheckOrigin.SMS, CheckOrigin.TYPED, CheckOrigin.SHARED, CheckOrigin.SCREENSHOT)) assertEquals(AlertSite.WEB, alertSiteFor(o, "WhatsApp"))
    }

    @Test fun aScamCaughtByTheCheckScreenSendsOneMaskedAlert() = runTest {
        val s = scope()
        val store = MemFamilyStore(LINKED)
        val backend = FakeBackend()
        val sender = FamilyAlertSender(store, backend, s)
        val c = CheckController(SpyAdapters(), FakeEnv(NanoStatus.UNAVAILABLE), MemSettings(false), s, onScamCaught = { sender.onScam(it) })
        runCurrent()
        val f = fx("s04")
        c.setText(f.text); c.check(); advanceUntilIdle()
        assertEquals(Phase.RESULT, c.state.value.phase)
        assertEquals(Verdict.SCAM, c.state.value.result!!.verdict)
        c.explain(); advanceUntilIdle() // a second opinion is another finished answer: still one alert
        assertEquals(1, backend.sent.size)
        val snippet = backend.sent.single().second.maskedSnippet
        for (p in f.pii) assertFalse("'$p' in the alert", leaks(snippet, p))
    }

    @Test fun joinFlow() = runTest {
        val store = MemFamilyStore()
        val backend = FakeBackend()
        val c = FamilyController(store, backend, scope(), clock = { 42L })
        assertEquals(FamilyStage.CODE, c.ui.value.stage)
        c.setCode("K7Q-4M"); c.continueWithCode()
        assertEquals("not a code: no lookup", FamilyError.BAD_CODE, c.ui.value.error)
        backend.lookupResult = LookupResult.Failed(FamilyError.EXPIRED)
        c.setCode("k7q-4mp"); c.continueWithCode(); advanceUntilIdle()
        assertEquals(FamilyError.EXPIRED, c.ui.value.error)
        assertEquals(FamilyStage.CODE, c.ui.value.stage)
        backend.lookupResult = LookupResult.Found("fam-1", "Khan family", "K7Q4MP")
        c.continueWithCode(); advanceUntilIdle()
        assertEquals(FamilyStage.CONSENT, c.ui.value.stage)
        assertEquals("Khan family", c.ui.value.familyName)
        assertNull("nothing joined before consent", store.state())
        c.setLabel("Phone 03210000917"); c.join(); advanceUntilIdle()
        assertEquals(FamilyError.BAD_LABEL, c.ui.value.error)
        assertTrue(backend.joins.isEmpty())
        c.setLabel("Ammi’s phone"); c.join(); advanceUntilIdle()
        assertEquals(Triple("fam-1", "K7Q4MP", "Ammi’s phone"), backend.joins.single())
        assertEquals(FamilyStage.JOINED, c.ui.value.stage)
        assertEquals(FamilyState("fam-1", "Khan family", "Ammi’s phone", 42L, true), store.state())
        c.setAlerts(false)
        assertFalse(store.state()!!.alertsEnabled)
        c.askLeave(); assertTrue(c.ui.value.confirmLeave)
        c.leave(); advanceUntilIdle()
        assertEquals(listOf("fam-1"), backend.leaves)
        assertNull(store.state())
        assertEquals(FamilyStage.CODE, c.ui.value.stage)
    }
}
