package com.scamshield.app.check

import com.scamshield.app.family.ScamCaught
import com.scamshield.app.family.alertSiteFor
import com.scamshield.app.history.CheckOrigin
import com.scamshield.app.history.HistoryInput
import com.scamshield.app.history.HistorySink
import com.scamshield.app.history.buildRecord
import com.scamshield.core.CheckOptions
import com.scamshield.core.PROMPT_VERSION
import com.scamshield.core.screenshotStamp
import java.util.UUID
import com.scamshield.core.CheckResult
import com.scamshield.core.CheckOutput
import com.scamshield.core.CloudDisabled
import com.scamshield.core.DEFAULT_ON_DEVICE_TIMEOUT_MS
import com.scamshield.core.ModelAdapters
import com.scamshield.core.PrivacyViolation
import com.scamshield.core.Redaction
import com.scamshield.core.RulesReason
import com.scamshield.core.Source
import com.scamshield.core.analyzeHeuristics
import com.scamshield.core.checkMessage
import com.scamshield.core.detectNames
import com.scamshield.core.maskText
import com.scamshield.core.mergeNames
import com.scamshield.core.modelCanChangeVerdict
import com.scamshield.core.residualNameRisk
import com.scamshield.core.rulesOnlyVerdict
import com.scamshield.core.secondOpinion
import com.scamshield.core.shouldEscalate
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** "Ask before sending to the cloud", persisted (DataStore in the app). Null = never set by the user. */
interface SettingsStore {
    val askBeforeCloud: Flow<Boolean?>
    suspend fun setAskBeforeCloud(value: Boolean)
}

/** What the phone can do right now. */
interface DeviceEnvironment {
    suspend fun nanoStatus(): NanoStatus
    val online: StateFlow<Boolean>
}

/** Remote Config values for the check pipeline (defaults = remoteconfig.template.json; see remote/RemoteValues.kt). */
data class CheckConfig(
    val escalationThreshold: Double = 0.6,
    val cloudEnabled: Boolean = true,
    val extraKeywords: List<String> = emptyList(),
    val onDeviceTimeoutMs: Long = DEFAULT_ON_DEVICE_TIMEOUT_MS,
)

private const val TAG = "ScamShield.Check"

/**
 * The check screen's state machine: stage-0 quick look at once, then the model's answer; the consent sheet before
 * any cloud call when the user wants to be asked; the masked "Explain in detail" second opinion.
 * Pure Kotlin (no android.*), so it is unit-tested with fake adapters. The ViewModel only hosts it.
 *
 * PRIVACY: this class never sends anything itself. Core decides what goes where (raw text only to runOnDevice,
 * maskText output to runHybrid/runCloud). The consent sheet shows core's own maskText output with the same
 * inputs core uses, so the preview is exactly what would leave the phone. Unmasking happens in core, on the phone.
 */
