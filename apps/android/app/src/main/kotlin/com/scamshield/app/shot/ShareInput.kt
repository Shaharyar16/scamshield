package com.scamshield.app.shot

import android.content.Intent
import android.net.Uri
import androidx.core.content.IntentCompat

/** What another app shared into ScamShield (ACTION_SEND). */
sealed interface ShareInput {
    data class Text(val text: String) : ShareInput
    data class Image(val uri: Uri) : ShareInput
    /** A share we can't check (another file type, or nothing in it). */
    data object Unsupported : ShareInput

    companion object {
        /** Null when [intent] is not a share at all. */
        fun from(intent: Intent?): ShareInput? {
            if (intent?.action != Intent.ACTION_SEND) return null
            val type = intent.type.orEmpty().lowercase()
            return when {
                type.startsWith("image/") -> stream(intent)?.let(::Image) ?: Unsupported
                type.startsWith("text/") || type.isEmpty() -> {
                    val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.trim().orEmpty()
                    if (text.isNotEmpty()) Text(text) else Unsupported
                }
                else -> Unsupported
            }
        }

        /** Only content:// URIs (never file://, which could point at ScamShield's own private files). */
        private fun stream(intent: Intent): Uri? =
            (IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)
                ?: intent.clipData?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.uri)
                ?.takeIf { it.scheme == "content" }
    }
}
