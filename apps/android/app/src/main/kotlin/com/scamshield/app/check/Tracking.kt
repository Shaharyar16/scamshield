package com.scamshield.app.check

import com.scamshield.core.HybridText
import com.scamshield.core.ModelAdapters
import com.scamshield.core.ModelText
import com.scamshield.core.OnDeviceText
import com.scamshield.core.SchemaRef
import kotlinx.coroutines.CancellationException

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

/**
 * Wraps the app's adapters: reports which stage starts (progress copy) and remembers the last cloud error.
 * Core turns a failed masked hybrid call into a rules-only result, so this is how the UI learns it was a 429.
 * It never changes what is sent.
 */
class TrackedAdapters(
    private val inner: ModelAdapters,
    private val onStage: (Stage) -> Unit = {},
) : ModelAdapters {
    @Volatile var lastCloudError: Throwable? = null
        private set
    @Volatile var hybridCalls: Int = 0
        private set
    @Volatile var cloudCalls: Int = 0
        private set

    /** Called at the start of each check. */
    fun reset() { lastCloudError = null; hybridCalls = 0; cloudCalls = 0 }

    override suspend fun isOnDeviceAvailable(): Boolean = inner.isOnDeviceAvailable()

    override suspend fun runOnDevice(prompt: String, schema: SchemaRef): OnDeviceText {
        onStage(Stage.ON_DEVICE)
        return inner.runOnDevice(prompt, schema)
    }

    override suspend fun runHybrid(prompt: String, schema: SchemaRef): HybridText {
        onStage(Stage.CLOUD_VERDICT)
        hybridCalls++
        return remember { inner.runHybrid(prompt, schema) }
    }

    override suspend fun runCloud(prompt: String, schema: SchemaRef): ModelText {
        onStage(Stage.SECOND_OPINION)
        cloudCalls++
        return remember { inner.runCloud(prompt, schema) }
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
