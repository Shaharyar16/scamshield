package com.scamshield.core

// Port of packages/core/src/types.ts. Enum constants carry the exact TS string values in `wire`.

enum class Verdict(val wire: String) {
    SAFE("safe"), SUSPICIOUS("suspicious"), SCAM("scam");
    companion object { fun of(s: String?): Verdict? = entries.firstOrNull { it.wire == s } }
}

enum class ScamCategory(val wire: String) {
    FAKE_PRIZE("fake_prize"), ACCOUNT_BLOCKED("account_blocked"), FAMILY_EMERGENCY("family_emergency"),
    COURIER_FEE("courier_fee"), FAKE_JOB("fake_job"), FAKE_PAYMENT("fake_payment"), INVESTMENT("investment"),
    PHISHING_LINK("phishing_link"), OTHER("other"), NONE("none");
    companion object { fun of(s: String?): ScamCategory? = entries.firstOrNull { it.wire == s } }
}

enum class Language(val wire: String) {
    EN("en"), ROMAN_URDU("roman_urdu"), URDU("urdu"), OTHER("other");
    companion object { fun of(s: String?): Language? = entries.firstOrNull { it.wire == s } }
}

/** Where a check actually ran. */
enum class Source(val wire: String) { RULES("rules"), ON_DEVICE("on-device"), CLOUD("cloud") }

enum class RulesReason(val wire: String) {
    ORDINARY("ordinary"), ON_DEVICE_UNAVAILABLE("on_device_unavailable"), CLOUD_NOT_ALLOWED("cloud_not_allowed"),
    MODEL_ERROR("model_error"), MODEL_TIMEOUT("model_timeout"),
}

enum class CalibrationReason(val wire: String) {
    NO_RULE_EVIDENCE("no_rule_evidence"), SAFETY_NOTICE("safety_notice"), REASSURANCE("reassurance"),
    WEAK_EVIDENCE("weak_evidence"), RULE_FLOOR("rule_floor"), LOW_RISK_LINK("low_risk_link"),
    WEAK_ONLY("weak_only"),
}

data class Calibration(val from: Verdict, val to: Verdict, val reason: CalibrationReason)

data class RedFlag(
    /** Exact substring of the original message, so the UI can underline it. */
    val quote: String,
    /** Plain-language reason, written for a worried parent. */
    val reason: String,
)

data class CheckResult(
    val verdict: Verdict,
    /** 0..1 */
    val confidence: Double,
    val category: ScamCategory,
    val redFlags: List<RedFlag>,
    /** One plain next step. */
    val advice: String,
    val language: Language,
    val source: Source,
    val latencyMs: Long,
    /** Signals found by stage 0. */
    val signals: List<String>,
    /** Highest stage reached: 0 = rules, 1 = verdict model, 2 = cloud second opinion. */
    val stage: Int,
    /** The exact text that left the device, if any (always masked). */
    val sentToCloud: String? = null,
    /** Why a result came from the rules only (source RULES). Null when a model ran. */
    val reason: RulesReason? = null,
    /** Set when core moved the model's verdict (see calibrateVerdict). */
    val calibrated: Calibration? = null,
    /**
     * Task 9.2b: the learned first check ("Learned check (on this device)"), on every result checkMessage returns.
     * Computed locally from the raw text; nothing is sent anywhere. Information only unless the ship gate passed.
     */
    val learned: LearnedInfo? = null,
)

/** The learned first check on one message (see Learned.kt). */
data class LearnedInfo(
    /** 0..1 (4 dp): how much the message looks like the spam / scam training examples. */
    val score: Double,
    /** The model's threshold; `flagged` = score >= threshold. */
    val threshold: Double,
    val flagged: Boolean,
    /** True only when the learned check changed this verdict (a rules "safe" -> "suspicious"). Always false while the gate is closed. */
    val used: Boolean,
    /** The n-grams that pushed the score up most (max 5; weight = logit contribution, 4 dp). Raw text: keep on the phone. */
    val top: List<LearnedFeature>,
)