class CheckController(
    adapters: ModelAdapters,
    private val env: DeviceEnvironment,
    private val settings: SettingsStore,
    private val scope: CoroutineScope,
    private val clock: () -> Long = { System.currentTimeMillis() },
    config: CheckConfig = CheckConfig(),
    fakeCloudNote: String? = null,
    /** History on this phone (masked rows only). Null = not kept (tests, previews). */
    private val history: HistorySink? = null,
    /** Cloud model name (Remote Config cloud_model_fast), shown in History / Under the hood. */
    private val cloudModel: () -> String = { "gemini-3.5-flash-lite" },
    private val newId: () -> String = { UUID.randomUUID().toString() },
    /**
     * A scam was caught (any origin): the family circle builds its MASKED alert from this on the phone (core
     * buildFamilyAlert). Called for every finished scam answer; the sender dedupes by message hash.
     */
    private val onScamCaught: ((ScamCaught) -> Unit)? = null,
) {
    /** Remote Config can change this while the app runs (applyConfig). */
    @Volatile private var config: CheckConfig = config

    private val _state = MutableStateFlow(CheckUiState(fakeCloudNote = fakeCloudNote, cloudEnabled = config.cloudEnabled))
    val state: StateFlow<CheckUiState> = _state.asStateFlow()

    private val tracked = TrackedAdapters(adapters, onStage = { stage ->
        if (stage != Stage.SECOND_OPINION) _state.update { if (it.phase == Phase.CHECKING) it.copy(stage = stage) else it }
    })

    private var storedAsk: Boolean? = null
    private var checkId = 0
    private var checkJob: Job? = null
    private var opinionId = 0
    private var opinionJob: Job? = null
    /** The masked text the user already agreed to send for this check (no second sheet for the same text). */
    private var approvedMasked: String? = null
    /** The History row of the current check: a re-run after consent or a second opinion updates the same row. */
    private var recordId: String? = null
    private var recordCreatedAt = 0L
    /** The row a background SMS / notification warning already wrote; the opened check updates it. */
    private var presetRecordId: String? = null

    init {
        refreshNano()
        scope.launch { settings.askBeforeCloud.collect { storedAsk = it; recomputeAsk() } }
        scope.launch { env.online.collect { o -> _state.update { it.copy(online = o) } } }
    }

    /** Ask the phone again (after a Gemini Nano download, or when the app comes back). */
    fun refreshNano() {
        scope.launch {
            val s = env.nanoStatus()
            _state.update { it.copy(nano = s) }
            recomputeAsk()
        }
    }

    /** Default ON when Nano isn't available (every check would need the cloud); the user's choice wins once made. */
    private fun recomputeAsk() = _state.update { it.copy(askBeforeCloud = storedAsk ?: (it.nano != NanoStatus.AVAILABLE)) }

    fun setAskBeforeCloud(value: Boolean) {
        storedAsk = value
        recomputeAsk()
        scope.launch { settings.setAskBeforeCloud(value) }
    }

    fun setFakeCloudNote(note: String?) = _state.update { it.copy(fakeCloudNote = note) }

    /** New Remote Config values (escalation threshold, cloud switch, extra keywords): used from the next check on. */
    fun applyConfig(c: CheckConfig) {
        config = c
        _state.update { it.copy(cloudEnabled = c.cloudEnabled) }
    }

    /** Remote Config community_enabled (report buttons). */
    fun setCommunityEnabled(on: Boolean) = _state.update { it.copy(communityEnabled = on) }

    val currentConfig: CheckConfig get() = config

    fun setText(text: String) =_state.update { if (it.phase == Phase.EDITING) it.copy(text = text) else it }

    /**
     * Text shared into the app (ACTION_SEND), or a warned SMS / sample opened from its notification: check it straight
     * away. With "Ask before sending" on, this shows the quick verdict; the cloud waits for the user's tap.
     */
    fun checkShared(text: String, origin: CheckOrigin = CheckOrigin.SHARED, recordId: String? = null) {
        checkAnother()
        setText(text.take(Copy.MAX_CHARS * 2))
        _state.update { it.copy(origin = origin) }
        presetRecordId = recordId
        check()
    }

    /**
     * Words read from a screenshot on the phone (no Gemini Nano): shown in the box so the user can correct them,
     * then checked like any message when they tap Check. Payment screenshots get the "Check first" floor.
     */
    fun useScreenshotText(text: String) {
        checkAnother()
        _state.update { it.copy(text = text.take(Copy.MAX_CHARS * 2), fromScreenshot = true, origin = CheckOrigin.SCREENSHOT) }
    }

    /** A calm one-line note above the message box (for example a share we can't check). Cleared by the next check. */
    fun showNotice(text: String?) = _state.update { it.copy(notice = text) }

    /** Words from a payment screenshot: never a green stamp (see paymentScreenshotFloor). */
    private fun floor(text: String, r: CheckResult): Pair<CheckResult, PaymentShot?> =
        if (_state.value.fromScreenshot) paymentScreenshotFloor(text, r) else r to null

    fun check() {
        val s = _state.value
        if (!s.canCheck || s.phase != Phase.EDITING) return
        // A new check gets a new History row (or updates the background warning's row it was opened from).
        recordId = presetRecordId
        // An opened warning updates its background row: give it the time it was opened (was 0 = "1 Jan 1970").
        if (presetRecordId != null) recordCreatedAt = clock()
        presetRecordId = null
        run(s.text.trim(), confirmed = false)
    }

    private fun options(confirmed: Boolean, s: CheckUiState = _state.value) = CheckOptions(
        escalationThreshold = config.escalationThreshold,
        cloudEscalationEnabled = config.cloudEnabled,
        extraKeywords = config.extraKeywords,
        // Offline: never try the cloud (rules-only with the offline reason).
        askBeforeCloud = s.askBeforeCloud || !s.online,
        userConfirmed = confirmed && s.online,
        extraNames = s.hidden,
        onDeviceTimeoutMs = config.onDeviceTimeoutMs,
    )

    private fun run(text: String, confirmed: Boolean) {
        val id = ++checkId
        checkJob?.cancel()
        cancelOpinion()
        tracked.reset()
        val h = analyzeHeuristics(text, config.extraKeywords)
        val needsModel = h.needsModel && modelCanChangeVerdict(h)
        val opts = options(confirmed)
        val s0 = _state.value
        val cloudNext = s0.online && config.cloudEnabled && (!opts.askBeforeCloud || opts.userConfirmed)
        _state.update {
            it.copy(
                text = text, phase = Phase.CHECKING, quick = if (needsModel) floor(text, rulesOnlyVerdict(h, 0)).first else null, result = null,
                payment = null, notice = null,
                quickReason = null, error = null, consent = null, screen = Screen.CHECK, opinion = OpinionUi.Idle, autoOpinion = false,
                stage = when {
                    !needsModel -> null
                    it.nano == NanoStatus.AVAILABLE -> Stage.ON_DEVICE
                    cloudNext -> Stage.CLOUD_VERDICT
                    else -> null
                },
                startedAtMs = clock(),
            )
        }
        checkJob = scope.launch {
            val out = try {
                checkMessage(text, tracked, opts)
            } catch (e: CancellationException) {
                throw e
            } catch (e: PrivacyViolation) {
                ErrorLog.w(TAG, "Check refused: masking failed", e)
                if (id == checkId) _state.update { it.copy(phase = Phase.ERROR, error = CheckError.PRIVACY, stage = null) }
                return@launch
            } catch (e: Exception) {
                ErrorLog.w(TAG, "Check failed", e)
                if (id == checkId) _state.update { it.copy(phase = Phase.ERROR, error = CheckError.GENERIC, stage = null) }
                return@launch
            }
            if (id == checkId) finish(text, out, opts)
        }
    }

    private fun finish(text: String, out: CheckOutput, opts: CheckOptions) {
        val (r, payment) = floor(text, out.result)
        val s = _state.value
        val names = mergeNames(out.names, s.hidden)
        if (r.source != Source.RULES) {
            if (r.sentToCloud != null && opts.userConfirmed) approvedMasked = r.sentToCloud
            _state.update { it.copy(phase = Phase.RESULT, result = r, quickReason = null, names = names, stage = null, payment = payment) }
            saveHistory()
            notifyScam()
            if (shouldEscalate(r, opts) && s.online) startOpinion(confirmed = false, auto = true)
            return
        }
        val reason = when (r.reason) {
            null, RulesReason.ORDINARY -> null
            RulesReason.CLOUD_NOT_ALLOWED -> if (!s.online) QuickReason.OFFLINE else QuickReason.ASK_FIRST
            RulesReason.ON_DEVICE_UNAVAILABLE -> QuickReason.CLOUD_DISABLED
            RulesReason.MODEL_TIMEOUT -> QuickReason.TIMEOUT
            RulesReason.MODEL_ERROR -> when (tracked.lastCloudError?.let(::classifyCloudError)) {
                CloudFailure.DAILY_LIMIT -> QuickReason.CLOUD_LIMIT
                CloudFailure.BUSY -> QuickReason.CLOUD_BUSY
                CloudFailure.OTHER -> QuickReason.CLOUD_ERROR
                null -> if (tracked.hybridCalls > 0) QuickReason.CLOUD_ERROR else QuickReason.DEVICE_ERROR
            }
        }
        // Ask first (QA7-P1-04, as on the web): the quick verdict comes first, never the sheet. The sheet opens only from
        // "Check with Gemini in the cloud (masked)" (askCloud), with exactly what core would send.
        _state.update { it.copy(phase = Phase.RESULT, result = r, quickReason = reason, names = names, stage = null, consent = null, payment = payment) }
        saveHistory()
        notifyScam()
    }

    /**
     * Keep this check in History (masked only; see buildRecord). Called for every finished answer: model result,
     * quick check, "Stop waiting", "Show the quick check" and a second opinion. Never blocks or breaks the check.
     */
    private fun saveHistory() {
        val sink = history ?: return
        val s = _state.value
        val r = s.result ?: return
        val id = recordId ?: newId().also { recordId = it; recordCreatedAt = clock() }
        val record = try {
            buildRecord(
                HistoryInput(
                    id = id, createdAt = recordCreatedAt, origin = s.origin, text = s.text, result = r, names = s.names, hidden = s.hidden,
                    quickReason = s.quickReason, calls = tracked.calls, opinion = (s.opinion as? OpinionUi.Ready)?.opinion, nano = s.nano,
                    cloudModel = cloudModel(), promptVersion = PROMPT_VERSION, stampSmall = s.payment?.let { screenshotStamp(it.edit).small },
                ),
            )
        } catch (e: Exception) {
            ErrorLog.w(TAG, "History row not built", e)
            return
        }
        sink.save(record)
    }

    /** Hand a caught scam to the family circle (it masks, throttles and sends; paused / not linked = nothing). */
    private fun notifyScam() {
        val hook = onScamCaught ?: return
        val s = _state.value
        val r = s.result ?: return
        if (r.verdict != com.scamshield.core.Verdict.SCAM) return
        // A sample message (7g2) is invented: never a family alert.
        if (s.origin == CheckOrigin.SAMPLE) return
        try {
            hook(ScamCaught(s.text, r.verdict, r.category, r.source, s.names, alertSiteFor(s.origin), s.origin))
        } catch (e: Exception) {
            ErrorLog.w(TAG, "Family alert hook failed", e)
        }
    }

    /** Preview for the stage-1 masked check: core calls maskText(message, detectNames(message), extraNames). */
    private fun checkConsent(text: String, hidden: List<String>): ConsentRequest {
        val masked = maskText(text, detectNames(text), hidden).masked
        return ConsentRequest(ConsentPurpose.CHECK, masked, (residualNameRisk(masked) + hidden).distinct())
    }

    /** Preview for the second opinion: core calls maskText(message, names, extraNames). */
    private fun opinionPreview(s: CheckUiState): Redaction = maskText(s.text, s.names, s.hidden)

    private fun explainConsent(s: CheckUiState): ConsentRequest {
        val masked = opinionPreview(s).masked
        return ConsentRequest(ConsentPurpose.EXPLAIN, masked, (residualNameRisk(masked) + s.hidden).distinct())
    }

    /** "Check with Gemini in the cloud (masked)" on a quick-check-only result. */
    fun askCloud() {
        val s = _state.value
        if (s.phase != Phase.RESULT || !s.online || !s.cloudEnabled) return
        val preview = checkConsent(s.text, s.hidden)
        if (s.askBeforeCloud && preview.masked != approvedMasked) _state.update { it.copy(consent = preview) }
        else run(s.text, confirmed = true)
    }

    /** "Send the masked copy": the tap is the user's consent for exactly the text shown. */
    fun confirmConsent() {
        val c = _state.value.consent ?: return
        approvedMasked = c.masked
        _state.update { it.copy(consent = null) }
        when (c.purpose) {
            ConsentPurpose.CHECK -> run(_state.value.text, confirmed = true)
            ConsentPurpose.EXPLAIN -> startOpinion(confirmed = true)
        }
    }

    /** "Don't send": nothing leaves the phone; the quick check (or the first result) stays. */
    fun declineConsent() = _state.update { it.copy(consent = null) }

    /** Hide (or un-hide) a word the detector may have missed. Re-masks the preview. */
    fun toggleHide(word: String) {
        val s = _state.value
        val c = s.consent ?: return
        val hidden = if (word in s.hidden) s.hidden - word else s.hidden + word
        val next = s.copy(hidden = hidden, names = if (word in s.hidden) s.names - word else s.names)
        val consent = when (c.purpose) {
            ConsentPurpose.CHECK -> checkConsent(s.text, hidden)
            ConsentPurpose.EXPLAIN -> explainConsent(next)
        }
        _state.update { next.copy(consent = consent.copy(residual = (c.residual + consent.residual).distinct())) }
    }

    /** Keep the quick look as the answer; the model call is cancelled. */
    fun stopWaiting() {
        val s = _state.value
        if (s.phase != Phase.CHECKING || s.quick == null) return
        checkId++
        checkJob?.cancel()
        _state.update { it.copy(phase = Phase.RESULT, result = it.quick, quickReason = QuickReason.STOPPED, stage = null, payment = it.quick?.let { q -> floor(it.text, q).second }) }
        saveHistory()
        notifyScam()
    }

    fun retry() {
        val s = _state.value
        if (s.phase == Phase.ERROR) run(s.text, confirmed = false)
    }

    /** From an error: the rules-only verdict, nothing sent. */
    fun showQuickCheck() {
        val s = _state.value
        if (s.phase != Phase.ERROR) return
        val (r, payment) = floor(s.text, rulesOnlyVerdict(analyzeHeuristics(s.text, config.extraKeywords), 0))
        _state.update { it.copy(phase = Phase.RESULT, result = r, quickReason = QuickReason.STOPPED, error = null, payment = payment) }
        saveHistory()
        notifyScam()
    }

    fun checkAnother() {
        checkId++
        checkJob?.cancel()
        cancelOpinion()
        approvedMasked = null
        recordId = null
        _state.update {
            it.copy(
                text = "", phase = Phase.EDITING, quick = null, result = null, quickReason = null, names = emptyList(), hidden = emptyList(),
                stage = null, error = null, consent = null, screen = Screen.CHECK, opinion = OpinionUi.Idle, autoOpinion = false,
                fromScreenshot = false, payment = null, notice = null, origin = CheckOrigin.TYPED,
            )
        }
    }

    // ---- Explain in detail (stage 2, ONLY_IN_CLOUD, masked) ----

    fun explain() {
        val s = _state.value
        if (s.result == null || s.phase != Phase.RESULT) return
        _state.update { it.copy(screen = Screen.EXPLAIN) }
        when (s.opinion) {
            is OpinionUi.Ready, is OpinionUi.Loading -> Unit
            else -> startOpinion(confirmed = false)
        }
    }

    fun retryOpinion() = startOpinion(confirmed = false)

    fun back() = _state.update { it.copy(screen = Screen.CHECK, consent = if (it.consent?.purpose == ConsentPurpose.EXPLAIN) null else it.consent) }

    private fun cancelOpinion() {
        opinionId++
        opinionJob?.cancel()
    }

    private fun startOpinion(confirmed: Boolean, auto: Boolean = false) {
        val s = _state.value
        val first = s.result ?: return
        val preview = opinionPreview(s)
        if (!s.cloudEnabled) return _state.update { it.copy(opinion = OpinionUi.Failed(OpinionError.DISABLED, preview)) }
        if (!s.online) return _state.update { it.copy(opinion = OpinionUi.Failed(OpinionError.OFFLINE, preview)) }
        if (!auto && s.askBeforeCloud && !confirmed && preview.masked != approvedMasked) {
            _state.update { it.copy(consent = explainConsent(s), opinion = OpinionUi.Idle) }
            return
        }
        if (confirmed) approvedMasked = preview.masked
        val id = ++opinionId
        _state.update { it.copy(opinion = OpinionUi.Loading(clock(), preview), autoOpinion = auto) }
        // The gate was checked above (consent, Remote Config, online); core re-checks it with userConfirmed.
        val opts = options(confirmed = true, s).copy(askBeforeCloud = s.askBeforeCloud, userConfirmed = true, replyLang = com.scamshield.app.i18n.AppLang.current)
        opinionJob = scope.launch {
            val next: OpinionUi = try {
                val op = secondOpinion(s.text, first, s.names, tracked, opts)
                OpinionUi.Ready(op, preview)
            } catch (e: CancellationException) {
                throw e
            } catch (e: PrivacyViolation) {
                ErrorLog.w(TAG, "Second opinion refused: masking failed", e)
                OpinionUi.Failed(OpinionError.PRIVACY, null)
            } catch (e: CloudDisabled) {
                ErrorLog.w(TAG, "Second opinion: cloud disabled", e)
                OpinionUi.Failed(OpinionError.DISABLED, preview)
            } catch (e: Exception) {
                ErrorLog.w(TAG, "Second opinion failed", e)
                OpinionUi.Failed(
                    when (classifyCloudError(e)) {
                        CloudFailure.DAILY_LIMIT -> OpinionError.LIMIT
                        CloudFailure.BUSY -> OpinionError.BUSY
                        CloudFailure.OTHER -> OpinionError.CLOUD
                    },
                    preview,
                )
            }
            if (id == opinionId) {
                _state.update { it.copy(opinion = next) }
                if (next is OpinionUi.Ready) saveHistory()
            }
        }
    }
}
