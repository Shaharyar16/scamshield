package com.scamshield.app.ai

import android.graphics.Bitmap
import android.util.Log
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ProcessLifecycleOwner
import com.google.firebase.Firebase
import com.google.firebase.ai.DownloadStatus
import com.google.firebase.ai.GenerativeModel
import kotlinx.coroutines.flow.Flow
import com.google.firebase.ai.InferenceMode
import com.google.firebase.ai.InferenceSource
import com.google.firebase.ai.OnDeviceConfig
import com.google.firebase.ai.OnDeviceModelStatus
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.JsonSchema
import com.google.firebase.ai.type.content
import com.google.firebase.ai.type.generationConfig
import com.scamshield.core.HybridText
import com.scamshield.core.InferenceSourceTag
import com.scamshield.core.ModelAdapters
import com.scamshield.core.ModelText
import com.scamshield.core.OnDeviceImageAdapter
import com.scamshield.core.OnDeviceText
import com.scamshield.core.SchemaRef
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json

/** Nano can't run right now (no model, not downloaded, or the app is in the background). Nothing was sent. */
class OnDeviceUnavailable(message: String) : Exception(message)

/**
 * The three Firebase AI Logic models, created lazily on first use (a GenerativeModel's config is fixed for its
 * lifetime), and the core ModelAdapters on top of them. See docs/modules/android.md.
 *
 * PRIVACY: only [runOnDevice] (ONLY_ON_DEVICE) may receive raw text. It re-checks the model status
 * (onDeviceExtension.checkStatus() == AVAILABLE) and that the app is in the foreground right before the call, and reports the SDK's
 * inferenceSource so core can reject anything that did not run ON_DEVICE. [runHybrid] (PREFER_ON_DEVICE) and
 * [runCloud] (ONLY_IN_CLOUD) only ever receive core's masked prompts.
 * Images: only [runOnDeviceImage] (the same ONLY_ON_DEVICE model, same guard) takes a Bitmap. No cloud-capable
 * method accepts an image at all (ScreenshotTripwireTest checks this by reflection).
 */
