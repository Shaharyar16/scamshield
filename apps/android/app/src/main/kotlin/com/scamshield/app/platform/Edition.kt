package com.scamshield.app.platform

import com.scamshield.app.BuildConfig

/**
 * Which version of the app this is (product flavor, see app/build.gradle.kts).
 *
 * - `full`: everything, including "Check incoming text messages" (RECEIVE_SMS + the SMS receiver) and "Check message
 *   notifications" (the notification listener). Those components are declared only in src/full/AndroidManifest.xml.
 * - `lite`: the same app without them. Play Protect's "enhanced fraud protection" blocks an app installed from a
 *   browser or a chat when it asks for SMS or notification access; the lite APK asks for neither, so it installs.
 *   Paste, share (text and screenshots), history, explain, family, community, Urdu, read aloud and the sample scam
 *   (a normal notification, POST_NOTIFICATIONS only) all work the same.
 */
object Edition {
    /** False in the lite version: no SMS receiver, no notification listener, no switches or onboarding step for them. */
    val incomingChecks: Boolean get() = BuildConfig.INCOMING_CHECKS
}
