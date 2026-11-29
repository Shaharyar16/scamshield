package com.scamshield.app.onboarding

import com.scamshield.app.i18n.tr
import com.scamshield.app.notif.NotifSettingUi
import com.scamshield.app.sms.SmsSettingUi
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

// First-run onboarding (Phase 7g). Pure Kotlin (no android.*): the steps, Back / Next / Skip, the deep-link bypass
// and the "done" flag. The screens are in ui/OnboardingScreen.kt. Onboarding reads no messages and calls no model.

/**
 * The four steps. Step 3 has two parts, one permission at a time (text messages first, if the phone has them).
 * The lite version (no SMS or notification access, see platform/Edition.kt) skips step 3: three steps, Done is 3.
 */
enum class OnbStep(val number: Int) { WHAT(1), NANO(2), SMS(3), NOTIF(3), DONE(4) }

const val ONB_STEP_COUNT = 4
/** Steps in the lite version (no step 3). */
const val ONB_STEP_COUNT_LITE = 3

/** Where "done" is kept (DataStore `onboarding_done` in the app; memory in tests). */
interface OnboardingStore {
    val onboardingDone: Flow<Boolean>
    suspend fun setOnboardingDone(value: Boolean)
}

data class OnboardingUi(
    /** False until the stored flag has been read (the app shows a plain paper screen meanwhile, no flash of Check). */
    val loaded: Boolean = true,
    val visible: Boolean = false,
    val step: OnbStep = OnbStep.WHAT,
    /** Opened again from More ("How ScamShield works"): Back on step 1 closes it instead of leaving the app. */
    val fromMore: Boolean = false,
    /** False in the lite version: the text-message / notification step is skipped. */
    val incomingChecks: Boolean = true,
) {
    /** How many steps the header shows ("Step 3 of 3" in the lite version). */
    val stepCount: Int get() = if (incomingChecks) ONB_STEP_COUNT else ONB_STEP_COUNT_LITE

    /** The number shown for [step] (Done is step 3 in the lite version). */
    val stepNumber: Int get() = if (!incomingChecks && step == OnbStep.DONE) ONB_STEP_COUNT_LITE else step.number
}

class OnboardingController(
    private val store: OnboardingStore,
    private val scope: CoroutineScope,
    /** Whether the phone can receive text messages; without it the SMS part is skipped. */
    private val hasTelephony: () -> Boolean = { true },
    /** False in the lite version (Edition.incomingChecks): no SMS or notification step at all. */
    private val incomingChecks: Boolean = true,
) {
    private val _ui = MutableStateFlow(OnboardingUi(loaded = false, incomingChecks = incomingChecks))
    val ui: StateFlow<OnboardingUi> = _ui.asStateFlow()

    /** A deep link (SMS warning, notification warning, share) opened the app: go straight to the check. */
    private var bypassed = false

    /** Read the stored flag once (app start). Shows step 1 on a first launch, unless a deep link came in first. */
    fun load() {
        scope.launch {
            val done = store.onboardingDone.first()
            _ui.update { cur ->
                when {
                    cur.loaded -> cur // already decided (reset, opened from More) while the read was in flight
                    done || bypassed -> cur.copy(loaded = true, visible = false)
                    else -> OnboardingUi(loaded = true, visible = true, step = OnbStep.WHAT, incomingChecks = incomingChecks)
                }
            }
        }
    }

    /**
     * A warning tap or a share: the check comes first. Onboarding hides but is NOT marked done, so the next normal
     * launch still shows it.
     */
    fun bypass() {
        bypassed = true
        _ui.update { it.copy(loaded = true, visible = false) }
    }

    /** More → "How ScamShield works". */
    fun openFromMore() = _ui.update { OnboardingUi(loaded = true, visible = true, step = OnbStep.WHAT, fromMore = true, incomingChecks = incomingChecks) }

    /** Debug helper (`--ez reset_onboarding true`): forget "done" and start again at step 1. */
    fun reset() {
        bypassed = false
        _ui.update { OnboardingUi(loaded = true, visible = true, step = OnbStep.WHAT, incomingChecks = incomingChecks) }
        scope.launch { store.setOnboardingDone(false) }
    }

    fun next() {
        val s = _ui.value
        if (!s.visible) return
        _ui.update { it.copy(step = after(s.step)) }
    }

    /** Back: the previous step; on step 1 only when opened from More (then it closes). Returns false = not handled. */
    fun back(): Boolean {
        val s = _ui.value
        if (!s.visible) return false
        if (s.step == OnbStep.WHAT) {
            if (!s.fromMore) return false
            _ui.update { it.copy(visible = false) }
            return true
        }
        _ui.update { it.copy(step = before(s.step)) }
        return true
    }

    /** "Skip for now" (any step) and "Check a message" (Done): saved as done; the app opens Check. */
    fun finish() {
        _ui.update { it.copy(loaded = true, visible = false) }
        scope.launch { store.setOnboardingDone(true) }
    }

    private fun after(s: OnbStep): OnbStep = when (s) {
        OnbStep.WHAT -> OnbStep.NANO
        OnbStep.NANO -> if (!incomingChecks) OnbStep.DONE else if (hasTelephony()) OnbStep.SMS else OnbStep.NOTIF
        OnbStep.SMS -> OnbStep.NOTIF
        OnbStep.NOTIF, OnbStep.DONE -> OnbStep.DONE
    }

    private fun before(s: OnbStep): OnbStep = when (s) {
        OnbStep.WHAT, OnbStep.NANO -> OnbStep.WHAT
        OnbStep.SMS -> OnbStep.NANO
        OnbStep.NOTIF -> if (hasTelephony()) OnbStep.SMS else OnbStep.NANO
        OnbStep.DONE -> if (incomingChecks) OnbStep.NOTIF else OnbStep.NANO
    }
}

