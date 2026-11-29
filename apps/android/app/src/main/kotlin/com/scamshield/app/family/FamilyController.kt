package com.scamshield.app.family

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
    const val TITLE = "Family circle"
    const val ROW_BODY_OFF = "Not linked. Let a family member see a masked alert when ScamShield catches a scam on this phone."
    const val JOIN_TITLE = "Join a family circle"
    const val JOIN_BODY = "Type the code your family member gave you."
    const val CODE_LABEL = "Code"
    const val CODE_PLACEHOLDER = "K7Q-4MP"
    const val CONTINUE = "Continue"
    const val NOT_NOW = "Not now"
    const val CONSENT_BODY = "When ScamShield catches a scam on this phone, your family will see:"
    val CONSENT_LIST = listOf("The type of scam", "A short snippet with names and numbers hidden", "The time", "This phone’s name")
    const val CONSENT_NEVER = "They will never see your chats, your contacts or messages that aren’t scams."
    const val EXAMPLE_HEAD = "Ammi’s phone flagged a fake prize message at 10:42"
    const val EXAMPLE_SNIPPET = "Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai…"
    const val LABEL_FIELD = "What should your family call this phone?"
    const val LABEL_PLACEHOLDER = "For example, Ammi’s phone"
    const val JOIN = "Join and send alerts"
    const val ALERTS_SWITCH = "Send a masked alert to my family when ScamShield catches a scam"
    const val ALERTS_ON_HINT = "Only the type of scam, a masked snippet, the time and this phone’s name."
    const val ALERTS_PAUSED_HINT = "Paused. Nothing is sent while this is off."
    const val LEAVE = "Leave family circle"
    const val LEAVE_YES = "Leave"
    const val LEAVE_NO = "Stay"
    fun joinedTitle(name: String) = "You’re in the $name circle"
    fun joinedBody(name: String) = "This phone is now in the $name circle."
    fun leaveTitle(name: String) = "Leave ${name.ifBlank { "this family circle" }}?"
    const val LEAVE_BODY = "Your family will stop getting alerts from this phone."

    fun error(e: FamilyError): String = when (e) {
        FamilyError.BAD_CODE, FamilyError.EXPIRED, FamilyError.DENIED -> "That code didn’t work. Check it with your family member, or ask them for a new one."
        FamilyError.OFFLINE -> "You’re offline. Try again when you’re back online."
        FamilyError.BAD_LABEL -> "Use up to 30 letters for the phone’s name, without long numbers or an email address."
        FamilyError.NOT_MEMBER, FamilyError.ERROR -> "Something went wrong. Please try again."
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
