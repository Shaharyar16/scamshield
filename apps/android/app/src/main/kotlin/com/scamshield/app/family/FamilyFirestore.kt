package com.scamshield.app.family

import android.content.Context
import com.google.firebase.Timestamp
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.scamshield.app.check.ErrorLog
import com.scamshield.app.community.FirebaseSession
import com.scamshield.app.remote.awaitTask
import com.scamshield.core.FamilyAlertFields
import com.scamshield.core.alertDoc
import com.scamshield.core.normalizeJoinCode
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json

private const val TAG = "ScamShield.Family"
private val UID_RE = Regex("^[A-Za-z0-9_-]+$")

/** Firestore error -> the codes the join screen has copy for. */
private fun codeOf(e: Throwable): FamilyError = when ((e as? FirebaseFirestoreException)?.code) {
    FirebaseFirestoreException.Code.PERMISSION_DENIED -> FamilyError.DENIED
    FirebaseFirestoreException.Code.UNAVAILABLE, FirebaseFirestoreException.Code.DEADLINE_EXCEEDED -> FamilyError.OFFLINE
    else -> FamilyError.ERROR
}

/**
 * The Firestore side of the family circle, with the anonymous user (same shapes as the extension's
 * offscreen/family.ts, checked against the deployed firestore.rules): lookup = get joinCodes/{code};
 * join = one update of families/{id} (members arrayUnion(uid), labels.<uid>, lastJoinCode); leave = arrayRemove +
 * deleteField; send = families/{id}/alerts add of exactly core alertDoc (9 keys, masked snippet).
 */
class FirestoreFamilyBackend(private val session: FirebaseSession, private val online: () -> Boolean) : FamilyBackend {
    private val db by lazy { FirebaseFirestore.getInstance() }

    override suspend fun lookup(code: String): LookupResult {
        val c = normalizeJoinCode(code) ?: return LookupResult.Failed(FamilyError.BAD_CODE)
        if (!online()) return LookupResult.Failed(FamilyError.OFFLINE)
        session.uid() ?: return LookupResult.Failed(FamilyError.OFFLINE)
        return try {
            val snap = withTimeoutOrNull(15_000) { db.collection("joinCodes").document(c).get().awaitTask() } ?: return LookupResult.Failed(FamilyError.OFFLINE)
            if (!snap.exists()) return LookupResult.Failed(FamilyError.BAD_CODE)
            val familyId = snap.getString("familyId")
            val expires = snap.getTimestamp("expiresAt")
            if (familyId.isNullOrBlank()) return LookupResult.Failed(FamilyError.BAD_CODE)
            if (expires == null || expires.toDate().time <= System.currentTimeMillis()) return LookupResult.Failed(FamilyError.EXPIRED)
            LookupResult.Found(familyId, snap.getString("familyName") ?: "", c)
        } catch (e: Exception) {
            ErrorLog.w(TAG, "Join code lookup failed", e)
            LookupResult.Failed(codeOf(e).let { if (it == FamilyError.DENIED) FamilyError.BAD_CODE else it })
        }
    }

    override suspend fun join(familyId: String, code: String, deviceLabel: String): FamilyError? {
        val c = normalizeJoinCode(code) ?: return FamilyError.BAD_CODE
        if (!online()) return FamilyError.OFFLINE
        val me = session.uid() ?: return FamilyError.OFFLINE
        if (!UID_RE.matches(me)) return FamilyError.ERROR
        return try {
            val update = mapOf<String, Any>("members" to FieldValue.arrayUnion(me), "labels.$me" to deviceLabel, "lastJoinCode" to c)
            withTimeoutOrNull(20_000) { db.collection("families").document(familyId).update(update).awaitTask(); true } ?: return FamilyError.OFFLINE
            null
        } catch (e: Exception) {
            ErrorLog.w(TAG, "Join failed", e)
            codeOf(e)
        }
    }

    override suspend fun leave(familyId: String): FamilyError? {
        if (!online()) return FamilyError.OFFLINE
        val me = session.uid() ?: return FamilyError.OFFLINE
        if (!UID_RE.matches(me)) return FamilyError.ERROR
        return try {
            val update = mapOf<String, Any>("members" to FieldValue.arrayRemove(me), "labels.$me" to FieldValue.delete())
            withTimeoutOrNull(20_000) { db.collection("families").document(familyId).update(update).awaitTask(); true } ?: return FamilyError.OFFLINE
            null
        } catch (e: Exception) {
            ErrorLog.w(TAG, "Leave failed", e)
            codeOf(e).let { if (it == FamilyError.DENIED) FamilyError.NOT_MEMBER else it }
        }
    }

    override suspend fun send(familyId: String, alert: FamilyAlertFields, caughtAt: Long): FamilyError? {
        val me = session.uid() ?: return FamilyError.OFFLINE
        return try {
            val ref = db.collection("families").document(familyId).collection("alerts").document()
            val doc = alertDoc(alert, me, Timestamp(java.util.Date(caughtAt)), FieldValue.serverTimestamp())
            // Offline, Firestore keeps the write on the phone and sends it later; don't wait for it here.
            val task = ref.set(doc)
            ErrorLog.w(TAG, "Family alert written: families/$familyId/alerts/${ref.id}", null)
            withTimeoutOrNull(20_000) { task.awaitTask() }
            null
        } catch (e: Exception) {
            ErrorLog.w(TAG, "Family alert failed", e)
            codeOf(e)
        }
    }
}

@Serializable
private data class StoredState(val familyId: String, val familyName: String, val deviceLabel: String, val joinedAt: Long, val alertsEnabled: Boolean)

@Serializable
private data class StoredLog(val id: String, val category: String, val at: Long)

/** SharedPreferences `scamshield_family`: the link and the throttle log (hashes and times only). App-private, no backup. */
class PrefsFamilyStore(context: Context) : FamilyStore {
    private val prefs = context.applicationContext.getSharedPreferences("scamshield_family", Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true }
    private val logSer = ListSerializer(StoredLog.serializer())

    override fun state(): FamilyState? = prefs.getString("state", null)?.let {
        runCatching { json.decodeFromString(StoredState.serializer(), it) }.getOrNull()
    }?.takeIf { it.familyId.isNotBlank() }?.let { FamilyState(it.familyId, it.familyName, it.deviceLabel, it.joinedAt, it.alertsEnabled) }

    override fun setState(s: FamilyState?) {
        prefs.edit().apply {
            if (s == null) remove("state") else putString("state", json.encodeToString(StoredState.serializer(), StoredState(s.familyId, s.familyName, s.deviceLabel, s.joinedAt, s.alertsEnabled)))
        }.apply()
    }

    override fun log(): List<AlertLogEntry> = prefs.getString("log", null)?.let {
        runCatching { json.decodeFromString(logSer, it) }.getOrNull()
    }?.map { AlertLogEntry(it.id, it.category, it.at) } ?: emptyList()

    override fun setLog(log: List<AlertLogEntry>) {
        prefs.edit().putString("log", json.encodeToString(logSer, log.takeLast(100).map { StoredLog(it.id, it.category, it.at) })).apply()
    }
}
