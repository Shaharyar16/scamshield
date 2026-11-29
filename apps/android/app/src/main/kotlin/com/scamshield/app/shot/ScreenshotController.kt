package com.scamshield.app.shot

import com.scamshield.app.check.DeviceEnvironment
import com.scamshield.app.check.ErrorLog
import com.scamshield.app.check.NanoStatus
import com.scamshield.core.CheckOptions
import com.scamshield.core.OnDeviceImageAdapter
import com.scamshield.core.OnDeviceSourceMismatch
import com.scamshield.core.ScreenshotResult
import com.scamshield.core.ScreenshotUnavailable
import com.scamshield.core.checkScreenshot
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** Reads the words in a picture on the phone (ML Kit Text Recognition in the app; a fake in tests). */
fun interface TextReader<I> {
    suspend fun read(image: I): String
}

enum class ShotPhase {
    /** No screenshot open (the check screen is showing). */
    IDLE,
    /** Opening the shared picture. */
    PREPARING,
    /** Gemini Nano is looking at the picture on the phone. */
    CHECKING,
    /** Reading the words in the picture on the phone (no Nano). */
    READING,
    RESULT,
    /** The picture has no words we could read. */
    NO_TEXT,
    /** The picture could not be opened. */
    BAD_IMAGE,
    /** Nano could not finish (or took too long). Nothing was sent. */
    ERROR,
}

data class ScreenshotUiState(
    val phase: ShotPhase = ShotPhase.IDLE,
    val result: ScreenshotResult? = null,
    val startedAtMs: Long = 0,
    /** The last Nano attempt timed out (the error copy says so). */
    val timedOut: Boolean = false,
)

/**
 * The screenshot check. With Gemini Nano: the picture goes ONLY to the on-device image adapter (core
 * checkScreenshot, ONLY_ON_DEVICE, same guard as text). Without it: ML Kit reads the words on the phone and
 * [onText] hands them to the normal message check (stage 0, then the masked cloud with the usual consent).
 * The picture itself never reaches any cloud-capable adapter: this class only knows an on-device adapter and a
 * local text reader. Pure Kotlin; [I] is android.graphics.Bitmap in the app.
 */
class ScreenshotController<I>(
    private val imageModel: OnDeviceImageAdapter<I>,
    private val reader: TextReader<I>,
    private val env: DeviceEnvironment,
    private val scope: CoroutineScope,
    private val onText: (String) -> Unit,
    private val clock: () -> Long = { System.currentTimeMillis() },
    private val options: CheckOptions = CheckOptions(),
) {
    private val _state = MutableStateFlow(ScreenshotUiState())
    val state: StateFlow<ScreenshotUiState> = _state.asStateFlow()

    private var image: I? = null
    private var job: Job? = null
    private var runId = 0

    /** A picture was shared: show "opening" while the app decodes it. */
    fun preparing() {
        cancel()
        image = null
        _state.value = ScreenshotUiState(ShotPhase.PREPARING, startedAtMs = clock())
    }

    fun badImage() {
        cancel()
        image = null
        _state.value = ScreenshotUiState(ShotPhase.BAD_IMAGE)
    }

    /** Check [img]: Nano when it can take images right now, otherwise read the words on the phone. */
    fun start(img: I) {
        cancel()
        image = img
        val id = ++runId
        job = scope.launch {
            val nano = env.nanoStatus() == NanoStatus.AVAILABLE && runCatching { imageModel.isOnDeviceImageAvailable() }.onFailure { ErrorLog.w(TAG, "Image availability check failed", it) }.getOrDefault(false)
            if (id != runId) return@launch
            if (nano) checkOnDevice(img, id) else readWords(img, id)
        }
    }

    private suspend fun checkOnDevice(img: I, id: Int) {
        _state.value = ScreenshotUiState(ShotPhase.CHECKING, startedAtMs = clock())
        val next = try {
            ScreenshotUiState(ShotPhase.RESULT, result = checkScreenshot(img, imageModel, options))
        } catch (e: CancellationException) {
            throw e
        } catch (e: ScreenshotUnavailable) {
            ErrorLog.w(TAG, "Nano screenshot check unavailable: ${e.reason}", e)
            if (e.reason == ScreenshotUnavailable.Reason.TIMEOUT) ScreenshotUiState(ShotPhase.ERROR, timedOut = true)
            else { if (id == runId) readWords(img, id); return } // Nano went away: read the words on the phone instead
        } catch (e: OnDeviceSourceMismatch) {
            ErrorLog.w(TAG, "Screenshot answer did not come from the device", e)
            ScreenshotUiState(ShotPhase.ERROR) // never used, never retried
        } catch (e: Exception) {
            ErrorLog.w(TAG, "Nano screenshot check failed", e)
            ScreenshotUiState(ShotPhase.ERROR)
        }
        if (id == runId) _state.value = next
    }

    private suspend fun readWords(img: I, id: Int) {
        _state.value = ScreenshotUiState(ShotPhase.READING, startedAtMs = clock())
        val text = try {
            reader.read(img).trim()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            ErrorLog.w(TAG, "Reading the words in the screenshot failed", e)
            ""
        }
        if (id != runId) return
        if (text.isEmpty()) {
            _state.value = ScreenshotUiState(ShotPhase.NO_TEXT)
            return
        }
        onText(text) // hand the words to the message check first, then close this screen
        _state.value = ScreenshotUiState(ShotPhase.IDLE)
    }

    /** "Try again" after an error (Nano again, or the words if Nano is gone). */
    fun retry() { image?.let(::start) }

    /** "Read the words instead": the on-phone text path, even when Nano is there. */
    fun readWordsInstead() {
        val img = image ?: return
        cancel()
        val id = ++runId
        job = scope.launch { readWords(img, id) }
    }

    /** Back to the check screen. The picture is dropped. */
    fun close() {
        cancel()
        image = null
        _state.value = ScreenshotUiState()
    }

    private fun cancel() {
        runId++
        job?.cancel()
    }

    private companion object {
        const val TAG = "ScamShield.Shot"
    }
}
