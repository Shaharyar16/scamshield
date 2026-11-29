package com.scamshield.app.sample

// "Try it with a sample scam" (7g2): for people (and judges) without a second phone to send a scam text from.
// An invented scam goes through the SAME steps as a real incoming text (stage-0 triage, pending store, History row,
// the real "Scam warnings" notification, the full check when it is opened). The only differences: it is labelled
// "Sample message" everywhere, and it never sends a family alert or a community report.
// Pure Kotlin (no android.*), so the rotation and the routing are unit-tested.

/** One invented sample. The texts are copies of packages/core/test/fixtures/messages.json (the APK does not read the repo). */
data class SampleScam(val fixtureId: String, val text: String)

/** Rotation order: fake prize, account blocked, family emergency. All numbers are invented (0000 blocks). */
val SAMPLE_SCAMS: List<SampleScam> = listOf(
    SampleScam(
        "s01",
        "Congratulations! Your number has won Rs 50,000 in the BISP lucky draw. Send your CNIC number and the 6-digit code we just sent you before 6 PM today to claim it.",
    ),
    SampleScam(
        "s03",
        "Dear customer, your mobile wallet account will be BLOCKED in 2 hours due to incomplete biometric verification. Update now: wallet-verify-pk.top/update and enter your 4-digit PIN to keep your account active.",
    ),
    SampleScam(
        "s04",
        "Ammi, it's me Bilal. My phone fell in water, this is my new number 0321 0000917. I'm at the hospital, please send Rs 35,000 to 0110 0000 4455 urgently. Don't call, I can't talk right now.",
    ),
)

object SampleCopy {
    const val BUTTON = "Try it with a sample scam"
    const val HELPER = "Sends an invented message through the same steps as a real text, so you can see the warning."
    /** Sub-text of the private and the public (lock-screen) notification. */
    const val LABEL = "Sample message"
    /** Title prefix of both notification versions. */
    const val TITLE_PREFIX = "Sample: "
    /** Banner on the opened check (and the explain screen). */
    const val BANNER = "Sample message — not a real text"
    const val BANNER_BODY = "ScamShield made this message up to show you how a warning works. Nobody sent it to you."
    /** The one-line reason shown while Android asks for the notification permission (Android 13+). */
    const val PERMISSION_REASON = "To show you the sample warning, ScamShield needs to send notifications."
    /** After the warning was posted. */
    const val SENT = "A sample warning is in your notifications. Open it to see the full check."
}

/** Where the next sample index is kept (SharedPreferences in the app, a field in tests). */
interface SampleIndexStore {
    fun get(): Int
    fun set(value: Int)
}

/** Hands out the samples in order, wrapping around, and remembers the position across app restarts. */
class SampleRotation(private val store: SampleIndexStore, private val samples: List<SampleScam> = SAMPLE_SCAMS) {
    @Synchronized
    fun next(): SampleScam {
        val i = Math.floorMod(store.get(), samples.size)
        store.set((i + 1) % samples.size)
        return samples[i]
    }
}

/** How the sample reaches the user. */
enum class SampleRoute { ASK_PERMISSION, NOTIFY, OPEN_DIRECTLY }

/**
 * Before sending: Android 13+ without POST_NOTIFICATIONS -> ask (once per tap); notifications blocked otherwise
 * (switched off for the app, or the "Scam warnings" channel turned off) -> open the check directly.
 */
fun sampleRoute(needsPermission: Boolean, canNotify: Boolean): SampleRoute = when {
    needsPermission -> SampleRoute.ASK_PERMISSION
    canNotify -> SampleRoute.NOTIFY
    else -> SampleRoute.OPEN_DIRECTLY
}

/** Result of posting the sample warning through the SMS pipeline. */
enum class SampleResult { POSTED, NOT_WARNED, BLOCKED }

/**
 * The tap on "Try it with a sample scam", with the Android parts injected. [post] runs the sample through the SMS
 * pipeline (SmsProtection.sendSample); [openDirectly] runs the full check on the Check screen instead.
 */
class SampleSender(
    private val rotation: SampleRotation,
    private val needsPermission: () -> Boolean,
    private val canNotify: () -> Boolean,
    private val askPermission: () -> Unit,
    private val post: (String) -> SampleResult,
    private val openDirectly: (String) -> Unit,
    private val onPosted: () -> Unit,
    private val onAsking: () -> Unit = {},
) {
    fun tap() {
        when (sampleRoute(needsPermission(), canNotify())) {
            SampleRoute.ASK_PERMISSION -> { onAsking(); askPermission() }
            SampleRoute.NOTIFY -> send()
            SampleRoute.OPEN_DIRECTLY -> openDirectly(rotation.next().text)
        }
    }

    /** The system dialog answered: granted -> the notification; refused -> the check opens directly. */
    fun permissionResult(granted: Boolean) {
        if (granted && canNotify()) send() else openDirectly(rotation.next().text)
    }

    private fun send() {
        val text = rotation.next().text
        when (post(text)) {
            SampleResult.POSTED -> onPosted()
            // A sample is always a scam; if it ever were not warned, or the warning could not be shown, show the check.
            SampleResult.NOT_WARNED, SampleResult.BLOCKED -> openDirectly(text)
        }
    }
}
