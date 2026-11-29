package com.scamshield.app.check

/**
 * Where caught errors go. Pure Kotlin so the controllers can use it in JVM tests. [ScamShieldApp] points [sink] at
 * android.util.Log in debug builds only; release builds (and unit tests) leave it null, so nothing is logged there.
 * Never pass message text here: only what went wrong (the exception and a short description).
 */
object ErrorLog {
    @Volatile
    var sink: ((tag: String, message: String, error: Throwable?) -> Unit)? = null

    fun w(tag: String, message: String, error: Throwable? = null) {
        sink?.invoke(tag, message, error)
    }
}
