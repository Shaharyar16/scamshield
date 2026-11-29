package com.scamshield.app.i18n

import androidx.compose.runtime.mutableStateOf
import com.scamshield.core.UiLabels
import com.scamshield.core.UiLang
import com.scamshield.core.labelsFor

/**
 * The app's UI language (Phase 9.1). English is the default; the choice is saved in DataStore (`ui_lang`) and loaded
 * in ScamShieldApp.onCreate before anything is drawn or posted, so the SMS receiver and the notification listener
 * also warn in the chosen language.
 *
 * It is Compose snapshot state: every composable that reads a string through [tr] or [L] recomposes when it changes,
 * so switching is live (no restart, no Activity recreation). Code outside Compose reads the same value.
 */
object AppLang {
    private val state = mutableStateOf(UiLang.DEFAULT)
    val current: UiLang get() = state.value
    val rtl: Boolean get() = state.value.rtl
    fun set(lang: UiLang) { if (state.value != lang) state.value = lang }
}

/** Core's fixed texts (stamps, categories, next steps, warning signs, latency, mask chips) in the current language. */
val L: UiLabels get() = labelsFor(AppLang.current)

private val SLOT = Regex("""\{(\w+)\}""")

/** First-strong isolate: a slot value keeps its own direction inside the other language (U+2068 … U+2069). */
private const val FSI = "⁨"
private const val PDI = "⁩"
/** Left-to-right isolate, for numbers, URLs, codes and masked tokens inside Urdu text (U+2066 … U+2069). */
private const val LRI = "⁦"

/**
 * One UI string from [Strings] in [lang], with `{name}` slots filled. A key missing in Urdu falls back to English (the
 * completeness test keeps that from shipping); an unknown key shows the key itself. In Urdu, every slot value is
 * wrapped in a first-strong isolate, so numbers, times, URLs and English names stay in reading order inside RTL text.
 * English output is exactly the English text (no isolates).
 */
fun trIn(lang: UiLang, key: String, vararg slots: Pair<String, Any?>): String {
    val table = if (lang == UiLang.UR) Strings.UR else Strings.EN
    val s = table[key] ?: Strings.EN[key] ?: key
    if (slots.isEmpty()) return s
    val values = slots.associate { (k, v) -> k to v.toString() }
    return SLOT.replace(s) { m ->
        val v = values[m.groupValues[1]] ?: return@replace m.value
        if (lang.rtl && v.isNotEmpty()) "$FSI$v$PDI" else v
    }
}

/** One UI string in the current language. See [trIn]. */
fun tr(key: String, vararg slots: Pair<String, Any?>): String = trIn(AppLang.current, key, *slots)

/** In Urdu, keeps [s] left to right (a phone number, a code, a URL, a masked token); unchanged in English. */
fun ltr(s: String): String = if (AppLang.rtl && s.isNotEmpty()) "$LRI$s$PDI" else s
