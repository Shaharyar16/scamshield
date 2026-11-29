package com.scamshield.app.read

import com.scamshield.app.check.FIXTURES
import com.scamshield.app.check.leaks
import com.scamshield.core.CORE_STRINGS
import com.scamshield.core.ScamCategory
import com.scamshield.core.SpokenInput
import com.scamshield.core.UiLang
import com.scamshield.core.Verdict
import com.scamshield.core.spokenSummary
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Locale

/** A TextToSpeech stand-in: records what would be spoken, with which voice and rate. */
class FakeSpeech(
    var engine: Boolean = true,
    var startOk: Boolean = true,
    var voiceList: List<TtsVoice> = listOf(EN_LOCAL),
    /** Locale tag -> the voice setLanguage would give (the fallback path). */
    var locales: Map<String, TtsVoice> = emptyMap(),
    /** false = the engine answers onInit only when [finishStart] is called. */
    var instant: Boolean = true,
) : SpeechEngine {
    val spoken = mutableListOf<Pair<String, String>>()
    val texts get() = spoken.map { it.second }
    var used: TtsVoice? = null
    var rate: Float? = null
    var starts = 0
    var stops = 0
    var shutdowns = 0
    var refuse = false
    private var onReady: ((Boolean) -> Unit)? = null
    override var events: SpeechEvents? = null

    override fun hasEngine() = engine
    override fun start(onReady: (Boolean) -> Unit) {
        starts++
        if (instant) onReady(startOk) else this.onReady = onReady
    }
    fun finishStart() { onReady?.invoke(startOk); onReady = null }
    override fun voices() = voiceList
    override fun useVoice(voice: TtsVoice): Boolean { used = voice; return true }
    override fun useLocale(locales: List<Locale>): TtsVoice? =
        locales.firstNotNullOfOrNull { this.locales[it.toLanguageTag()] }?.also { used = it }
    override fun setRate(rate: Float) { this.rate = rate }
    override fun speak(text: String, utteranceId: String): Boolean { if (refuse) return false; spoken += utteranceId to text; return true }
    override fun stop() { stops++ }
    override fun shutdown() { shutdowns++ }
    /** The engine finished the last queued utterance. */
    fun finish() { events?.onDone(spoken.last().first) }

    companion object {
        val EN_LOCAL = TtsVoice("en-us-x-iol-local", "en-US", localService = true)
        val EN_NETWORK = TtsVoice("en-us-x-iol-network", "en-US", localService = false)
        val UR_LOCAL = TtsVoice("ur-pk-x-cfn-local", "ur-PK", localService = true)
        val UR_NETWORK = TtsVoice("ur-pk-x-cfn-network", "ur-PK", localService = false)
    }
}

class ReadAloudControllerTest {
    private val scam = SpokenInput(
        Verdict.SCAM, 0.92, ScamCategory.FAKE_PRIZE,
        reasons = listOf(CORE_STRINGS.getValue(UiLang.EN).getValue("SIGNAL_LABEL").getValue("credential_ask"), "Rushes you to act right now."),
    )
    private val build: (UiLang) -> SpokenInput = { scam }
    private val logs = mutableListOf<String>()
    private var settingsOpened = 0

    private fun reader(e: FakeSpeech) = ReadAloudController(e, log = { logs += it }, openSettings = { settingsOpened++ })

    @Test fun speaksCoreSentencesOneUtteranceEachWithTheOnDeviceVoiceAndSlowRate() {
        val e = FakeSpeech(voiceList = listOf(FakeSpeech.EN_NETWORK, FakeSpeech.EN_LOCAL))
        val r = reader(e)
        assertTrue(r.ui.supported)
        assertEquals("TextToSpeech binds only on the first tap", 0, e.starts)
        r.toggle("slip", UiLang.EN, emptyList(), build)
        assertEquals(1, e.starts)
        assertEquals(spokenSummary(scam, UiLang.EN).sentences, e.texts)
        assertEquals("This looks like a scam.", e.texts.first())
        assertEquals("an on-device voice beats the network one", FakeSpeech.EN_LOCAL, e.used)
        assertEquals(0.9f, e.rate)
        assertEquals("one id per sentence", e.spoken.size, e.spoken.map { it.first }.toSet().size)
        assertEquals("slip", r.ui.reading)
        assertNull("on-device voice: no online note", r.ui.onlineFor)
        // A debug line per utterance proves what was read.
        assertEquals(e.texts.size, logs.count { it.startsWith("say en ") })
        assertTrue(logs.any { it == "say en 1/${e.texts.size}: This looks like a scam." })
        e.finish()
        assertNull("ends by itself", r.ui.reading)
        r.toggle("slip", UiLang.EN, emptyList(), build)
        assertEquals("the engine is started once", 1, e.starts)
    }

