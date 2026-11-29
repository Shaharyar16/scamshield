package com.scamshield.app.shot

import android.content.ContentResolver
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import com.scamshield.app.check.ErrorLog
import java.io.InputStream
import kotlin.math.roundToInt

/**
 * Decodes a shared picture into a small Bitmap (long side at most [MAX_SIDE] px). Read through the content URI the
 * sharing app granted us: no storage permission. The picture is only ever held in memory.
 */
object ImageLoading {
    const val MAX_SIDE = 1024
    /** Refuse absurd pictures before allocating anything (a 200-megapixel "screenshot" is not a screenshot). */
    private const val MAX_SOURCE_PIXELS = 200L * 1_000_000

    /** Largest power-of-two subsample that still leaves the long side at or above [max] (decode cheaply, then scale). */
    fun sampleSize(width: Int, height: Int, max: Int = MAX_SIDE): Int {
        var s = 1
        val long = maxOf(width, height)
        while (long / (s * 2) >= max) s *= 2
        return s
    }

    /** Final size with the long side at most [max], aspect ratio kept. */
    fun targetSize(width: Int, height: Int, max: Int = MAX_SIDE): Pair<Int, Int> {
        val long = maxOf(width, height)
        if (long <= max) return width to height
        val k = max.toDouble() / long
        return (width * k).roundToInt().coerceIn(1, max) to (height * k).roundToInt().coerceIn(1, max)
    }

    /** Null when the stream is not a picture Android can decode. */
    fun decode(open: () -> InputStream?, max: Int = MAX_SIDE): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        // With inJustDecodeBounds the call always returns null; only the out* fields matter.
        (open() ?: return null).use { BitmapFactory.decodeStream(it, null, bounds) }
        val w = bounds.outWidth
        val h = bounds.outHeight
        if (w <= 0 || h <= 0 || w.toLong() * h > MAX_SOURCE_PIXELS) return null
        val opts = BitmapFactory.Options().apply {
            inSampleSize = sampleSize(w, h, max)
            inPreferredConfig = Bitmap.Config.ARGB_8888 // software bitmap: Gemini Nano and ML Kit both read it
        }
        val decoded = open()?.use { BitmapFactory.decodeStream(it, null, opts) } ?: return null
        val (tw, th) = targetSize(decoded.width, decoded.height, max)
        if (tw == decoded.width && th == decoded.height) return decoded
        val scaled = Bitmap.createScaledBitmap(decoded, tw, th, true)
        if (scaled !== decoded) decoded.recycle()
        return scaled
    }

    fun decode(resolver: ContentResolver, uri: Uri, max: Int = MAX_SIDE): Bitmap? =
        try {
            decode({ resolver.openInputStream(uri) }, max).also { if (it == null) ErrorLog.w(TAG, "Not a picture Android can decode: $uri") }
        } catch (e: Exception) {
            ErrorLog.w(TAG, "Could not open the shared picture $uri", e)
            null
        }

    private const val TAG = "ScamShield.Image"
}
