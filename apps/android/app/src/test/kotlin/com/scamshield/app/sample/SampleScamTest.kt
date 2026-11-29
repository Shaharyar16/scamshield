package com.scamshield.app.sample

import android.Manifest
import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import android.content.Intent
import android.provider.Telephony
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.scamshield.app.check.CheckController
import com.scamshield.app.check.FakeEnv
import com.scamshield.app.check.MemSettings
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.check.Phase
import com.scamshield.app.check.SpyAdapters
import com.scamshield.app.check.fx
import com.scamshield.app.check.leaks
import com.scamshield.app.community.FakeWriter
import com.scamshield.app.community.MemHashes
import com.scamshield.app.community.ReportFlow
import com.scamshield.app.community.ReportSource
import com.scamshield.app.community.ReportStage
import com.scamshield.app.family.AlertOutcome
import com.scamshield.app.family.FamilyAlertSender
import com.scamshield.app.family.FamilyBackend
import com.scamshield.app.family.FamilyError
import com.scamshield.app.family.FamilyState
import com.scamshield.app.family.FamilyStore
import com.scamshield.app.family.AlertLogEntry
import com.scamshield.app.family.LookupResult
import com.scamshield.app.family.ScamCaught
import com.scamshield.app.family.alertSiteFor
import com.scamshield.app.history.CheckOrigin
import com.scamshield.app.history.backgroundRecord
import com.scamshield.app.history.originValue
import com.scamshield.app.notif.RecentMessages
import com.scamshield.app.sms.PendingSmsStore
import com.scamshield.app.sms.SMS_PUBLIC_TITLE
import com.scamshield.app.sms.SmsProtection
import com.scamshield.app.sms.SmsReceiver
import com.scamshield.app.sms.SmsSettings
import com.scamshield.app.sms.triageSms
import com.scamshield.core.FamilyAlertFields
import com.scamshield.core.Language
import com.scamshield.core.ScamCategory
import com.scamshield.core.Source
import com.scamshield.core.Verdict
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

private class MemIndex(var i: Int = 0) : SampleIndexStore {
    override fun get() = i
    override fun set(value: Int) { i = value }
}

private class LinkedStore : FamilyStore {
    var s: FamilyState? = FamilyState("fam-1", "Khan family", "Ammi’s phone", 0, alertsEnabled = true)
    var l: List<AlertLogEntry> = emptyList()
    override fun state() = s
    override fun setState(s: FamilyState?) { this.s = s }
    override fun log() = l
    override fun setLog(log: List<AlertLogEntry>) { l = log }
}

private class CountingBackend : FamilyBackend {
    val sent = mutableListOf<FamilyAlertFields>()
    override suspend fun lookup(code: String) = LookupResult.Failed(FamilyError.ERROR)
    override suspend fun join(familyId: String, code: String, deviceLabel: String): FamilyError? = null
    override suspend fun leave(familyId: String): FamilyError? = null
    override suspend fun send(familyId: String, alert: FamilyAlertFields, caughtAt: Long): FamilyError? { sent += alert; return null }
}

