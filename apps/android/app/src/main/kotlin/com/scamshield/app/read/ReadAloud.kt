package com.scamshield.app.read

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.scamshield.core.SpokenInput
import com.scamshield.core.SpokenOptions
import com.scamshield.core.UiLang
import com.scamshield.core.VoiceLike
import com.scamshield.core.VoicePick
import com.scamshield.core.pickVoice
import com.scamshield.core.spokenSummary
import com.scamshield.core.voiceSpeaks
import java.util.Locale

// "Read this to me" (Phase 9.2), same behaviour as the web app and the extension (apps/web/src/lib/readAloud.ts).
// The words come from core `spokenSummary` (fixed texts + what the screen shows); the voice from core `pickVoice`
// (voices on this phone first, then ur-PK / en-PK, en-IN, en-GB, en-US). Nothing is sent by ScamShield. If the only
// voice for the language needs the network (`Voice.isNetworkConnectionRequired`), every line the screen shows is masked
// on the phone first (`online = true`) and a short note says so. One reader at a time for the whole app.

/** Speaking rate: a little slower than normal, for older listeners. */
const val READ_RATE = 0.9f

/** A TTS voice as core's voice choice sees it. `lang` is a BCP 47 tag ("ur-PK"). */
data class TtsVoice(
    override val name: String,
    override val lang: String,
    override val localService: Boolean,
    override val isDefault: Boolean = false,
    /** Debug only: what the engine said about the voice (features, network flag). */
    val note: String = "",
) : VoiceLike

/**
 * Is this voice really on the phone? `Voice.isNetworkConnectionRequired == false` is not enough: Google's generic
 * "<lang>-language" voice (e.g. "ur-PK-language") reports false but sends the text to its server voice
 * ("ur-pk-x-cfn-server") while the language pack is not downloaded (seen on the emulator, Phase 9.2). So a voice counts
 * as on-device only when it needs no network, does not offer network synthesis, and is not such a generic voice.
 * Anything else is treated as online: lines are masked first and the note is shown.
 */
fun isOnDeviceVoice(name: String, networkRequired: Boolean, features: Set<String>): Boolean {
    if (networkRequired) return false
    if (TTS_NETWORK_FEATURE in features) return false
    val n = name.lowercase(Locale.ROOT)
    return !(n.endsWith("-language") || n.endsWith("-network") || n.endsWith("-server"))
}

/** TextToSpeech.Engine.KEY_FEATURE_NETWORK_SYNTHESIS (a constant, so the check is testable on the JVM). */
const val TTS_NETWORK_FEATURE = "networkTts"

interface SpeechEvents {
    fun onDone(utteranceId: String)
    fun onError(utteranceId: String)
}

/** The parts of Android TextToSpeech the reader uses (a fake in tests). All calls and events on the main thread. */
interface SpeechEngine {
    /** Is any text-to-speech engine installed? Cheap, does not bind. No engine = no button. */
    fun hasEngine(): Boolean
    /** Bind the engine (called once, lazily, on the first tap). [onReady] gets false when it could not start. */
    fun start(onReady: (Boolean) -> Unit)
    /** Installed voices (voices that still need a download are left out). */
    fun voices(): List<TtsVoice>
    fun useVoice(voice: TtsVoice): Boolean
    /** For each locale in order: `isLanguageAvailable`, then `setLanguage`. The voice now in use, or null. */
    fun useLocale(locales: List<Locale>): TtsVoice?
    fun setRate(rate: Float)
    /** Queue one utterance (QUEUE_ADD). False when the engine refused it. */
    fun speak(text: String, utteranceId: String): Boolean
    fun stop()
    fun shutdown()
    var events: SpeechEvents?
}

/** "No Urdu voice" (or no voice at all) for [owner]'s reading in [lang]. */
data class MissingVoice(val owner: String, val lang: UiLang, val englishAvailable: Boolean)

data class ReadAloudUi(
    /** False = no TTS engine on this phone (or it failed to start): the button is hidden. */
    val supported: Boolean,
    /** The screen part that is reading now, or null. */
    val reading: String? = null,
    val missing: MissingVoice? = null,
    /** The owner whose last reading used an online voice (show the short note). */
    val onlineFor: String? = null,
)

/** Fallback locales when the engine lists no voice for the language: Urdu as Pakistan first, then plain Urdu. */
val READ_LOCALES: Map<UiLang, List<Locale>> = mapOf(
    UiLang.UR to listOf(Locale.forLanguageTag("ur-PK"), Locale.forLanguageTag("ur")),
    UiLang.EN to listOf(Locale.forLanguageTag("en-PK"), Locale.forLanguageTag("en-IN"), Locale.UK, Locale.US),
)

/**
 * One reader for the app. [log] gets one debug line per utterance (the app only logs in debug builds).
 * [openSettings] opens the phone's text-to-speech settings.
 */
