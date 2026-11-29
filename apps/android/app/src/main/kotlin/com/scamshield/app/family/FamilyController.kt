package com.scamshield.app.family

import com.scamshield.app.i18n.L
import com.scamshield.app.i18n.tr
import com.scamshield.core.isValidDeviceLabel
import com.scamshield.core.normalizeJoinCode
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class FamilyStage { CODE, CONSENT, JOINED }

data class FamilyUi(
    val stage: FamilyStage = FamilyStage.CODE,
    val code: String = "",
    val label: String = "",
    val familyName: String = "",
    val busy: Boolean = false,
    val error: FamilyError? = null,
    val confirmLeave: Boolean = false,
    val alertsEnabled: Boolean = true,
    /** "This phone is now in the {name} circle." right after joining. */
    val justJoined: Boolean = false,
)

/** Same words as the extension's "Join a family circle" (laptop -> phone). */
object FamilyCopy {
    val TITLE: String get() = tr("family.title")
    val ROW_BODY_OFF: String get() = tr("family.rowBodyOff")
    val JOIN_TITLE: String get() = tr("family.joinTitle")
    val JOIN_BODY: String get() = tr("family.joinBody")
    val CODE_LABEL: String get() = tr("family.codeLabel")
    const val CODE_PLACEHOLDER = "K7Q-4MP"
    val CONTINUE: String get() = tr("family.continue")
    val NOT_NOW: String get() = tr("family.notNow")
    val CONSENT_BODY: String get() = tr("family.consentBody")
    val CONSENT_LIST: List<String> get() = listOf(tr("family.consent1"), tr("family.consent2"), tr("family.consent3"), tr("family.consent4"))
    val CONSENT_NEVER: String get() = tr("family.consentNever")
    /** "Ammi’s phone flagged a fake prize message at 10:42", built by core alertHeadline in the UI language. */
    val EXAMPLE_HEAD: String get() = L.alertHeadline(tr("family.exampleLabel"), com.scamshield.core.ScamCategory.FAKE_PRIZE, com.scamshield.core.AlertAction.FLAGGED, tr("family.exampleTime"))
    const val EXAMPLE_SNIPPET = "Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai…"
    val LABEL_FIELD: String get() = tr("family.labelField")
    val LABEL_PLACEHOLDER: String get() = tr("family.labelPlaceholder")
    val JOIN: String get() = tr("family.join")
    val ALERTS_SWITCH: String get() = tr("family.alertsSwitch")
    val ALERTS_ON_HINT: String get() = tr("family.alertsOnHint")
    val ALERTS_PAUSED_HINT: String get() = tr("family.alertsPausedHint")
    val LEAVE: String get() = tr("family.leave")
    val LEAVE_YES: String get() = tr("family.leaveYes")
    val LEAVE_NO: String get() = tr("family.leaveNo")
    fun joinedTitle(name: String) = tr("family.joinedTitle", "name" to name)
    fun joinedBody(name: String) = tr("family.joinedBody", "name" to name)
    fun leaveTitle(name: String) = tr("family.leaveTitle", "name" to name.ifBlank { tr("family.leaveThis") })
    val LEAVE_BODY: String get() = tr("family.leaveBody")

    fun error(e: FamilyError): String = when (e) {
        FamilyError.BAD_CODE, FamilyError.EXPIRED, FamilyError.DENIED -> tr("family.errCode")
        FamilyError.OFFLINE -> tr("family.errOffline")
        FamilyError.BAD_LABEL -> tr("family.errLabel")
        FamilyError.NOT_MEMBER, FamilyError.ERROR -> tr("family.errOther")
    }
}

/** The protected phone's join / pause / leave flow. Pure; the Firestore side is [FamilyBackend]. */
class FamilyController(
    private val store: FamilyStore,
    private val backend: FamilyBackend,
    private val scope: CoroutineScope,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    private val _ui = MutableStateFlow(fromStore())
    val ui: StateFlow<FamilyUi> = _ui.asStateFlow()
    private var pending: LookupResult.Found? = null

    private fun fromStore(): FamilyUi = store.state()?.let { FamilyUi(stage = FamilyStage.JOINED, familyName = it.familyName, label = it.deviceLabel, alertsEnabled = it.alertsEnabled) } ?: FamilyUi()

    fun setCode(v: String) = _ui.update { it.copy(code = v.take(8), error = null) }
    fun setLabel(v: String) = _ui.update { it.copy(label = v.take(30), error = null) }

    /** "Continue": look the code up (an exact get; codes can't be listed). */
    fun continueWithCode() {
        val s = _ui.value
        if (s.busy) return
        if (normalizeJoinCode(s.code) == null) return _ui.update { it.copy(error = FamilyError.BAD_CODE) }
        _ui.update { it.copy(busy = true, error = null) }
        scope.launch {
            when (val r = runCatching { backend.lookup(s.code) }.getOrElse { LookupResult.Failed(FamilyError.ERROR) }) {
                is LookupResult.Found -> { pending = r; _ui.update { it.copy(busy = false, stage = FamilyStage.CONSENT, familyName = r.familyName) } }
                is LookupResult.Failed -> _ui.update { it.copy(busy = false, error = r.error) }
            }
        }
    }

    /** "Join and send alerts": the tap is the consent. */
    fun join() {
        val s = _ui.value
        val found = pending ?: return
        if (s.busy) return
        val label = s.label.trim()
        if (!isValidDeviceLabel(label)) return _ui.update { it.copy(error = FamilyError.BAD_LABEL) }
        _ui.update { it.copy(busy = true, error = null) }
        scope.launch {
            val err = runCatching { backend.join(found.familyId, found.code, label) }.getOrElse { FamilyError.ERROR }
            if (err != null) return@launch _ui.update { it.copy(busy = false, error = err) }
            store.setState(FamilyState(found.familyId, found.familyName, label, clock(), alertsEnabled = true))
            pending = null
            _ui.value = FamilyUi(stage = FamilyStage.JOINED, familyName = found.familyName, label = label, alertsEnabled = true, justJoined = true)
        }
    }

    /** "Not now" on the consent screen: back to the code, nothing joined. */
    fun notNow() {
        pending = null
        _ui.update { FamilyUi(code = it.code) }
    }

    /** Pause / resume. Paused = nothing is sent (no queueing). */
    fun setAlerts(on: Boolean) {
        val f = store.state() ?: return
        store.setState(f.copy(alertsEnabled = on))
        _ui.update { it.copy(alertsEnabled = on, justJoined = false) }
    }

    fun askLeave() = _ui.update { it.copy(confirmLeave = true) }
    fun cancelLeave() = _ui.update { it.copy(confirmLeave = false) }

    /** "Leave": remove this uid and its label (rules: isSelfLeave), then forget the circle on this phone. */
    fun leave() {
        val f = store.state() ?: return _ui.update { FamilyUi() }
        if (_ui.value.busy) return
        _ui.update { it.copy(busy = true, error = null) }
        scope.launch {
            val err = runCatching { backend.leave(f.familyId) }.getOrElse { FamilyError.ERROR }
            if (err != null && err != FamilyError.NOT_MEMBER) return@launch _ui.update { it.copy(busy = false, error = err, confirmLeave = false) }
            store.setState(null)
            store.setLog(emptyList())
            _ui.value = FamilyUi()
        }
    }
}
