package com.scamshield.app.check

import com.scamshield.core.HybridText
import com.scamshield.core.InferenceSourceTag
import com.scamshield.core.ModelAdapters
import com.scamshield.core.ModelText
import com.scamshield.core.OnDeviceText
import com.scamshield.core.SchemaRef
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.Serializable

// Pure Kotlin (no android.*): unit-tested on the JVM.

/** Which model call is running, for the calm progress copy. */
enum class Stage { ON_DEVICE, CLOUD_VERDICT, SECOND_OPINION }

private val QUOTA = Regex("""\b429\b|quota|resource[_ ]?exhausted|rate.?limit""", RegexOption.IGNORE_CASE)
private val DAILY = Regex("""per.?day|perday|daily""", RegexOption.IGNORE_CASE)

/** What went wrong with a cloud call, as far as the UI cares. */
enum class CloudFailure { DAILY_LIMIT, BUSY, OTHER }

/**
 * Same test as isQuotaError/isDailyQuota on the web (apps/web/src/lib/cloudFallback.ts), plus the Android SDK's
 * QuotaExceededException (matched by name so this file stays free of Firebase). Walks the cause chain.
 */
fun classifyCloudError(e: Throwable): CloudFailure {
    var t: Throwable? = e
    var quota = false
    var daily = false
    while (t != null) {
        val text = "${t.javaClass.simpleName} ${t.message ?: ""}"
        if (t.javaClass.simpleName == "QuotaExceededException" || QUOTA.containsMatchIn(text)) quota = true
        if (DAILY.containsMatchIn(text)) daily = true
        t = t.cause?.takeIf { it !== t }
    }
    return when {
        quota && daily -> CloudFailure.DAILY_LIMIT
        quota -> CloudFailure.BUSY
        else -> CloudFailure.OTHER
    }
}

/** The Firebase AI Logic inference mode behind each adapter (FirebaseModels). */
enum class ModeTag { ONLY_ON_DEVICE, PREFER_ON_DEVICE, ONLY_IN_CLOUD }

/**
 * One model call, for History and "Under the hood". Never holds a prompt or any message text: only which adapter,
 * which mode, where the SDK said it ran, how long it took and how many bytes of (masked) prompt may have left.
 */
@Serializable
data class CallTrace(
    /** runOnDevice, runHybrid or runCloud. */
    val adapter: String,
    val mode: ModeTag,
    /** As the SDK reported it (response.inferenceSource); UNKNOWN when the call failed or the SDK said nothing. */
    val source: InferenceSourceTag,
    val ms: Long,
    /** UTF-8 bytes of the masked prompt when the call could have reached the cloud; 0 for on-device calls. */
    val bytesSent: Int,
    val ok: Boolean,
)

/**
 * Wraps the app's adapters: reports which stage starts (progress copy), remembers the last cloud error and keeps a
 * [CallTrace] per call. Core turns a failed masked hybrid call into a rules-only result, so this is how the UI
 * learns it was a 429. It never changes what is sent, and it never stores a prompt.
 */
class TrackedAdapters(
    private val inner: ModelAdapters,
    private val onStage: (Stage) -> Unit = {},
    private val nanos: () -> Long = System::nanoTime,
) : ModelAdapters {
    @Volatile var lastCloudError: Throwable? = null
        private set
    @Volatile var hybridCalls: Int = 0
        private set
    @Volatile var cloudCalls: Int = 0
        private set
    private val trace = mutableListOf<CallTrace>()

    /** Every call since the last [reset] (check + second opinion), oldest first. */
    val calls: List<CallTrace> get() = synchronized(trace) { trace.toList() }

    /** Called at the start of each check. */
    fun reset() { lastCloudError = null; hybridCalls = 0; cloudCalls = 0; synchronized(trace) { trace.clear() } }

    private fun add(t: CallTrace) = synchronized(trace) { trace += t }
    private fun msSince(t0: Long) = (nanos() - t0) / 1_000_000

    override suspend fun isOnDeviceAvailable(): Boolean = inner.isOnDeviceAvailable()

    override suspend fun runOnDevice(prompt: String, schema: SchemaRef): OnDeviceText {
        onStage(Stage.ON_DEVICE)
        val t0 = nanos()
        val res = try {
            inner.runOnDevice(prompt, schema)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            add(CallTrace("runOnDevice", ModeTag.ONLY_ON_DEVICE, InferenceSourceTag.UNKNOWN, msSince(t0), 0, ok = false))
            throw e
        }
        // Core rejects anything but ON_DEVICE; the trace shows what the SDK said either way.
        add(CallTrace("runOnDevice", ModeTag.ONLY_ON_DEVICE, res.source, msSince(t0), 0, ok = res.source == InferenceSourceTag.ON_DEVICE))
        return res
    }

    override suspend fun runHybrid(prompt: String, schema: SchemaRef): HybridText {
        onStage(Stage.CLOUD_VERDICT)
        hybridCalls++
        val t0 = nanos()
        val bytes = prompt.toByteArray(Charsets.UTF_8).size
        val res = try {
            remember { inner.runHybrid(prompt, schema) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // PREFER_ON_DEVICE may have reached the cloud before failing: count the (masked) prompt as sent.
            add(CallTrace("runHybrid", ModeTag.PREFER_ON_DEVICE, InferenceSourceTag.UNKNOWN, msSince(t0), bytes, ok = false))
            throw e
        }
        val source = res.source ?: if (res.ranOnDevice) InferenceSourceTag.ON_DEVICE else InferenceSourceTag.IN_CLOUD
        add(CallTrace("runHybrid", ModeTag.PREFER_ON_DEVICE, source, msSince(t0), if (source == InferenceSourceTag.ON_DEVICE) 0 else bytes, ok = true))
        return res
    }

    override suspend fun runCloud(prompt: String, schema: SchemaRef): ModelText {
        onStage(Stage.SECOND_OPINION)
        cloudCalls++
        val t0 = nanos()
        val bytes = prompt.toByteArray(Charsets.UTF_8).size
        val res = try {
            remember { inner.runCloud(prompt, schema) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            add(CallTrace("runCloud", ModeTag.ONLY_IN_CLOUD, InferenceSourceTag.UNKNOWN, msSince(t0), bytes, ok = false))
            throw e
        }
        add(CallTrace("runCloud", ModeTag.ONLY_IN_CLOUD, InferenceSourceTag.IN_CLOUD, msSince(t0), bytes, ok = true))
        return res
    }

    private inline fun <T> remember(block: () -> T): T = try {
        block()
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        lastCloudError = e
        throw e
    }
}
