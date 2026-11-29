package com.scamshield.app.community

import android.content.Context
import com.google.firebase.Timestamp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.MetadataChanges
import com.google.firebase.firestore.Query
import com.scamshield.app.check.ErrorLog
import com.scamshield.app.remote.awaitTask
import com.scamshield.core.ReportFields
import com.scamshield.core.reportDoc
import com.scamshield.core.reportLiteFrom
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json

private const val TAG = "ScamShield.Community"

/**
 * Anonymous Firebase Auth, signed in lazily the first time Firestore needs a uid (reports and family alerts require
 * one by the rules). Nothing about the user is sent; the uid is random.
 */
class FirebaseSession {
    private val auth by lazy { FirebaseAuth.getInstance() }
    private val mutex = Mutex()

    suspend fun uid(): String? {
        auth.currentUser?.uid?.let { return it }
        return mutex.withLock {
            auth.currentUser?.uid ?: try {
                withTimeoutOrNull(15_000) { auth.signInAnonymously().awaitTask().user?.uid }
            } catch (e: Exception) {
                ErrorLog.w(TAG, "Anonymous sign-in failed", e)
                null
            }
        }
    }
}

/** The board's query, same as the web: the last 14 days, newest first, at most 500 (the rules cap lists at 500). */
class FirestoreCommunitySource : CommunitySource {
    private val db by lazy { FirebaseFirestore.getInstance() }

    override fun observe(nowMs: Long): Flow<BoardEvent> = callbackFlow {
        val since = Timestamp(java.util.Date(nowMs - 14 * 86_400_000L))
        val q = db.collection("reports").whereGreaterThanOrEqualTo("createdAt", since).orderBy("createdAt", Query.Direction.DESCENDING).limit(500)
        val reg = q.addSnapshotListener(MetadataChanges.INCLUDE) { snap, err ->
            if (err != null) {
                ErrorLog.w(TAG, "Board query failed", err)
                trySend(BoardEvent.Failed(err.code == FirebaseFirestoreException.Code.UNAVAILABLE))
                return@addSnapshotListener
            }
            if (snap == null) return@addSnapshotListener
            // Pending server timestamps read as null and are skipped until the server confirms them.
            val reports = snap.documents.mapNotNull { d -> reportLiteFrom(d.data ?: emptyMap(), d.getTimestamp("createdAt")?.toDate()?.time) }
            trySend(BoardEvent.Data(reports, snap.metadata.isFromCache))
        }
        awaitClose { reg.remove() }
    }
}

/**
 * Writes one reports/{id} document: exactly core reportDoc (category, maskedText, site, language, uid, createdAt =
 * serverTimestamp()). The rules check every field again. Firestore queues writes while offline and only finishes
 * when the server acks, so this gives up after [timeoutMs] and says "offline".
 */
class FirestoreReportWriter(private val session: FirebaseSession, private val timeoutMs: Long = 20_000) : ReportWriter {
    private val db by lazy { FirebaseFirestore.getInstance() }

    override suspend fun write(fields: ReportFields): ReportWriteResult {
        val uid = session.uid() ?: return ReportWriteResult.Failed(ReportWriteError.NOT_SIGNED_IN)
        return try {
            val ref = db.collection("reports").document()
            val done = withTimeoutOrNull(timeoutMs) { ref.set(reportDoc(fields, uid, FieldValue.serverTimestamp())).awaitTask(); true }
            if (done == null) ReportWriteResult.Failed(ReportWriteError.OFFLINE)
            else {
                ErrorLog.w(TAG, "Report shared: reports/${ref.id}", null)
                ReportWriteResult.Ok(ref.id)
            }
        } catch (e: Exception) {
            ErrorLog.w(TAG, "Report not shared", e)
            ReportWriteResult.Failed(
                when ((e as? FirebaseFirestoreException)?.code) {
                    FirebaseFirestoreException.Code.PERMISSION_DENIED -> ReportWriteError.DENIED
                    FirebaseFirestoreException.Code.UNAUTHENTICATED -> ReportWriteError.NOT_SIGNED_IN
                    FirebaseFirestoreException.Code.UNAVAILABLE, FirebaseFirestoreException.Code.DEADLINE_EXCEEDED -> ReportWriteError.OFFLINE
                    else -> ReportWriteError.ERROR
                },
            )
        }
    }
}

/** Duplicate guard: SHA-256 hashes of masked texts already shared from this phone (max 200). Never the text. */
class PrefsReportedHashes(context: Context) : ReportedHashes {
    private val prefs = context.applicationContext.getSharedPreferences("scamshield_reports", Context.MODE_PRIVATE)
    private val ser = ListSerializer(String.serializer())

    private fun all(): List<String> = prefs.getString("reported", null)?.let { runCatching { Json.decodeFromString(ser, it) }.getOrNull() } ?: emptyList()

    override fun contains(hash: String): Boolean = hash in all()

    override fun add(hash: String) {
        val next = (all().filter { it != hash } + hash).takeLast(200)
        prefs.edit().putString("reported", Json.encodeToString(ser, next)).apply()
    }
}