class ReadAloudController(
    private val engine: SpeechEngine,
    private val log: (String) -> Unit = {},
    private val openSettings: () -> Unit = {},
) {
    var ui by mutableStateOf(ReadAloudUi(supported = runCatching { engine.hasEngine() }.getOrDefault(false)))
        private set

    /** null = not started yet; then true / false once the engine answered. */
    private var ready: Boolean? = null
    private var starting = false
    private val waiting = mutableListOf<(Boolean) -> Unit>()
    private var generation = 0
    private var lastUtterance: String? = null

    init {
        engine.events = object : SpeechEvents {
            override fun onDone(utteranceId: String) {
                if (utteranceId == lastUtterance && ui.reading != null) {
                    lastUtterance = null
                    ui = ui.copy(reading = null)
                }
            }
            override fun onError(utteranceId: String) {
                if (utteranceId.startsWith("read-$generation-") && ui.reading != null) {
                    log("utterance error $utteranceId")
                    stop()
                }
            }
        }
    }

    /** The button: start reading [owner]'s verdict in [lang], or stop it if it is the one reading. */
    fun toggle(owner: String, lang: UiLang, names: List<String>, build: (UiLang) -> SpokenInput) {
        if (ui.reading == owner) stop() else start(owner, lang, names, build)
    }

    fun start(owner: String, lang: UiLang, names: List<String>, build: (UiLang) -> SpokenInput) {
        if (!ui.supported) return
        stop()
        val gen = generation
        ui = ui.copy(reading = owner, missing = ui.missing?.takeIf { it.owner != owner })
        whenReady { ok ->
            if (gen != generation) return@whenReady // stopped (or another reading) while the engine was starting
            if (!ok) {
                log("text-to-speech could not start; hiding the button")
                ui = ReadAloudUi(supported = false)
                return@whenReady
            }
            speakNow(gen, owner, lang, names, build)
        }
    }

    private fun speakNow(gen: Int, owner: String, lang: UiLang, names: List<String>, build: (UiLang) -> SpokenInput) {
        val pick = choose(lang)
        if (pick == null) {
            val english = lang != UiLang.EN && choose(UiLang.EN) != null
            log("no ${lang.wire} voice on this phone (English available: $english)")
            ui = ui.copy(reading = null, missing = MissingVoice(owner, lang, english))
            return
        }
        val summary = spokenSummary(build(lang), lang, SpokenOptions(online = pick.online, names = names))
        if (summary.sentences.isEmpty()) { ui = ui.copy(reading = null); return }
        engine.setRate(READ_RATE)
        ui = ui.copy(onlineFor = if (pick.online) owner else ui.onlineFor?.takeIf { it != owner }, missing = null)
        log("voice ${pick.voice.name} (${pick.voice.lang}, ${if (pick.online) "online, masked" else "on this phone"}), rate $READ_RATE")
        val n = summary.sentences.size
        summary.sentences.forEachIndexed { i, text ->
            val id = "read-$gen-$i"
            log("say ${lang.wire} ${i + 1}/$n: $text")
            if (!engine.speak(text, id)) {
                log("engine refused utterance $id")
                stop()
                return
            }
        }
        lastUtterance = "read-$gen-${n - 1}"
    }

    /** The best voice for [lang]: core pickVoice over the installed voices, else the fallback locales. */
    private fun choose(lang: UiLang): VoicePick<TtsVoice>? {
        val voices = runCatching { engine.voices() }.getOrDefault(emptyList())
        log("${lang.wire} voices: " + voices.filter { voiceSpeaks(it.lang, lang) }.joinToString { "${it.name} [${if (it.localService) "on phone" else "online"}; ${it.note}]" }.ifEmpty { "none listed" })
        pickVoice(voices, lang)?.let { if (engine.useVoice(it.voice)) return it }
        val v = engine.useLocale(READ_LOCALES.getValue(lang)) ?: return null
        if (!voiceSpeaks(v.lang, lang)) return null
        return VoicePick(v, online = !v.localService)
    }

    private fun whenReady(block: (Boolean) -> Unit) {
        when (val r = ready) {
            null -> {
                waiting += block
                if (starting) return
                starting = true
                engine.start { ok ->
                    ready = ok
                    starting = false
                    val run = waiting.toList()
                    waiting.clear()
                    run.forEach { it(ok) }
                }
            }
            else -> block(r)
        }
    }

    /** Stop any reading. Safe to call when nothing is reading. */
    fun stop() {
        generation++
        lastUtterance = null
        if (ready == true) runCatching { engine.stop() }
        if (ui.reading != null) ui = ui.copy(reading = null)
    }

    /** Stop only if [owner] is the one reading (its screen part left: a new check, another screen). */
    fun stopFor(owner: String) {
        if (ui.reading == owner) stop()
    }

    /** The UI language changed: stop [owner]'s reading and drop its notes. */
    fun resetFor(owner: String) {
        stopFor(owner)
        if (ui.missing?.owner == owner || ui.onlineFor == owner) {
            ui = ui.copy(missing = ui.missing?.takeIf { it.owner != owner }, onlineFor = ui.onlineFor?.takeIf { it != owner })
        }
    }

    fun openSpeechSettings() = openSettings()

    /** Activity onDestroy. */
    fun release() {
        stop()
        if (ready == true) runCatching { engine.shutdown() }
        ready = null
        starting = false
        waiting.clear()
    }
}