class FirebaseModels(
    /** Remote Config cloud_model_fast: masked verdicts (PREFER_ON_DEVICE fallback). */
    private val fastModel: () -> String = { CLOUD_MODEL },
    /** Remote Config cloud_model_deep: masked second opinions (ONLY_IN_CLOUD); falls back to [fastModel] on a 429. */
    private val deepModel: () -> String = { CLOUD_MODEL },
) : ModelAdapters, OnDeviceImageAdapter<Bitmap> {

    private val ai by lazy { Firebase.ai(backend = GenerativeBackend.googleAI()) }

    /** ONLY_ON_DEVICE: throws instead of falling back. The only model that may see raw text. */
    private val onDeviceModel: GenerativeModel by lazy {
        ai.generativeModel(
            modelName = fastModel(),
            onDeviceConfig = OnDeviceConfig(mode = InferenceMode.ONLY_ON_DEVICE, maxOutputTokens = 256, temperature = 0.2f, topK = 3, seed = 7),
        )
    }

    /** PREFER_ON_DEVICE: may silently run in the cloud. Masked text only. Re-created when Remote Config names another model. */
    private val hybridModels = ModelCache { name ->
        ai.generativeModel(
            modelName = name,
            generationConfig = generationConfig { temperature = 0.2f; maxOutputTokens = 512 },
            onDeviceConfig = OnDeviceConfig(mode = InferenceMode.PREFER_ON_DEVICE, maxOutputTokens = 256, temperature = 0.2f, topK = 3, seed = 7),
        )
    }

    /** ONLY_IN_CLOUD: second opinions. Masked text only. */
    private val cloudModels = ModelCache { name ->
        ai.generativeModel(
            modelName = name,
            generationConfig = generationConfig { temperature = 0.3f; maxOutputTokens = 1024 },
            onDeviceConfig = OnDeviceConfig(mode = InferenceMode.ONLY_IN_CLOUD),
        )
    }

    /** One GenerativeModel per model name (a model's config is fixed for its lifetime). */
    private class ModelCache(private val make: (String) -> GenerativeModel) {
        private var name: String? = null
        private var model: GenerativeModel? = null
        @Synchronized fun get(n: String): GenerativeModel = model?.takeIf { name == n } ?: make(n).also { name = n; model = it }
    }

    /** The app is visible (Nano is foreground-only). */
    private fun inForeground(): Boolean =
        ProcessLifecycleOwner.get().lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)

    /**
     * Nano's status through the ONLY_ON_DEVICE model's OnDeviceExtension. (FirebaseAIOnDevice.checkStatus() from
     * firebase-ai-ondevice is deprecated in 16.0.0-beta08 in favour of this.) No extension = no on-device SDK.
     */
    suspend fun modelStatus(): OnDeviceModelStatus = try {
        onDeviceModel.onDeviceExtension?.checkStatus() ?: OnDeviceModelStatus.UNAVAILABLE
    } catch (e: Exception) {
        Log.w(TAG, "checkStatus failed", e)
        OnDeviceModelStatus.UNAVAILABLE
    }

    override suspend fun isOnDeviceAvailable(): Boolean =
        withContext(Dispatchers.Main.immediate) { inForeground() } && modelStatus() == OnDeviceModelStatus.AVAILABLE

    override suspend fun runOnDevice(prompt: String, schema: SchemaRef): OnDeviceText {
        // Guard, right before the call: raw text must never reach a model that could run in the cloud.
        if (!withContext(Dispatchers.Main.immediate) { inForeground() }) throw OnDeviceUnavailable("app is in the background")
        if (modelStatus() != OnDeviceModelStatus.AVAILABLE) throw OnDeviceUnavailable("Gemini Nano is not available")
        val (text, source) = generate(onDeviceModel, schema, prompt)
        if (source != InferenceSourceTag.ON_DEVICE) Log.e(TAG, "ONLY_ON_DEVICE call reported $source; core will reject it")
        return OnDeviceText(text, source)
    }

    override suspend fun runHybrid(prompt: String, schema: SchemaRef): HybridText {
        val (text, source) = generate(hybridModels.get(fastModel()), schema, prompt)
        return HybridText(text, ranOnDevice = source == InferenceSourceTag.ON_DEVICE, source = source)
    }

    override suspend fun runCloud(prompt: String, schema: SchemaRef): ModelText {
        val deep = deepModel()
        val fast = fastModel()
        return try {
            ModelText(generate(cloudModels.get(deep), schema, prompt).first)
        } catch (e: Exception) {
            // Same as the web: a deeper model over its quota falls back to the fast one (the same masked prompt).
            if (deep == fast || com.scamshield.app.check.classifyCloudError(e) == com.scamshield.app.check.CloudFailure.OTHER) throw e
            Log.w(TAG, "$deep is over its limit; asking $fast", e)
            ModelText(generate(cloudModels.get(fast), schema, prompt).first)
        }
    }

    override suspend fun isOnDeviceImageAvailable(): Boolean = isOnDeviceAvailable()

    /** One Bitmap plus text, ONLY_ON_DEVICE (the on-device API takes exactly one Bitmap). The picture never goes to the cloud. */
    override suspend fun runOnDeviceImage(prompt: String, image: Bitmap): OnDeviceText {
        if (!withContext(Dispatchers.Main.immediate) { inForeground() }) throw OnDeviceUnavailable("app is in the background")
        if (modelStatus() != OnDeviceModelStatus.AVAILABLE) throw OnDeviceUnavailable("Gemini Nano is not available")
        val result = onDeviceModel.generateObject(ScreenshotOutput.firebaseAISchema(), content { image(image); text(prompt) })
        val source = sourceOf(result.response.inferenceSource)
        if (source != InferenceSourceTag.ON_DEVICE) Log.e(TAG, "ONLY_ON_DEVICE image call reported $source; core will reject it")
        val text = result.getObject()?.let { json.encodeToString(ScreenshotOutput.serializer(), it) } ?: result.response.text ?: ""
        return OnDeviceText(text, source)
    }

    /**
     * Ask AICore to download Gemini Nano (only when checkStatus() is DOWNLOADABLE; the SDK never starts a download by
     * itself). No user data. Null when there is no on-device SDK.
     */
    fun downloadNano(): Flow<DownloadStatus>? = onDeviceModel.onDeviceExtension?.download()

    /** Warm Nano up (cold start is slow). No user data. */
    suspend fun warmUp() {
        if (isOnDeviceAvailable()) runCatching { onDeviceModel.onDeviceExtension?.warmUp() }.onFailure { Log.w(TAG, "warmUp failed", it) }
    }

    /** Structured output through generateObject; the object is re-encoded as JSON for core's tolerant parser. */
    private suspend fun generate(model: GenerativeModel, schema: SchemaRef, prompt: String): Pair<String, InferenceSourceTag> =
        when (schema) {
            SchemaRef.VERDICT -> generateAs(model, VerdictOutput.firebaseAISchema(), prompt) { json.encodeToString(VerdictOutput.serializer(), it) }
            SchemaRef.SECOND_OPINION -> generateAs(model, SecondOpinionOutput.firebaseAISchema(), prompt) { json.encodeToString(SecondOpinionOutput.serializer(), it) }
        }

    private suspend fun <T : Any> generateAs(model: GenerativeModel, schema: JsonSchema<T>, prompt: String, encode: (T) -> String): Pair<String, InferenceSourceTag> {
        val result = model.generateObject(schema, prompt)
        val source = sourceOf(result.response.inferenceSource)
        val obj: T? = result.getObject()
        // Fall back to the raw text: core's parser tolerates fences and extra words.
        val text = obj?.let(encode) ?: result.response.text ?: ""
        return text to source
    }

    private fun sourceOf(s: InferenceSource?): InferenceSourceTag = when (s) {
        InferenceSource.ON_DEVICE -> InferenceSourceTag.ON_DEVICE
        InferenceSource.IN_CLOUD -> InferenceSourceTag.IN_CLOUD
        else -> InferenceSourceTag.UNKNOWN
    }

    companion object {
        private const val TAG = "FirebaseModels"
        /** Cloud model for PREFER_ON_DEVICE fallback and ONLY_IN_CLOUD second opinions. */
        const val CLOUD_MODEL = "gemini-3.5-flash-lite"
        private val json = Json { encodeDefaults = true }
    }
}
