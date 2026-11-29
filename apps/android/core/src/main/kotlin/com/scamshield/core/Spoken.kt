package com.scamshield.core

// Port of packages/core/src/spoken.ts ("Read this to me", Phase 9.2): a verdict as short, plain sentences for
// text-to-speech, in English or Urdu. Pure. The app speaks it with Android TextToSpeech, one utterance per sentence.
// SpokenParityTest replays tools/spoken-golden.ts and requires byte-identical sentences.
//
// What is read, in this order (only what the user can already see on the verdict):
//   1. The stamp in words. 2. The small stamp line. 3. The category (skipped for NONE). 4. The one next step.
//   5. An optional detail line. 6. "Warning signs:" then "One: <reason>." for each sign. 7. An optional "What to do:" list.
// Mask tokens are never read as brackets: "[PERSON_1]" -> "a name", "[PHONE_1]" -> "a number", "[link: x.top]" -> "a link".

data class SpokenStrings(
    /** The stamp as a sentence. Screenshots use SUSPICIOUS (always "Check first"). */
    val stamp: Map<Verdict, String>,
    val warningSigns: String,
    val whatToDo: String,
    /** Spoken list numbers 1..10; 11 and up are read as digits. */
    val number: List<String>,
    /** "{n}: {text}" */
    val numbered: String,
    /** How a mask token is read aloud: keys name, number, email, word, link, detail. */
    val placeholder: Map<String, String>,
)

val SPOKEN_STRINGS: Map<UiLang, SpokenStrings> = mapOf(
    UiLang.EN to SpokenStrings(
        stamp = mapOf(Verdict.SCAM to "This looks like a scam.", Verdict.SUSPICIOUS to "Check first.", Verdict.SAFE to "This looks safe."),
        warningSigns = "Warning signs:",
        whatToDo = "What to do:",
        number = listOf("One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"),
        numbered = "{n}: {text}",
        placeholder = linkedMapOf(
            "name" to "a name", "number" to "a number", "email" to "an email address", "word" to "a hidden word",
            "link" to "a link", "detail" to "a hidden detail",
        ),
    ),
    UiLang.UR to SpokenStrings(
        stamp = mapOf(Verdict.SCAM to "یہ فراڈ لگتا ہے۔", Verdict.SUSPICIOUS to "پہلے تصدیق کریں۔", Verdict.SAFE to "یہ محفوظ لگتا ہے۔"),
        warningSigns = "خطرے کی نشانیاں:",
        whatToDo = "کیا کریں:",
        number = listOf("ایک", "دو", "تین", "چار", "پانچ", "چھ", "سات", "آٹھ", "نو", "دس"),
        numbered = "{n}: {text}",
        placeholder = linkedMapOf(
            "name" to "ایک نام", "number" to "ایک نمبر", "email" to "ایک ای میل ایڈریس", "word" to "ایک چھپا ہوا لفظ",
            "link" to "ایک لنک", "detail" to "ایک چھپی ہوئی تفصیل",
        ),
    ),
)

/** Reviewer notes (keys like "STAMP.scam"), same as SPOKEN_UR_NOTES in spoken.ts. */
val SPOKEN_UR_NOTES: Map<String, String> = linkedMapOf(
    "STAMP.scam" to "Read aloud first, then the small stamp line (e.g. “قوی امکان”).",
    "NUMBER.0" to "List numbers are read as words: “ایک: …”, “دو: …”.",
    "PLACEHOLDER.name" to "Read instead of a hidden name chip like [PERSON_1], inside a sentence.",
    "PLACEHOLDER.number" to "Read instead of a hidden phone, CNIC, account, card or IBAN number.",
)

enum class SpokenKind { MESSAGE, SCREENSHOT }

data class SpokenInput(
    val verdict: Verdict,
    /** 0..1, picks "Very likely" / "Likely" for a scam stamp. */
    val confidence: Double,
    val category: ScamCategory? = null,
    /** The category line as shown, when a surface words it its own way. "" = none. */
    val categoryLabel: String? = null,
    /** SCREENSHOT: the stamp is always "Check first" with the edit signal as its small line. */
    val kind: SpokenKind = SpokenKind.MESSAGE,
    val editSignal: EditSignal? = null,
    /** The small stamp line as shown (e.g. "Quick check"). Default: labelsFor(lang).stampFor / screenshotStamp. */
    val stampSmall: String? = null,
    /** The heading as shown: the one next step. Default: labelsFor(lang).nextStepFor (none for safe). "" = none. */
    val nextStep: String? = null,
    /** One more paragraph as shown (e.g. the second opinion's explanation). */
    val detail: String? = null,
    /** Warning signs as shown, in order, in the words on screen. Default: [redFlagReasons] (none for safe). */
    val reasons: List<String>? = null,
    /** The red flags' reasons (TS `redFlags[].reason`). */
    val redFlagReasons: List<String>? = null,
    /** A numbered "What to do" list as shown. */
    val steps: List<String>? = null,
)

