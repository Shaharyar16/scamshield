package com.scamshield.app.notif

import com.scamshield.app.i18n.tr
import com.scamshield.app.sms.SmsWarning
import com.scamshield.app.sms.triageSms
import java.security.MessageDigest

// "Check message notifications" (7e), the pure part: which apps, which text, duplicates, and the stage-0 decision.
// No android.* here, so every rule is unit-tested on the JVM. The Android side (NotifProtection.kt) only turns a
// posted Notification into a [PostedMessage] and shows the warning.

/** Messaging apps whose new-message notifications are checked. Nothing from any other app is read. */
object MessagingApps {
    val ALLOWED: Map<String, String> = linkedMapOf(
        "com.whatsapp" to "WhatsApp",
        "com.whatsapp.w4b" to "WhatsApp Business",
        "com.google.android.apps.messaging" to "Messages",
        "com.samsung.android.messaging" to "Samsung Messages",
        "org.telegram.messenger" to "Telegram",
        "org.telegram.messenger.web" to "Telegram",
        "org.thoughtcrime.securesms" to "Signal",
        "com.facebook.orca" to "Messenger",
        "com.imo.android.imoim" to "imo",
    )

    /** Debug builds only: `adb shell cmd notification post` comes from this package, so the listener can be tested. */
    const val SHELL = "com.android.shell"

    /** The app's name for the warning's sub-text, or null when the package is not on the list. */
    fun label(packageName: String, allowShell: Boolean): String? = when {
        ALLOWED.containsKey(packageName) -> ALLOWED.getValue(packageName)
        allowShell && packageName == SHELL -> tr("warn.testNotification")
        else -> null
    }
}

/** One message line inside a MessagingStyle notification. [fromUser] = the phone's owner wrote it (a reply). */
data class StyledMessage(val text: String, val fromUser: Boolean)

/** What the listener needs from a posted notification (built from the real Notification on the phone). */
data class PostedMessage(
    val packageName: String,
    val isGroupSummary: Boolean = false,
    /** Ongoing or foreground-service notifications ("Checking for new messages…"), never a message. */
    val isOngoing: Boolean = false,
    /** MessagingStyle messages, oldest first. Empty when the app doesn't use MessagingStyle. */
    val messages: List<StyledMessage> = emptyList(),
    /** InboxStyle lines (EXTRA_TEXT_LINES), oldest first. */
    val lines: List<String> = emptyList(),
    val bigText: String? = null,
    val text: String? = null,
)

/** Same cap as text shared into the app and incoming SMS. */
const val MAX_NOTIFICATION_CHARS = 8_000

/** How many of the newest MessagingStyle messages are looked at (apps re-post the whole unread list each time). */
private const val NEWEST = 3

/**
 * The message text(s) to check, newest last. MessagingStyle first (the newest few messages from other people; the
 * user's own replies are skipped), then InboxStyle's last line, then EXTRA_BIG_TEXT, then EXTRA_TEXT.
 */
fun messageTexts(p: PostedMessage): List<String> {
    val styled = p.messages.filter { !it.fromUser }.map { it.text.trim() }.filter { it.isNotEmpty() }
    if (p.messages.isNotEmpty()) return styled.takeLast(NEWEST).map { it.take(MAX_NOTIFICATION_CHARS) }
    val single = p.lines.lastOrNull()?.trim()?.takeIf { it.isNotEmpty() }
        ?: p.bigText?.trim()?.takeIf { it.isNotEmpty() }
        ?: p.text?.trim()?.takeIf { it.isNotEmpty() }
    return listOfNotNull(single?.take(MAX_NOTIFICATION_CHARS))
}

/** Whitespace-insensitive form used only for hashing (an SMS body and the Messages notification of it can differ in spacing). */
internal fun normalizeForHash(text: String): String = text.trim().replace(Regex("\\s+"), " ")

internal fun sha256(s: String): String =
    MessageDigest.getInstance("SHA-256").digest(s.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }

/**
 * Short-lived memory of what was already checked or warned about, process-wide (the SMS receiver and the listener
 * run in the same process). Holds only SHA-256 hashes and times, never text; at most [MAX] entries for [WINDOW_MS].
 */
object RecentMessages {
    const val WINDOW_MS = 10 * 60 * 1000L
    private const val MAX = 256
    private val seen = LinkedHashMap<String, Long>()