/**
 * "Try it with a sample scam" (7g2): rotation, the same SMS pipeline (triage -> the real warning notification ->
 * pending store -> tap intent), the "Sample message" labels in both notification versions, no family alert or
 * community report for samples, and the permission-denied fallback.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(AndroidJUnit4::class)
@Config(sdk = [36], application = Application::class)
class SampleScamTest {
    private val app: Application = ApplicationProvider.getApplicationContext()
    private val nm: NotificationManager get() = app.getSystemService(NotificationManager::class.java)
    private fun posted(): List<Notification> = shadowOf(nm).allNotifications

    @Before fun setUp() {
        RecentMessages.clear()
        PendingSmsStore.get(app).clear()
        nm.cancelAll()
        shadowOf(nm).setNotificationsEnabled(true)
    }

    @Test fun rotationIsPrizeThenAccountBlockedThenFamilyEmergencyAndWraps() {
        assertEquals(listOf("s01", "s03", "s04"), SAMPLE_SCAMS.map { it.fixtureId })
        // The copies in the APK are exactly the repo fixtures (the APK must not depend on the repo at run time).
        for (s in SAMPLE_SCAMS) assertEquals(s.fixtureId, fx(s.fixtureId).text, s.text)
        val cats = SAMPLE_SCAMS.map { triageSms(it.text)!!.category }
        assertEquals(listOf(ScamCategory.FAKE_PRIZE, ScamCategory.ACCOUNT_BLOCKED, ScamCategory.FAMILY_EMERGENCY), cats)

        val store = MemIndex()
        val r = SampleRotation(store)
        assertEquals(listOf("s01", "s03", "s04", "s01", "s03"), List(5) { r.next().fixtureId })
        // The position survives a restart (a new rotation on the same store), and a bad stored value is safe.
        assertEquals("s04", SampleRotation(store).next().fixtureId)
        assertEquals("a negative stored index is wrapped, not a crash", "s04", SampleRotation(MemIndex(-7)).next().fixtureId)
        // The Android store persists too.
        val prefs = PrefsSampleIndexStore(app)
        prefs.set(2)
        assertEquals(2, PrefsSampleIndexStore(app).get())
    }

    @Test fun aSampleGoesThroughTheSmsPipelineEvenWithTheSmsSwitchOffAndNoReceiveSms() {
        // Only POST_NOTIFICATIONS: no RECEIVE_SMS, "Check incoming text messages" off.
        shadowOf(app).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
        shadowOf(app).denyPermissions(Manifest.permission.RECEIVE_SMS)
        SmsSettings.setEnabled(app, false)
        val countsBefore = SmsSettings.stats(app)
        for (s in SAMPLE_SCAMS) {
            nm.cancelAll()
            PendingSmsStore.get(app).clear()
            val triage = triageSms(s.text)!!
            assertEquals(Verdict.SCAM, triage.verdict)
            assertEquals(SampleResult.POSTED, SmsProtection.sendSample(app, s.text))
            val w = posted().single()
            assertEquals(SmsProtection.CHANNEL_ID, w.channelId)
            // The same warning words as a real text, plus the sample label.
            assertEquals(SampleCopy.TITLE_PREFIX + triage.title, w.extras.getCharSequence(Notification.EXTRA_TITLE).toString())
            assertEquals(triage.text, w.extras.getCharSequence(Notification.EXTRA_TEXT).toString())
            assertEquals(SampleCopy.LABEL, w.extras.getCharSequence(Notification.EXTRA_SUB_TEXT).toString())
            // The lock-screen version is labelled too, and shows nothing of the message.
            val pub = w.publicVersion
            assertNotNull(pub)
            assertEquals(SampleCopy.TITLE_PREFIX + SMS_PUBLIC_TITLE, pub.extras.getCharSequence(Notification.EXTRA_TITLE).toString())
            assertEquals(SampleCopy.LABEL, pub.extras.getCharSequence(Notification.EXTRA_SUB_TEXT).toString())
            assertNull(pub.extras.getCharSequence(Notification.EXTRA_TEXT))
            val shown = listOf(Notification.EXTRA_TITLE, Notification.EXTRA_TEXT, Notification.EXTRA_SUB_TEXT, Notification.EXTRA_BIG_TEXT)
                .joinToString(" ") { w.extras.getCharSequence(it)?.toString().orEmpty() }
            for (p in fx(s.fixtureId).pii) assertFalse("'$p' in the notification", leaks(shown, p))
            // Tap: the same intent as a real warning, with origin "sample"; the text waits in the same pending store.
            val i = shadowOf(w.contentIntent).savedIntent
            assertEquals(SmsProtection.ACTION_CHECK_SMS, i.action)
            assertEquals(setOf(SmsProtection.EXTRA_SMS_ID, SmsProtection.EXTRA_ORIGIN), i.extras!!.keySet())
            assertEquals(SmsProtection.ORIGIN_SAMPLE, i.getStringExtra(SmsProtection.EXTRA_ORIGIN))
            assertEquals(s.text, PendingSmsStore.get(app).take(i.getStringExtra(SmsProtection.EXTRA_SMS_ID)))
        }
        assertEquals("a sample is not counted as a text message", countsBefore, SmsSettings.stats(app))
    }

    @Test fun theSampleWarningMatchesWhatARealTextGets() {
        shadowOf(app).grantPermissions(Manifest.permission.RECEIVE_SMS, Manifest.permission.POST_NOTIFICATIONS)
        SmsSettings.setEnabled(app, true)
        for (s in SAMPLE_SCAMS) {
            nm.cancelAll(); RecentMessages.clear()
            val pdu = com.scamshield.app.sms.Pdu.multipart("+923110000482", s.text, (s.text.length + 66) / 67).toTypedArray<Any>()
            SmsReceiver().onReceive(app, Intent(Telephony.Sms.Intents.SMS_RECEIVED_ACTION).putExtra("pdus", pdu).putExtra("format", "3gpp"))
            val real = posted().single()
            nm.cancelAll()
            SmsProtection.sendSample(app, s.text)
            val sample = posted().single()
            assertEquals(
                SampleCopy.TITLE_PREFIX + real.extras.getCharSequence(Notification.EXTRA_TITLE),
                sample.extras.getCharSequence(Notification.EXTRA_TITLE).toString(),
            )
            assertEquals(real.extras.getCharSequence(Notification.EXTRA_TEXT).toString(), sample.extras.getCharSequence(Notification.EXTRA_TEXT).toString())
            assertEquals(real.color, sample.color)
            assertEquals(real.visibility, sample.visibility)
        }
        SmsSettings.setEnabled(app, false)
    }

    @Test fun samplesNeverSendAFamilyAlertOrACommunityReport() = runTest {
        val dispatcherScope = CoroutineScope(StandardTestDispatcher(testScheduler) + SupervisorJob())
        val text = SAMPLE_SCAMS[0].text
        val w = triageSms(text)!!
        // Background path: a real SMS scam goes to the family hook; a sample does not.
        assertNotNull(SmsProtection.backgroundScamCaught(text, w, null, SmsProtection.ORIGIN_SMS))
        assertNull(SmsProtection.backgroundScamCaught(text, w, SampleCopy.LABEL, SmsProtection.ORIGIN_SAMPLE))

        // The sender itself refuses a sample (defence in depth).
        val backend = CountingBackend()
        val sender = FamilyAlertSender(LinkedStore(), backend, dispatcherScope)
        assertEquals(
            AlertOutcome.SAMPLE,
            sender.onScam(ScamCaught(text, Verdict.SCAM, w.category, Source.RULES, emptyList(), alertSiteFor(CheckOrigin.SAMPLE), CheckOrigin.SAMPLE)),
        )
        advanceUntilIdle()
        assertTrue(backend.sent.isEmpty())

        // The opened check (the full foreground pipeline): no hook call for a sample, one for the same text as an SMS.
        val hooked = mutableListOf<ScamCaught>()
        val c = CheckController(SpyAdapters(), FakeEnv(NanoStatus.UNAVAILABLE), MemSettings(false), dispatcherScope, onScamCaught = { hooked += it })
        runCurrent()
        c.checkShared(text, CheckOrigin.SAMPLE); advanceUntilIdle()
        assertEquals(Phase.RESULT, c.state.value.phase)
        assertEquals(Verdict.SCAM, c.state.value.result!!.verdict)
        assertEquals(CheckOrigin.SAMPLE, c.state.value.origin)
        c.explain(); advanceUntilIdle()
        assertTrue("no family alert for a sample", hooked.isEmpty())
        c.checkShared(text, CheckOrigin.SMS); advanceUntilIdle()
        assertEquals(1, hooked.size)

        // Report flow: a sample never opens the preview and never writes.
        val writer = FakeWriter()
        val flow = ReportFlow(writer, MemHashes(), dispatcherScope, { true }, { true }, { true })
        flow.open(ReportSource.Live(text, emptyList(), emptyList(), w.category, Language.EN, CheckOrigin.SAMPLE))
        assertEquals(ReportStage.CLOSED, flow.ui.value.stage)
        flow.confirm(); advanceUntilIdle()
        flow.open(ReportSource.Past("row-1", "Congratulations! Your number has won Rs 50,000.", w.category, CheckOrigin.SAMPLE))
        assertEquals(ReportStage.CLOSED, flow.ui.value.stage)
        flow.confirm(); advanceUntilIdle()
        assertTrue(writer.written.isEmpty())
    }

    @Test fun historyShowsTheOriginAsSample() = runTest {
        val id = "11111111-2222-3333-4444-555555555555"
        val rec = backgroundRecord(id, SAMPLE_SCAMS[2].text, SmsProtection.ORIGIN_SAMPLE, 1_000L)
        assertEquals(CheckOrigin.SAMPLE, rec.originValue)
        assertEquals("Sample", rec.originValue.label)
        for (p in fx("s04").pii) assertFalse("'$p' kept in History", leaks(rec.maskedText, p))
        // Opening the warning updates the same row, keeps the origin, and gives it a real time (regression: it was 0).
        val rows = mutableListOf<com.scamshield.app.history.CheckRecord>()
        val scope = CoroutineScope(StandardTestDispatcher(testScheduler) + SupervisorJob())
        val c = CheckController(SpyAdapters(), FakeEnv(NanoStatus.UNAVAILABLE), MemSettings(false), scope, clock = { 5_000L }, history = { rows += it })
        runCurrent()
        c.checkShared(SAMPLE_SCAMS[2].text, CheckOrigin.SAMPLE, recordId = id); advanceUntilIdle()
        assertTrue(rows.isNotEmpty())
        assertTrue(rows.all { it.id == id && it.originValue == CheckOrigin.SAMPLE && it.createdAt == 5_000L })
    }

    @Test fun permissionDeniedOrBlockedOpensTheCheckDirectly() {
        val log = mutableListOf<String>()
        var needs = true
        var canNotify = true
        val sender = SampleSender(
            rotation = SampleRotation(MemIndex()),
            needsPermission = { needs },
            canNotify = { canNotify },
            askPermission = { log += "ask" },
            post = { log += "post:${it.take(8)}"; SampleResult.POSTED },
            openDirectly = { log += "open:${it.take(8)}" },
            onPosted = { log += "posted" },
            onAsking = { log += "reason" },
        )
        // Android 13+ without the permission: the one-line reason, then the system dialog; nothing sent yet.
        sender.tap()
        assertEquals(listOf("reason", "ask"), log)
        // Refused: the check opens directly with the first sample.
        sender.permissionResult(false)
        assertEquals(listOf("reason", "ask", "open:Congratu"), log)
        // Granted next time: the warning is posted (second sample in the rotation).
        log.clear(); sender.tap(); sender.permissionResult(true)
        assertEquals(listOf("reason", "ask", "post:Dear cus", "posted"), log)
        // Permission there but notifications blocked for the app / channel: straight to the check.
        log.clear(); needs = false; canNotify = false
        sender.tap()
        assertEquals(listOf("open:Ammi, it"), log)
        // Normal case.
        log.clear(); canNotify = true
        sender.tap()
        assertEquals(listOf("post:Congratu", "posted"), log)

        // A post that cannot be shown falls back too.
        val opened = mutableListOf<String>()
        SampleSender(SampleRotation(MemIndex()), { false }, { true }, {}, { SampleResult.BLOCKED }, { opened += it }, {}).tap()
        assertEquals(listOf(SAMPLE_SCAMS[0].text), opened)

        // The real pipeline with notifications switched off: BLOCKED, and nothing is kept in the store.
        shadowOf(app).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
        shadowOf(nm).setNotificationsEnabled(false)
        assertFalse(SmsProtection.canShowWarnings(app))
        assertEquals(SampleResult.BLOCKED, SmsProtection.sendSample(app, SAMPLE_SCAMS[0].text))
        assertTrue(posted().isEmpty())
        assertEquals(0, PendingSmsStore.get(app).size())
        assertEquals(SampleRoute.OPEN_DIRECTLY, sampleRoute(needsPermission = false, canNotify = false))
        assertEquals(SampleRoute.ASK_PERMISSION, sampleRoute(needsPermission = true, canNotify = false))
    }
}