/** What the text-message card shows after the user comes back from the phone's permission dialog. */
enum class SmsPermState { ASK, ON, DENIED }

fun smsPermState(sms: SmsSettingUi): SmsPermState = when {
    sms.on -> SmsPermState.ON
    sms.denied -> SmsPermState.DENIED
    else -> SmsPermState.ASK
}

/** What the notifications card shows after the user comes back from "Notification access". */
enum class NotifPermState { ASK, ON, ACCESS_MISSING, CANNOT_WARN }

fun notifPermState(n: NotifSettingUi): NotifPermState = when {
    n.on && n.cannotWarn -> NotifPermState.CANNOT_WARN
    n.on -> NotifPermState.ON
    n.accessMissing -> NotifPermState.ACCESS_MISSING
    else -> NotifPermState.ASK
}

/** Plain copy, same voice as the extension's welcome tab ("laptop" -> "phone"). */
object OnbCopy {
    val SKIP: String get() = tr("onb.skip")
    val BACK: String get() = tr("onb.back")
    val NEXT: String get() = tr("onb.next")
    val NOT_NOW: String get() = tr("onb.notNow")
    fun stepOf(n: Int, total: Int = ONB_STEP_COUNT) = tr("onb.stepOf", "n" to n, "total" to total)

    val WHAT_TITLE: String get() = tr("onb.whatTitle")
    val EXAMPLE: String get() = tr("onb.example")
    const val SAMPLE = "Congratulations! Your number has won Rs 50,000 in the BISP lucky draw. Send your CNIC number and the 6-digit code we just sent you before 6 PM today to claim it."
    val WHAT_1: String get() = tr("onb.what1")
    val WHAT_1_BODY: String get() = tr("onb.what1Body")
    val WHAT_2: String get() = tr("onb.what2")
    val WHAT_2_BODY: String get() = tr("onb.what2Body")
    val WHAT_3: String get() = tr("onb.what3")
    val WHAT_3_BODY: String get() = tr("onb.what3Body")

    val NANO_READY_TITLE: String get() = tr("onb.nanoReadyTitle")
    val NANO_READY: String get() = tr("onb.nanoReady")
    val NANO_GET_TITLE: String get() = tr("onb.nanoGetTitle")
    val NANO_DOWNLOADABLE: String get() = tr("onb.nanoDownloadable")
    val NANO_DOWNLOAD: String get() = tr("onb.nanoDownload")
    val NANO_DOWNLOAD_HINT: String get() = tr("onb.nanoDownloadHint")
    val NANO_DOWNLOADING: String get() = tr("onb.nanoDownloading")
    val NANO_FAILED: String get() = tr("onb.nanoFailed")
    val NANO_TRY_AGAIN: String get() = tr("onb.nanoTryAgain")
    val NANO_UNTIL: String get() = tr("onb.nanoUntil")
    val NANO_NO_TITLE: String get() = tr("onb.nanoNoTitle")
    val NANO_NO: String get() = tr("onb.nanoNo")
    val NANO_CHECKING: String get() = tr("onb.nanoChecking")

    val SMS_TITLE: String get() = tr("onb.smsTitle")
    val SMS_BODY: String get() = tr("onb.smsBody")
    val SMS_NEXT: String get() = tr("onb.smsNext")
    val SMS_ALLOW: String get() = tr("onb.smsAllow")
    val SMS_ON: String get() = tr("onb.smsOn")
    val SMS_DENIED: String get() = tr("onb.smsDenied")
    val SMS_OPEN_SETTINGS: String get() = tr("onb.smsOpenSettings")

    val NOTIF_TITLE: String get() = tr("onb.notifTitle")
    val NOTIF_NEXT: String get() = tr("onb.notifNext")
    val NOTIF_ALLOW: String get() = tr("onb.notifAllow")
    /** 7e says "turn this switch off"; onboarding has no switch, so it points to the Privacy tab. */
    val NOTIF_OFF: String get() = tr("onb.notifOff")
    val NOTIF_ON: String get() = tr("onb.notifOn")
    val NOTIF_MISSING: String get() = tr("onb.notifMissing")
    val NOTIF_CANNOT_WARN: String get() = tr("onb.notifCannotWarn")

    val DONE_TITLE: String get() = tr("onb.doneTitle")
    val DONE_BODY: String get() = tr("onb.doneBody")
    /** The lite version has no warnings to turn on. */
    val DONE_BODY_LITE: String get() = tr("onb.doneBodyLite")
    val DONE_LATER: String get() = tr("onb.doneLater")
    val DONE_CHECK: String get() = tr("onb.doneCheck")
    val ON: String get() = tr("onb.on")
    val OFF: String get() = tr("onb.off")
}