    @Test fun stopReadingStopsTheEngineAndALateDoneIsIgnored() {
        val e = FakeSpeech()
        val r = reader(e)
        r.toggle("slip", UiLang.EN, emptyList(), build)
        val oldLast = e.spoken.last().first
        r.toggle("slip", UiLang.EN, emptyList(), build)
        assertNull(r.ui.reading)
        assertTrue(e.stops >= 1)
        r.toggle("slip", UiLang.EN, emptyList(), build)
        assertEquals("slip", r.ui.reading)
        e.events!!.onDone(oldLast)
        assertEquals("an old reading's end does not end the new one", "slip", r.ui.reading)
        r.stopFor("other")
        assertEquals("stopFor another owner does nothing", "slip", r.ui.reading)
        r.stopFor("slip")
        assertNull(r.ui.reading)
    }

    @Test fun oneReaderAtATime() {
        val e = FakeSpeech()
        val r = reader(e)
        r.toggle("check", UiLang.EN, emptyList(), build)
        val before = e.stops
        r.toggle("explain", UiLang.EN, emptyList(), build)
        assertEquals("explain", r.ui.reading)
        assertTrue("the old reading was stopped first", e.stops > before)
    }

    @Test fun noUrduVoiceShowsTheNoteAndReadsInEnglishInstead() {
        val e = FakeSpeech(voiceList = listOf(FakeSpeech.EN_LOCAL))
        val r = reader(e)
        r.toggle("slip", UiLang.UR, emptyList(), build)
        assertTrue("nothing spoken", e.spoken.isEmpty())
        assertNull(r.ui.reading)
        assertEquals(MissingVoice("slip", UiLang.UR, englishAvailable = true), r.ui.missing)
        r.openSpeechSettings()
        assertEquals(1, settingsOpened)
        r.start("slip", UiLang.EN, emptyList(), build)
        assertEquals(spokenSummary(scam, UiLang.EN).sentences, e.texts)
        assertNull("the note goes once English is reading", r.ui.missing)
        // A language switch clears the note and stops.
        r.toggle("slip", UiLang.UR, emptyList(), build)
        r.resetFor("slip")
        assertNull(r.ui.missing)
    }

    @Test fun noVoiceAtAllOffersNoEnglish() {
        val e = FakeSpeech(voiceList = emptyList())
        val r = reader(e)
        r.toggle("slip", UiLang.UR, emptyList(), build)
        assertEquals(MissingVoice("slip", UiLang.UR, englishAvailable = false), r.ui.missing)
        r.toggle("slip", UiLang.EN, emptyList(), build)
        assertEquals(MissingVoice("slip", UiLang.EN, englishAvailable = false), r.ui.missing)
    }

    @Test fun urduFallsBackToSetLanguageUrPkThenUr() {
        val e = FakeSpeech(voiceList = listOf(FakeSpeech.EN_LOCAL), locales = mapOf("ur-PK" to FakeSpeech.UR_LOCAL))
        val r = reader(e)
        val ur = SpokenInput(Verdict.SCAM, 0.7, ScamCategory.FAMILY_EMERGENCY)
        r.toggle("slip", UiLang.UR, emptyList()) { ur }
        assertEquals(spokenSummary(ur, UiLang.UR).sentences, e.texts)
        assertEquals("یہ فراڈ لگتا ہے۔", e.texts.first())
        assertEquals(FakeSpeech.UR_LOCAL, e.used)

        val e2 = FakeSpeech(voiceList = emptyList(), locales = mapOf("ur" to TtsVoice("ur", "ur", localService = true)))
        reader(e2).toggle("slip", UiLang.UR, emptyList()) { ur }
        assertEquals("plain ur after ur-PK", spokenSummary(ur, UiLang.UR).sentences, e2.texts)
        // setLanguage gave a voice in another language: not Urdu, so the note.
        val e3 = FakeSpeech(voiceList = emptyList(), locales = mapOf("ur-PK" to FakeSpeech.EN_LOCAL))
        val r3 = reader(e3)
        r3.toggle("slip", UiLang.UR, emptyList()) { ur }
        assertTrue(e3.spoken.isEmpty())
        assertEquals(UiLang.UR, r3.ui.missing?.lang)
    }