    /** True the first time [key] is seen inside the window (and remembers it); false for a repeat. */
    @Synchronized
    fun firstTime(key: String, now: Long = System.currentTimeMillis()): Boolean {
        prune(now)
        val h = sha256(key)
        if (seen.containsKey(h)) return false
        seen[h] = now
        return true
    }

    @Synchronized
    fun contains(key: String, now: Long = System.currentTimeMillis()): Boolean {
        prune(now)
        return seen.containsKey(sha256(key))
    }

    @Synchronized
    fun clear() = seen.clear()

    private fun prune(now: Long) {
        val it = seen.entries.iterator()
        while (it.hasNext()) { if (now - it.next().value > WINDOW_MS) it.remove() }
        while (seen.size > MAX) seen.remove(seen.keys.first())
    }

    // Keys. The same text from the same app is a repost; a warning already shown by the other path suppresses this one.
    fun postedKey(packageName: String, text: String) = "posted\u0000$packageName\u0000${normalizeForHash(text)}"
    fun warnedKey(source: String, text: String) = "warned\u0000$source\u0000${normalizeForHash(text)}"
    const val SOURCE_SMS = "sms"
    const val SOURCE_NOTIFICATION = "notification"

    /** Records an SMS warning, unless the notification listener already warned about the same text. */
    fun claimSmsWarning(text: String, now: Long = System.currentTimeMillis()): Boolean {
        if (contains(warnedKey(SOURCE_NOTIFICATION, text), now)) return false
        firstTime(warnedKey(SOURCE_SMS, text), now)
        return true
    }

    /** Records a notification warning, unless the SMS receiver already warned about the same text. */
    fun claimNotificationWarning(text: String, now: Long = System.currentTimeMillis()): Boolean {
        if (contains(warnedKey(SOURCE_SMS, text), now)) return false
        firstTime(warnedKey(SOURCE_NOTIFICATION, text), now)
        return true
    }
}

enum class NotifOutcome {
    /** The switch is off or notification access is missing: nothing was read or counted. */
    OFF,
    /** Not a messaging app on the list. */
    NOT_ALLOWED,
    /** A group summary, an ongoing notification, or one of ScamShield's own. */
    IGNORED,
    NO_TEXT,
    /** Already checked (the app re-posted the same message). */
    DUPLICATE,
    /** Checked; looks ordinary. */
    SAFE,
    /** A warning was shown. */
    WARNED,
    /** It looks like a scam, but the same text was already warned about by SMS (or the warning could not be shown). */
    ALREADY_WARNED,
}

/**
 * The decision for one posted notification: stage 0 only (core heuristics, via [triageSms]): no model, no network.
 * [warn] shows the warning (text, warning, sub-text) and returns false if it could not. [record] counts a check.
 */
class NotificationChecker(
    private val isActive: () -> Boolean,
    private val ownPackage: String,
    private val allowShell: Boolean,
    private val warn: (text: String, warning: SmsWarning, subText: String) -> Boolean,
    private val record: (warned: Boolean) -> Unit,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    fun onPosted(p: PostedMessage): NotifOutcome {
        if (!isActive()) return NotifOutcome.OFF
        if (p.packageName == ownPackage) return NotifOutcome.IGNORED
        val label = MessagingApps.label(p.packageName, allowShell) ?: return NotifOutcome.NOT_ALLOWED
        if (p.isGroupSummary || p.isOngoing) return NotifOutcome.IGNORED
        val texts = messageTexts(p)
        if (texts.isEmpty()) return NotifOutcome.NO_TEXT
        val now = clock()
        val fresh = texts.filter { RecentMessages.firstTime(RecentMessages.postedKey(p.packageName, it), now) }
        if (fresh.isEmpty()) return NotifOutcome.DUPLICATE
        var outcome = NotifOutcome.SAFE
        for (text in fresh) {
            val warning = triageSms(text)
            if (warning == null) { record(false); continue }
            if (outcome == NotifOutcome.WARNED) { record(true); continue } // one warning per notification
            val shown = RecentMessages.claimNotificationWarning(text, now) && warn(text, warning, tr("warn.fromApp", "app" to label))
            record(true)
            outcome = if (shown) NotifOutcome.WARNED else NotifOutcome.ALREADY_WARNED
        }
        return outcome
    }
}
