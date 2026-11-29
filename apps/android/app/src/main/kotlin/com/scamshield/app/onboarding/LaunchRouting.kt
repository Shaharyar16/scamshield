package com.scamshield.app.onboarding

import android.content.Intent
import com.scamshield.app.shot.ShareInput
import com.scamshield.app.sms.SmsProtection

/**
 * Intents that must open a check at once, even on the very first launch: a tap on an SMS or notification warning
 * (`ACTION_CHECK_SMS`) and anything shared in (text, a picture, or an unsupported type, which shows a notice on Check).
 * These bypass onboarding without marking it done.
 */
fun isCheckIntent(intent: Intent?): Boolean = intent?.action == SmsProtection.ACTION_CHECK_SMS || ShareInput.from(intent) != null