data class SpokenOptions(
    /**
     * The voice may need the network (Android `Voice.isNetworkConnectionRequired`). Every caller-provided line (next
     * step, detail, reasons, steps) is masked on this device first (maskText plus [names]). Fixed texts are read as they are.
     */
    val online: Boolean = false,
    /** Names known on this device (e.g. found by Gemini Nano) to mask when [online]. */
    val names: List<String> = emptyList(),
)

data class SpokenSummary(val lang: UiLang, val sentences: List<String>) {
    /** sentences joined by a space. */
    val text: String get() = sentences.joinToString(" ")
}

private val TOKEN_RE = jsRegex("""\[(?:([A-Z]+)_\d+|link:[^\]]*)\]""")
private val NUMBER_KINDS = setOf("PHONE", "CNIC", "ACCOUNT", "CARD", "IBAN")
private val URDU_SCRIPT = Regex("[؀-ۿ]")
private val TERMINAL = Regex("[.!?۔؟:…][\"'”’)]*\\z")
private val SPACES = jsRegex("""\s+""")

/** Replace mask tokens with plain words ("[PERSON_1]" -> "a name"), so speech never says "bracket". */
fun speakableText(text: String, lang: UiLang): String {
    val p = SPOKEN_STRINGS.getValue(lang).placeholder
    return text
        .jsReplaceAll(TOKEN_RE) { m ->
            when (val kind = m.group(1)) {
                null -> p.getValue("link")
                "PERSON" -> p.getValue("name")
                in NUMBER_KINDS -> p.getValue("number")
                "EMAIL" -> p.getValue("email")
                "HIDDEN" -> p.getValue("word")
                else -> p.getValue("detail")
            }
        }
        .jsReplaceAll(SPACES, " ")
        .jsTrim()
}

/** End a line with a full stop in its own script ("." or "۔") unless it already ends a sentence. */
private fun sentence(text: String): String {
    val s = text.jsTrim()
    if (s.isEmpty() || TERMINAL.test(s)) return s
    return s + if (URDU_SCRIPT.test(s)) "۔" else "."
}

/**
 * JS `String.prototype.replace(string, string)`: the first occurrence only, and the replacement's `$` patterns
 * (`$$`, `$&`, `` $` ``, `$'`) are expanded exactly as JavaScript does (spoken.ts relies on it; parity keeps it).
 */
private fun jsReplaceFirstString(s: String, pattern: String, replacement: String): String {
    val at = s.indexOf(pattern)
    if (at < 0) return s
    val out = StringBuilder()
    var i = 0
    while (i < replacement.length) {
        val c = replacement[i]
        if (c == '$' && i + 1 < replacement.length) {
            when (replacement[i + 1]) {
                '$' -> { out.append('$'); i += 2; continue }
                '&' -> { out.append(pattern); i += 2; continue }
                '`' -> { out.append(s, 0, at); i += 2; continue }
                '\'' -> { out.append(s, at + pattern.length, s.length); i += 2; continue }
            }
        }
        out.append(c)
        i++
    }
    return s.substring(0, at) + out + s.substring(at + pattern.length)
}

private fun fillNumbered(template: String, n: String, text: String): String =
    jsReplaceFirstString(jsReplaceFirstString(template, "{n}", n), "{text}", text)

