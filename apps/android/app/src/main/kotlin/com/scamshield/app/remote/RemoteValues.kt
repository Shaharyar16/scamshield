package com.scamshield.app.remote

import com.scamshield.app.check.CheckConfig
import com.scamshield.core.PROMPT_VERSION
import com.scamshield.core.SCAM_WAVE_DEFAULTS
import com.scamshield.core.ScamWaveConfig
import com.scamshield.core.scamWaveConfigFrom
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive

// Remote Config values, pure (no android.*). Same keys, defaults and parsing as the web (apps/web/src/lib/remoteConfig.ts)
// and the extension. PRIVACY: values only flow down; nothing about messages, settings or verdicts is sent.

const val LITE_MODEL = "gemini-3.5-flash-lite"

val REMOTE_KEYS: List<String> = listOf(
    "escalation_threshold", "cloud_escalation_enabled", "scam_keywords_extra", "prompt_version", "community_enabled",
    "scam_wave_enabled", "scam_wave_min_reports", "scam_wave_category", "cloud_model_fast", "cloud_model_deep",
)

/** In-app defaults. Must equal remoteconfig.template.json (RemoteConfigDefaultsTest reads the file). */
val REMOTE_DEFAULTS: Map<String, String> = linkedMapOf(
    "escalation_threshold" to "0.6",
    "cloud_escalation_enabled" to "true",
    "scam_keywords_extra" to "[]",
    "prompt_version" to PROMPT_VERSION,
    "community_enabled" to "true",
    "scam_wave_enabled" to "true",
    "scam_wave_min_reports" to "3",
    "scam_wave_category" to "auto",
    "cloud_model_fast" to LITE_MODEL,
    "cloud_model_deep" to LITE_MODEL,
)

data class RemoteValues(
    val escalationThreshold: Double = 0.6,
    val cloudEscalationEnabled: Boolean = true,
    val scamKeywordsExtra: List<String> = emptyList(),
    /** What Remote Config says. The prompts this build sends are always core PROMPT_VERSION. */
    val promptVersion: String = PROMPT_VERSION,
    val communityEnabled: Boolean = true,
    /** "Going around this week" banner (9.4): core scamWaveConfigFrom, same parsing as the web ("auto" = ""). */
    val scamWave: ScamWaveConfig = SCAM_WAVE_DEFAULTS,
    val cloudModelFast: String = LITE_MODEL,
    val cloudModelDeep: String = LITE_MODEL,
)

private fun parseBool(v: String, fallback: Boolean): Boolean = when (v.trim().lowercase()) {
    "true" -> true
    "false" -> false
    else -> fallback
}

/** JSON array of extra stage-0 keywords: trimmed, lower case, 2..40 chars, no duplicates, at most 50. */
fun parseKeywords(v: String): List<String> {
    val arr = runCatching { Json.parseToJsonElement(v) }.getOrNull() as? JsonArray ?: return emptyList()
    val out = mutableListOf<String>()
    for (x in arr) {
        val p = x as? JsonPrimitive ?: continue
        if (!p.isString) continue
        val k = p.content.trim().lowercase().replace(Regex("""\s+"""), " ")
        if (k.length < 2 || k.length > 40 || k in out) continue
        out += k
        if (out.size >= 50) break
    }
    return out
}

/** Only plausible Gemini model ids are used; anything else falls back. */
fun safeModelName(v: String?, fallback: String): String {
    val s = (v ?: "").trim()
    return if (Regex("""^gemini-[a-z0-9.-]{1,60}$""", RegexOption.IGNORE_CASE).matches(s)) s else fallback
}

/** Remote strings -> typed values. Anything invalid falls back to the built-in default, never throws. */
fun parseRemoteValues(get: (String) -> String): RemoteValues {
    val rawT = get("escalation_threshold")
    val t = rawT.trim().toDoubleOrNull()
    val pv = get("prompt_version").trim()
    return RemoteValues(
        escalationThreshold = if (t != null && t.isFinite() && t in 0.0..1.0) t else 0.6,
        cloudEscalationEnabled = parseBool(get("cloud_escalation_enabled"), true),
        scamKeywordsExtra = parseKeywords(get("scam_keywords_extra")),
        promptVersion = if (Regex("""^v\d+$""").matches(pv)) pv else PROMPT_VERSION,
        communityEnabled = parseBool(get("community_enabled"), true),
        scamWave = scamWaveConfigFrom(get("scam_wave_enabled"), get("scam_wave_min_reports"), get("scam_wave_category")),
        cloudModelFast = safeModelName(get("cloud_model_fast"), LITE_MODEL),
        cloudModelDeep = safeModelName(get("cloud_model_deep"), LITE_MODEL),
    )
}

/** The check pipeline's part of Remote Config. */
fun RemoteValues.toCheckConfig(base: CheckConfig = CheckConfig()): CheckConfig =
    base.copy(escalationThreshold = escalationThreshold, cloudEnabled = cloudEscalationEnabled, extraKeywords = scamKeywordsExtra)

enum class RcSource { STATIC, DEFAULT, REMOTE }

/** "no-fetch-yet" | "fetching" | "success" | "failure" | "throttle" (same words as the web's Under the hood). */
enum class RcStatus(val wire: String) { NO_FETCH_YET("no-fetch-yet"), FETCHING("fetching"), SUCCESS("success"), FAILURE("failure"), THROTTLE("throttle") }

data class RemoteSnapshot(
    val values: RemoteValues = RemoteValues(),
    val raw: Map<String, String> = REMOTE_DEFAULTS,
    val sources: Map<String, RcSource> = REMOTE_KEYS.associateWith { RcSource.DEFAULT },
    val status: RcStatus = RcStatus.NO_FETCH_YET,
    /** Last successful fetch (ms), or null. */
    val fetchedAt: Long? = null,
    /** True once the real-time listener is open. */
    val realtime: Boolean = false,
) {
    /** What the app really sends: this build only has core PROMPT_VERSION. */
    val activePromptVersion: String get() = PROMPT_VERSION
}

fun snapshotOf(raw: Map<String, String>, sources: Map<String, RcSource>, status: RcStatus, fetchedAt: Long?, realtime: Boolean): RemoteSnapshot =
    RemoteSnapshot(parseRemoteValues { raw[it] ?: REMOTE_DEFAULTS.getValue(it) }, raw, sources, status, fetchedAt, realtime)
