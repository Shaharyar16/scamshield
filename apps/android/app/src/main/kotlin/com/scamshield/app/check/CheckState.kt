package com.scamshield.app.check

import com.scamshield.app.history.CheckOrigin
import com.scamshield.core.CheckResult
import com.scamshield.core.Redaction
import com.scamshield.core.SecondOpinion

/** Gemini Nano on this phone (onDeviceExtension.checkStatus(), plus "still asking"). */
enum class NanoStatus { CHECKING, AVAILABLE, DOWNLOADABLE, DOWNLOADING, UNAVAILABLE }

enum class Phase { EDITING, CHECKING, RESULT, ERROR }

enum class Screen { CHECK, EXPLAIN }

/** Why a result is the quick check only (rules), when a model should have read it. */
enum class QuickReason { OFFLINE, ASK_FIRST, CLOUD_LIMIT, CLOUD_BUSY, CLOUD_DISABLED, TIMEOUT, CLOUD_ERROR, DEVICE_ERROR, STOPPED }

enum class CheckError { PRIVACY, GENERIC }

enum class ConsentPurpose { CHECK, EXPLAIN }

/** The sheet shown before any cloud call when "Ask before sending to the cloud" is on. Tapping Send is consent. */
data class ConsentRequest(
    val purpose: ConsentPurpose,
    /** Exactly what would leave the phone (core's maskText with the same inputs core will use). */
    val masked: String,
    /** Capitalised words left in the masked text that may be missed names (core residualNameRisk). */
    val residual: List<String>,
)

enum class OpinionError { OFFLINE, DISABLED, PRIVACY, LIMIT, BUSY, CLOUD }

sealed interface OpinionUi {
    /** Not asked yet (for example, the consent sheet was declined). */
    data object Idle : OpinionUi
    data class Loading(val startedAtMs: Long, val preview: Redaction) : OpinionUi
    data class Ready(val opinion: SecondOpinion, val redaction: Redaction) : OpinionUi
    data class Failed(val error: OpinionError, val preview: Redaction?) : OpinionUi
}

data class CheckUiState(
    val text: String = "",
    val phase: Phase = Phase.EDITING,
    /** Stage-0 quick look, shown instantly while a model reads the message (null for ordinary chat). */
    val quick: CheckResult? = null,
    /** The final result (model, or the rules-only fallback). */
    val result: CheckResult? = null,
    /** Set when [result] is the quick check only although a model should have read it. */
    val quickReason: QuickReason? = null,
    /** Names found on the phone, kept for masking the second opinion. Never sent. */
    val names: List<String> = emptyList(),
    /** Words the user chose to hide in the consent sheet. */
    val hidden: List<String> = emptyList(),
    val stage: Stage? = null,
    val startedAtMs: Long = 0,
    val error: CheckError? = null,
    val consent: ConsentRequest? = null,
    val nano: NanoStatus = NanoStatus.CHECKING,
    val online: Boolean = true,
    /** Effective setting: stored value, or ON by default when Nano isn't available. */
    val askBeforeCloud: Boolean = true,
    /** Remote Config cloud_escalation_enabled (master switch for cloud calls). */
    val cloudEnabled: Boolean = true,
    val screen: Screen = Screen.CHECK,
    val opinion: OpinionUi = OpinionUi.Idle,
    /** The second opinion started automatically (shouldEscalate). */
    val autoOpinion: Boolean = false,
    /** Debug builds only: cloud answers are simulated (no quota spent). Null in release. */
    val fakeCloudNote: String? = null,
    /** The text was read from a screenshot on the phone (thumbnail and "never sent" line on the screen). */
    val fromScreenshot: Boolean = false,
    /** Set when the result is for words from a payment screenshot (amber "Check first" with this second line). */
    val payment: PaymentShot? = null,
    /** One calm line above the message box (for example "we can't check that kind of file"). */
    val notice: String? = null,
    /** Where the message came from (kept in History). */
    val origin: CheckOrigin = CheckOrigin.TYPED,
    /** Remote Config community_enabled: report buttons are hidden when the board is off. */
    val communityEnabled: Boolean = true,
) {
    val tooLong: Boolean get() = text.length > Copy.MAX_CHARS
    val canCheck: Boolean get() = text.isNotBlank() && !tooLong && phase != Phase.CHECKING
}