data class SecondOpinion(
    val verdict: Verdict,
    val confidence: Double,
    val category: ScamCategory,
    /** Always 2. secondOpinion() does not change the first CheckResult. */
    val stage: Int = 2,
    val title: String,
    val explanation: String,
    val steps: List<String>,
    val reportTo: List<String>,
    /** The exact masked text that was sent to the cloud. */
    val maskedPayload: String,
    val latencyMs: Long,
)

/** Which structured-output schema a call uses. The app maps it to its @Generable class. */
enum class SchemaRef { VERDICT, SECOND_OPINION }

/** Where the SDK says a call ran (GenerateContentResponse.inferenceSource). */
enum class InferenceSourceTag { ON_DEVICE, IN_CLOUD, UNKNOWN }

data class ModelText(val text: String)

data class OnDeviceText(
    val text: String,
    /** Must be ON_DEVICE, or core rejects the answer (privacy guard, Android addition). */
    val source: InferenceSourceTag,
)

data class HybridText(
    val text: String,
    val ranOnDevice: Boolean = false,
    /** Android addition (not in types.ts): the SDK's inferenceSource for this call, for "Under the hood". Null = not reported. */
    val source: InferenceSourceTag? = null,
)

/**
 * Adapters are implemented by the app with Firebase AI Logic. Core never imports Firebase.
 * Mirrors ModelAdapters in types.ts.
 */
interface ModelAdapters {
    /** True when Gemini Nano can run right now on this device (and the app is in the foreground). */
    suspend fun isOnDeviceAvailable(): Boolean

    /**
     * ONLY_ON_DEVICE. The ONLY adapter that may receive unmasked text. The adapter re-checks availability
     * right before the call and reports where the call ran; core rejects anything but ON_DEVICE.
     */
    suspend fun runOnDevice(prompt: String, schema: SchemaRef): OnDeviceText

    /** PREFER_ON_DEVICE: may silently run in the cloud, so it only ever receives MASKED text. */
    suspend fun runHybrid(prompt: String, schema: SchemaRef): HybridText

    /** ONLY_IN_CLOUD: only ever receives masked text. */
    suspend fun runCloud(prompt: String, schema: SchemaRef): ModelText
}

data class CheckOptions(
    /** Below this confidence, escalate to the cloud automatically (Remote Config). */
    val escalationThreshold: Double? = null,
    /** Master switch for cloud calls (Remote Config). null = not set (allowed). */
    val cloudEscalationEnabled: Boolean? = null,
    /** Extra keywords from Remote Config, added to stage 0. */
    val extraKeywords: List<String> = emptyList(),
    /** The user wants to be asked before any cloud call. */
    val askBeforeCloud: Boolean = false,
    /** The user has just agreed to this one cloud call. Never overrides cloudEscalationEnabled == false. */
    val userConfirmed: Boolean = false,
    /** Words the user chose to hide. Always masked on cloud-capable paths. */
    val extraNames: List<String> = emptyList(),
    /** Pause before the single on-device retry (TS default 300 ms). Tests pass 0. */
    val onDeviceRetryDelayMs: Long = 300,
    /** Give up on an on-device call after this long. */
    val onDeviceTimeoutMs: Long = DEFAULT_ON_DEVICE_TIMEOUT_MS,
    /** After an on-device timeout, go on to the masked hybrid/cloud verdict (still gated). */
    val cloudAfterTimeout: Boolean = false,
    /** Clock injection for tests, in ms. */
    val now: (() -> Double)? = null,
    /**
     * Task 9.2b: let the learned first check turn a stage-0 (source RULES) "safe" into "suspicious". null = LEARNED_SHIPS,
     * the ship-gate result recorded in model.json (currently false: information only). Never makes "scam".
     */
    val learnedBlend: Boolean? = null,
    /** Language the cloud second opinion writes in (the UI language). */
    val replyLang: UiLang = UiLang.EN,
)
