package com.scamshield.app.family

import com.scamshield.app.check.ErrorLog
import com.scamshield.app.history.CheckOrigin
import com.scamshield.core.AlertAction
import com.scamshield.core.AlertSite
import com.scamshield.core.FamilyAlertFields
import com.scamshield.core.PrivacyViolation
import com.scamshield.core.ScamCategory
import com.scamshield.core.Source
import com.scamshield.core.Verdict
import com.scamshield.core.buildFamilyAlert
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import java.security.MessageDigest

// Family circle, protected-phone side (docs/features/family-circle.md section 4). Pure Kotlin (no android.*).
// Same behaviour as the extension (apps/extension/src/lib/family.ts + offscreen/family.ts): join with a code, consent,
// pause, leave; when a scam is caught, a MASKED alert (category + masked snippet + label + time) built by core
// buildFamilyAlert on the phone is written to families/{id}/alerts. Never the chat, never safe or suspicious messages.

/** This phone's link to a family circle (SharedPreferences in the app). */
data class FamilyState(
    val familyId: String,
    val familyName: String,
    val deviceLabel: String,
    val joinedAt: Long,
    val alertsEnabled: Boolean = true,
)

/** One sent alert: message hash (never text), category, time. */
data class AlertLogEntry(val id: String, val category: String, val at: Long)

const val TEN_MIN_MS = 10 * 60_000L
const val DAY_MS = 24 * 60 * 60_000L
const val MAX_ALERTS_PER_DAY = 20

fun pruneLog(log: List<AlertLogEntry>, now: Long): List<AlertLogEntry> = log.filter { now - it.at < DAY_MS }

/** Max 1 alert per category per 10 minutes, 20 per day per device, and never twice for the same message. */
fun mayAlert(log: List<AlertLogEntry>, id: String, category: String, now: Long): Boolean {
    val recent = pruneLog(log, now)
    if (recent.size >= MAX_ALERTS_PER_DAY) return false
    if (recent.any { it.id == id }) return false
    return recent.none { it.category == category && now - it.at < TEN_MIN_MS }
}

/** SHA-256 of the whitespace-normalised text: the throttle's message id. Never the text itself. */
fun messageHash(text: String): String {
    val norm = text.trim().replace(Regex("""\s+"""), " ")
    return MessageDigest.getInstance("SHA-256").digest(norm.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
}

/**
 * Alert `site` (rules allow only whatsapp | gmail | web). Android decision: a WhatsApp / WhatsApp Business
 * notification is "whatsapp"; everything else on the phone (SMS, other messaging apps, typed, shared, screenshots)
 * is "web", the rules' catch-all for "checked in a ScamShield app". Never changes the rules.
 */
fun alertSiteFor(origin: CheckOrigin, notificationApp: String? = null): AlertSite =
    if (origin == CheckOrigin.NOTIFICATION && notificationApp != null && notificationApp.startsWith("WhatsApp")) AlertSite.WHATSAPP else AlertSite.WEB

/** Android never blocks links inside another app: the alert says the phone "flagged" the scam. */
val ANDROID_ALERT_ACTION = AlertAction.FLAGGED

interface FamilyStore {
    fun state(): FamilyState?
    fun setState(s: FamilyState?)
    fun log(): List<AlertLogEntry>
    fun setLog(log: List<AlertLogEntry>)
}

sealed interface LookupResult {
    data class Found(val familyId: String, val familyName: String, val code: String) : LookupResult
    data class Failed(val error: FamilyError) : LookupResult
}

enum class FamilyError { BAD_CODE, EXPIRED, DENIED, OFFLINE, BAD_LABEL, NOT_MEMBER, ERROR }

interface FamilyBackend {
    suspend fun lookup(code: String): LookupResult
    /** Self-join: members gets this uid appended, labels gets only this label, lastJoinCode = code. */
    suspend fun join(familyId: String, code: String, deviceLabel: String): FamilyError?
    suspend fun leave(familyId: String): FamilyError?
    /** Writes exactly core alertDoc(alert, uid, caughtAt, serverTimestamp()). Null = written (or queued by Firestore offline). */
    suspend fun send(familyId: String, alert: FamilyAlertFields, caughtAt: Long): FamilyError?
}

/** A scam caught on this phone. [text] is the raw message: used only here, on the phone, to build the masked alert. */
data class ScamCaught(
    val text: String,
    val verdict: Verdict,
    val category: ScamCategory,
    val source: Source,
    val names: List<String>,
    val site: AlertSite,
    /** Where it came from; a sample message (7g2) never becomes an alert. */
    val origin: CheckOrigin? = null,
)

enum class AlertOutcome { NOT_LINKED, PAUSED, NOT_SCAM, SAMPLE, REFUSED, THROTTLED, SENT }

/**
 * Builds and throttles the masked alert, then hands it to [backend]. Paused or not linked = nothing is built, sent
 * or queued. Firestore keeps an offline write and sends it when the phone is back online (the rules drop it after 24 h).
 */
class FamilyAlertSender(
    private val store: FamilyStore,
    private val backend: FamilyBackend,
    private val scope: CoroutineScope,
    private val clock: () -> Long = System::currentTimeMillis,
    /** Client clock skew guard, like the web (caughtAt must not be after request.time). */
    private val skewMs: Long = 2_000,
) {
    fun onScam(c: ScamCaught): AlertOutcome {
        val family = store.state() ?: return AlertOutcome.NOT_LINKED
        if (!family.alertsEnabled) return AlertOutcome.PAUSED
        if (c.verdict != Verdict.SCAM) return AlertOutcome.NOT_SCAM
        // "Try it with a sample scam": an invented message must never alarm the family.
        if (c.origin == CheckOrigin.SAMPLE) return AlertOutcome.SAMPLE
        val alert = try {
            buildFamilyAlert(c.text, c.verdict, c.category, c.source, c.names, c.site, family.deviceLabel, ANDROID_ALERT_ACTION)
        } catch (e: PrivacyViolation) {
            ErrorLog.w(TAG, "No family alert: the snippet could not be masked safely", e)
            null
        } catch (e: IllegalArgumentException) {
            ErrorLog.w(TAG, "No family alert: bad device label", e)
            null
        } ?: return AlertOutcome.REFUSED
        val now = clock()
        val id = messageHash(c.text)
        val log = pruneLog(store.log(), now)
        if (!mayAlert(log, id, alert.category.wire, now)) return AlertOutcome.THROTTLED
        store.setLog(log + AlertLogEntry(id, alert.category.wire, now))
        val caughtAt = now - skewMs
        scope.launch {
            val err = runCatching { backend.send(family.familyId, alert, caughtAt) }.getOrElse { FamilyError.ERROR }
            if (err != null) ErrorLog.w(TAG, "Family alert not sent: $err", null)
        }
        return AlertOutcome.SENT
    }

    private companion object { const val TAG = "ScamShield.Family" }
}
