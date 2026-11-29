package com.scamshield.app.check

import com.scamshield.core.AskFamilyMessage
import com.scamshield.core.CheckResult
import com.scamshield.core.PrivacyViolation
import com.scamshield.core.UiLang
import com.scamshield.core.Verdict
import com.scamshield.core.buildAskFamilyMessage

// "Ask family before you pay" (Phase 9.3, docs/features/ask-family.md), pure part. The shared text is exactly core
// buildAskFamilyMessage: the message masked with the check's names + the user's hidden words, links as "[link]",
// cut to 160 characters, mask tokens read as "[Person 1]". Never the raw message. It goes only where the user sends
// it through the phone's own share sheet: no cloud call, no Firestore write.

/**
 * The masked message to share for this result, or null (safe, not checked yet, empty, or core refused because a
 * private detail would still be in it).
 */
fun askFamilyMessageFor(s: CheckUiState, r: CheckResult, lang: UiLang, unchecked: Boolean): AskFamilyMessage? {
    if (unchecked || r.verdict == Verdict.SAFE || s.text.isBlank()) return null
    return try {
        buildAskFamilyMessage(s.text, r.verdict, r.category, s.names, lang, s.hidden)
    } catch (e: PrivacyViolation) {
        ErrorLog.w("ScamShield.AskFamily", "Not offered: masking left a private detail", null)
        null
    }
}