    @Test fun anOnlineOnlyVoiceHearsMaskedLinesOnlyAndTheNoteShows() {
        val withPii = FIXTURES.filter { it.pii.isNotEmpty() }
        assertTrue(withPii.size > 5)
        for (lang in UiLang.entries) for (f in withPii) {
            val e = FakeSpeech(voiceList = listOf(FakeSpeech.UR_NETWORK, FakeSpeech.EN_NETWORK))
            val r = reader(e)
            val input = SpokenInput(Verdict.SCAM, 0.9, ScamCategory.OTHER, nextStep = f.text, detail = f.text, reasons = listOf(f.text), steps = listOf(f.text))
            r.toggle("explain", lang, f.pii) { input }
            assertTrue(e.spoken.isNotEmpty())
            assertEquals("explain", r.ui.onlineFor)
            for (p in f.pii) for (t in e.texts) assertFalse("${lang.wire} ${f.id}: '$p' reached an online voice: $t", leaks(t, p))
        }
    }

    @Test fun googlesGenericLanguageVoiceCountsAsOnline() {
        // Seen on the emulator: "ur-PK-language" reports no network need, yet dispatched to "ur-pk-x-cfn-server".
        assertFalse(isOnDeviceVoice("ur-PK-language", networkRequired = false, features = emptySet()))
        assertFalse(isOnDeviceVoice("ur-pk-x-cfn-network", networkRequired = true, features = emptySet()))
        assertFalse(isOnDeviceVoice("en-us-x-iog-server", networkRequired = false, features = emptySet()))
        assertFalse(isOnDeviceVoice("some-voice", networkRequired = false, features = setOf(TTS_NETWORK_FEATURE)))
        assertTrue(isOnDeviceVoice("ur-pk-x-cfn-local", networkRequired = false, features = setOf("embeddedTts")))
        assertTrue(isOnDeviceVoice("Microsoft Zira", networkRequired = false, features = emptySet()))
    }

    @Test fun noEngineHidesTheButtonAndNeverBinds() {
        val e = FakeSpeech(engine = false)
        val r = reader(e)
        assertFalse(r.ui.supported)
        r.toggle("slip", UiLang.EN, emptyList(), build)
        assertEquals(0, e.starts)
        assertTrue(e.spoken.isEmpty())
    }

    @Test fun anEngineThatFailsToStartHidesTheButton() {
        val e = FakeSpeech(startOk = false)
        val r = reader(e)
        r.toggle("slip", UiLang.EN, emptyList(), build)
        assertFalse(r.ui.supported)
        assertNull(r.ui.reading)
        assertTrue(e.spoken.isEmpty())
    }

    @Test fun stoppingWhileTheEngineStartsSpeaksNothing() {
        val e = FakeSpeech(instant = false)
        val r = reader(e)
        r.toggle("slip", UiLang.EN, emptyList(), build)
        assertEquals("shows Stop reading while the engine starts", "slip", r.ui.reading)
        r.toggle("slip", UiLang.EN, emptyList(), build)
        e.finishStart()
        assertTrue(e.spoken.isEmpty())
        assertNull(r.ui.reading)
    }

    @Test fun aRefusedUtteranceOrAnErrorEndsTheReading() {
        val e = FakeSpeech()
        val r = reader(e)
        e.refuse = true
        r.toggle("slip", UiLang.EN, emptyList(), build)
        assertNull(r.ui.reading)
        e.refuse = false
        r.toggle("slip", UiLang.EN, emptyList(), build)
        e.events!!.onError(e.spoken.first().first)
        assertNull(r.ui.reading)
    }

    @Test fun releaseShutsTheEngineDown() {
        val e = FakeSpeech()
        val r = reader(e)
        r.release()
        assertEquals("never started: nothing to shut down", 0, e.shutdowns)
        r.toggle("slip", UiLang.EN, emptyList(), build)
        r.release()
        assertEquals(1, e.shutdowns)
        assertNull(r.ui.reading)
    }
}
