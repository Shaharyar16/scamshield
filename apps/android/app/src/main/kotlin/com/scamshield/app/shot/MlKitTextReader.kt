package com.scamshield.app.shot

import android.graphics.Bitmap
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/**
 * ML Kit Text Recognition with the bundled Latin model (com.google.mlkit:text-recognition): runs on the phone,
 * no download and no network. Used when Gemini Nano is not available, so the words can go through the normal
 * message check. The picture is never sent anywhere.
 */
class MlKitTextReader : TextReader<Bitmap>, AutoCloseable {
    private val lazyRecognizer = lazy { TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS) }
    private val recognizer by lazyRecognizer

    override suspend fun read(image: Bitmap): String = suspendCancellableCoroutine { cont ->
        recognizer.process(InputImage.fromBitmap(image, 0))
            .addOnSuccessListener { cont.resume(it.text) }
            .addOnFailureListener { cont.resumeWithException(it) }
            .addOnCanceledListener { cont.cancel() }
    }

    override fun close() { if (lazyRecognizer.isInitialized()) recognizer.close() }
}