/** The verdict as short plain sentences in [lang]. Pure. Same order and words as spoken.ts `spokenSummary`. */
fun spokenSummary(input: SpokenInput, lang: UiLang, opts: SpokenOptions = SpokenOptions()): SpokenSummary {
    val s = SPOKEN_STRINGS.getValue(lang)
    val l = labelsFor(lang)
    val screenshot = input.kind == SpokenKind.SCREENSHOT
    val stampVerdict = if (screenshot) Verdict.SUSPICIOUS else input.verdict
    val defaultSmall = if (screenshot) {
        val edit = input.editSignal ?: when (input.verdict) {
            Verdict.SCAM -> EditSignal.LOOKS_EDITED
            Verdict.SAFE -> EditSignal.NO_EDITS_FOUND
            Verdict.SUSPICIOUS -> EditSignal.CANT_CONFIRM
        }
        l.screenshotStamp(edit).small
    } else {
        l.stampFor(input.verdict, input.confidence).small
    }
    // A caller-provided line: masked on this device first when the voice may be online, then made speakable.
    // Placeholder words follow the line's own script: an English model reason inside the Urdu UI reads "a name".
    fun shown(text: String): String = speakableText(
        if (opts.online) maskText(text, opts.names).masked else text,
        if (lang == UiLang.UR && !URDU_SCRIPT.test(text)) UiLang.EN else lang,
    )

    val out = mutableListOf<String>()
    fun push(x: String) {
        val v = sentence(x)
        if (v.isNotEmpty()) out += v
    }

    push(s.stamp.getValue(stampVerdict))
    push(input.stampSmall ?: defaultSmall)
    if (input.categoryLabel != null) push(input.categoryLabel)
    else if (input.category != null && input.category != ScamCategory.NONE) push(l.categoryLabel(input.category))

    val next = input.nextStep ?: if (screenshot) null else l.nextStepFor(input.verdict, input.category ?: ScamCategory.OTHER)
    if (!next.isNullOrEmpty()) push(shown(next))
    if (!input.detail.isNullOrEmpty()) push(shown(input.detail))

    val reasons = (input.reasons ?: if (input.verdict == Verdict.SAFE) emptyList() else input.redFlagReasons ?: emptyList())
        .map { shown(it) }
        .filter { it.isNotEmpty() }
    fun list(heading: String, items: List<String>) {
        if (items.isEmpty()) return
        push(heading)
        items.forEachIndexed { i, item -> push(fillNumbered(s.numbered, s.number.getOrNull(i) ?: (i + 1).toString(), sentence(item))) }
    }
    list(s.warningSigns, reasons)
    list(s.whatToDo, (input.steps ?: emptyList()).map { shown(it) }.filter { it.isNotEmpty() })

    return SpokenSummary(lang, out)
}

// ---------------------------------------------------------------------------------------------
// Voice choice (pure, so every surface picks the same way).

/** The parts of a TTS voice the choice needs (Android: `Voice.locale`, `!isNetworkConnectionRequired`, name). */
interface VoiceLike {
    /** A language tag such as "ur-PK" or "en_US". */
    val lang: String
    /** true = runs on this device; false = the engine sends the text to a speech server. */
    val localService: Boolean
    val name: String?
    val isDefault: Boolean
}

data class VoicePick<V : VoiceLike>(
    val voice: V,
    /** The voice is not on this device (say so, and pass `online = true` to spokenSummary). */
    val online: Boolean,
)

/** "en_US" -> "en-us". */
private fun tag(lang: String): String = lang.jsTrim().replace('_', '-').lowercase(java.util.Locale.ROOT)

/** Region preference inside a language: Pakistan first, then the closest everyday accents. */
private val REGION_RANK: Map<UiLang, List<String>> = mapOf(
    UiLang.UR to listOf("ur-pk", "ur-in", "ur"),
    UiLang.EN to listOf("en-pk", "en-in", "en-gb", "en-us"),
)

/** Does this voice speak the UI language? Urdu: "ur" / "ur-*"; English: "en" / "en-*". */
fun voiceSpeaks(lang: String, ui: UiLang): Boolean {
    val t = tag(lang)
    return t == ui.wire || t.startsWith("${ui.wire}-")
}

/**
 * The best voice for the UI language, or null when none speaks it (e.g. no Urdu voice installed).
 * Order: on-device voices before online ones (privacy), then the region, then the default voice, then list order.
 */
fun <V : VoiceLike> pickVoice(voices: List<V>, ui: UiLang): VoicePick<V>? {
    val ranks = REGION_RANK.getValue(ui)
    var best: V? = null
    var bestScore = Int.MIN_VALUE
    for (v in voices) {
        if (!voiceSpeaks(v.lang, ui)) continue
        val r = ranks.indexOf(tag(v.lang))
        val score = (if (v.localService) 1000 else 0) + (if (r >= 0) (ranks.size - r) * 10 else 0) + (if (v.isDefault) 1 else 0)
        if (best == null || score > bestScore) { best = v; bestScore = score }
    }
    return best?.let { VoicePick(it, online = !it.localService) }
}
