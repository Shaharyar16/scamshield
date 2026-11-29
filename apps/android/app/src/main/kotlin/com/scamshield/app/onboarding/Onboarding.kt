package com.scamshield.app.onboarding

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

/** The four steps. Step 3 has two parts, one permission at a time (text messages first, if the phone has them). */
enum class OnbStep(val number: Int) { WHAT(1), NANO(2), SMS(3), NOTIF(3), DONE(4) }

const val ONB_STEP_COUNT = 4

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
)

class OnboardingController(
    private val store: OnboardingStore,
    private val scope: CoroutineScope,
    /** Whether the phone can receive text messages; without it the SMS part is skipped. */
    private val hasTelephony: () -> Boolean = { true },
) {
    private val _ui = MutableStateFlow(OnboardingUi(loaded = false))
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
                    else -> OnboardingUi(loaded = true, visible = true, step = OnbStep.WHAT)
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
    fun openFromMore() = _ui.update { OnboardingUi(loaded = true, visible = true, step = OnbStep.WHAT, fromMore = true) }

    /** Debug helper (`--ez reset_onboarding true`): forget "done" and start again at step 1. */
    fun reset() {
        bypassed = false
        _ui.update { OnboardingUi(loaded = true, visible = true, step = OnbStep.WHAT) }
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
        OnbStep.NANO -> if (hasTelephony()) OnbStep.SMS else OnbStep.NOTIF
        OnbStep.SMS -> OnbStep.NOTIF
        OnbStep.NOTIF, OnbStep.DONE -> OnbStep.DONE
    }

    private fun before(s: OnbStep): OnbStep = when (s) {
        OnbStep.WHAT, OnbStep.NANO -> OnbStep.WHAT
        OnbStep.SMS -> OnbStep.NANO
        OnbStep.NOTIF -> if (hasTelephony()) OnbStep.SMS else OnbStep.NANO
        OnbStep.DONE -> OnbStep.NOTIF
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
    const val SKIP = "Skip for now"
    const val BACK = "Back"
    const val NEXT = "Next"
    const val NOT_NOW = "Not now"
    fun stepOf(n: Int) = "Step $n of $ONB_STEP_COUNT"

    const val WHAT_TITLE = "ScamShield checks your messages for scams, on this phone first."
    const val EXAMPLE = "Example"
    const val SAMPLE = "Congratulations! Your number has won Rs 50,000 in the BISP lucky draw. Send your CNIC number and the 6-digit code we just sent you before 6 PM today to claim it."
    const val WHAT_1 = "Checks messages on this phone"
    const val WHAT_1_BODY = "Gemini Nano looks at each message right here, on phones that can run it."
    const val WHAT_2 = "Hides names and numbers first"
    const val WHAT_2_BODY = "On phones without Gemini Nano, ScamShield hides names and numbers on the phone before asking Gemini in the cloud."
    const val WHAT_3 = "You stay in control"
    const val WHAT_3_BODY = "You choose what ScamShield may check, and you can see the masked copy before anything is sent."

    const val NANO_READY_TITLE = "Checks run on this phone"
    const val NANO_READY = "Gemini Nano is ready. Messages are checked on this phone and nothing is sent."
    const val NANO_GET_TITLE = "Getting your private checker ready"
    const val NANO_DOWNLOADABLE = "Your phone needs to download Gemini Nano once so messages can be checked on this phone."
    const val NANO_DOWNLOAD = "Download Gemini Nano"
    const val NANO_DOWNLOAD_HINT = "It’s a large download from Google. Wi-Fi is best."
    const val NANO_DOWNLOADING = "Your phone is downloading Gemini Nano. This happens once. You can carry on: it finishes in the background."
    const val NANO_FAILED = "The download stopped. Check your internet connection, then try again."
    const val NANO_TRY_AGAIN = "Try again"
    const val NANO_UNTIL = "Until it finishes, ScamShield hides names and numbers on this phone before asking Gemini in the cloud."
    const val NANO_NO_TITLE = "This phone can’t run Gemini Nano"
    const val NANO_NO = "ScamShield masks names and numbers on the phone first, then asks Gemini in the cloud — only when you say so."
    const val NANO_CHECKING = "Checking this phone…"

    const val SMS_TITLE = "Warn me about scam text messages"
    const val SMS_BODY = "ScamShield gives each new text message a quick check on this phone and warns you if it looks like a scam. Messages are never sent."
    const val SMS_NEXT = "Your phone will ask you to allow two things: reading new text messages and showing warnings."
    const val SMS_ALLOW = "Turn on text message warnings"
    const val SMS_ON = "Text message warnings are on."
    const val SMS_DENIED = "ScamShield can’t check your text messages without these permissions. You can allow them in your phone’s settings."
    const val SMS_OPEN_SETTINGS = "Open phone settings"

    const val NOTIF_TITLE = "Check WhatsApp and other message notifications"
    const val NOTIF_NEXT = "Your phone will open “Notification access” next. Turn on ScamShield there, then come back."
    const val NOTIF_ALLOW = "Open notification access"
    /** 7e says "turn this switch off"; onboarding has no switch, so it points to the Privacy tab. */
    const val NOTIF_OFF = "turn it off on the Privacy tab. You can also remove ScamShield from “Notification access” at any time."
    const val NOTIF_ON = "Message notification checks are on."
    const val NOTIF_MISSING = "Notification access is still off for ScamShield, so it can’t check your message notifications yet."
    const val NOTIF_CANNOT_WARN = "Notifications from ScamShield are blocked, so it can’t warn you. Allow them in your phone’s settings."

    const val DONE_TITLE = "You’re all set."
    const val DONE_BODY = "Copy or share a message into ScamShield to check it. The warnings you turned on work by themselves."
    const val DONE_LATER = "You can change any of this later on the Privacy tab."
    const val DONE_CHECK = "Check a message"
    const val ON = "On"
    const val OFF = "Off"
}