/** Android TextToSpeech behind [SpeechEngine]. Binds only when [start] is called (the first tap). */
class AndroidSpeechEngine(context: Context) : SpeechEngine {
    private val app = context.applicationContext
    private val main = Handler(Looper.getMainLooper())
    private var tts: TextToSpeech? = null
    private val byName = mutableMapOf<String, Voice>()
    override var events: SpeechEvents? = null

    // Needs the <queries> TTS_SERVICE entry in the manifest (package visibility, Android 11+).
    override fun hasEngine(): Boolean =
        app.packageManager.queryIntentServices(Intent(TextToSpeech.Engine.INTENT_ACTION_TTS_SERVICE), 0).isNotEmpty()

    override fun start(onReady: (Boolean) -> Unit) {
        var created: TextToSpeech? = null
        created = TextToSpeech(app) { status ->
            // onInit can run inside the constructor when no engine binds; post so `created` is set.
            main.post {
                val t = created
                if (status == TextToSpeech.SUCCESS && t != null) {
                    t.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(utteranceId: String) = Unit
                        override fun onDone(utteranceId: String) { main.post { events?.onDone(utteranceId) } }
                        @Deprecated("Deprecated in Java")
                        override fun onError(utteranceId: String) { main.post { events?.onError(utteranceId) } }
                        override fun onError(utteranceId: String, errorCode: Int) { main.post { events?.onError(utteranceId) } }
                    })
                    tts = t
                    onReady(true)
                } else {
                    runCatching { t?.shutdown() }
                    onReady(false)
                }
            }
        }
    }

    override fun voices(): List<TtsVoice> {
        val t = tts ?: return emptyList()
        val default = runCatching { t.defaultVoice?.name }.getOrNull()
        val all = runCatching { t.voices }.getOrNull().orEmpty()
        byName.clear()
        return all.filter { TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in it.features.orEmpty() }
            .sortedBy { it.name }
            .map { v ->
                byName[v.name] = v
                val features = v.features.orEmpty()
                TtsVoice(
                    v.name, v.locale.toLanguageTag(), localService = isOnDeviceVoice(v.name, v.isNetworkConnectionRequired, features),
                    isDefault = v.name == default, note = "network=${v.isNetworkConnectionRequired} features=${features.sorted()}",
                )
            }
    }

    override fun useVoice(voice: TtsVoice): Boolean {
        val t = tts ?: return false
        val v = byName[voice.name] ?: return false
        return runCatching { t.setVoice(v) == TextToSpeech.SUCCESS }.getOrDefault(false)
    }

    override fun useLocale(locales: List<Locale>): TtsVoice? {
        val t = tts ?: return null
        for (loc in locales) {
            val available = runCatching { t.isLanguageAvailable(loc) }.getOrDefault(TextToSpeech.LANG_NOT_SUPPORTED)
            if (available < TextToSpeech.LANG_AVAILABLE) continue
            val set = runCatching { t.setLanguage(loc) }.getOrDefault(TextToSpeech.LANG_NOT_SUPPORTED)
            if (set < TextToSpeech.LANG_AVAILABLE) continue
            val cur = runCatching { t.voice }.getOrNull()
            // Unknown voice = treat as online (lines are masked first; fixed texts read as they are).
            return TtsVoice(
                cur?.name ?: loc.toLanguageTag(), cur?.locale?.toLanguageTag() ?: loc.toLanguageTag(),
                localService = cur != null && isOnDeviceVoice(cur.name, cur.isNetworkConnectionRequired, cur.features.orEmpty()),
                note = "setLanguage(${loc.toLanguageTag()})",
            )
        }
        return null
    }

    override fun setRate(rate: Float) { tts?.setSpeechRate(rate) }

    override fun speak(text: String, utteranceId: String): Boolean =
        tts?.speak(text, TextToSpeech.QUEUE_ADD, Bundle(), utteranceId) == TextToSpeech.SUCCESS

    override fun stop() { tts?.stop() }

    override fun shutdown() {
        tts?.shutdown()
        tts = null
    }

    companion object {
        /** The phone's "Text-to-speech output" screen, else the main settings. */
        fun openSpeechSettings(context: Context) {
            val tts = Intent("com.android.settings.TTS_SETTINGS").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            try {
                context.startActivity(tts)
            } catch (_: ActivityNotFoundException) {
                runCatching { context.startActivity(Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            }
        }
    }
}
