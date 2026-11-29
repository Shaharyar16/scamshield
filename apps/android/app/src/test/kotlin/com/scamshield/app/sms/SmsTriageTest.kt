package com.scamshield.app.sms

import com.scamshield.app.check.FIXTURES
import com.scamshield.app.check.LONG_DIGITS
import com.scamshield.app.check.leaks
import com.scamshield.core.ScamCategory
import com.scamshield.core.Verdict
import com.scamshield.core.analyzeHeuristics
import com.scamshield.core.modelCanChangeVerdict
import com.scamshield.core.rulesVerdict
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Background SMS = stage 0 only. Every fixture: the decision is exactly the quick look's, and the copy leaks nothing. */
class SmsTriageTest {

    @Test fun everyFixtureGetsTheStageZeroDecision() {
        var scamWarned = 0; var scamTotal = 0; var safeSilent = 0; var safeTotal = 0; var suspWarned = 0; var suspTotal = 0
        for (f in FIXTURES) {
            val h = analyzeHeuristics(f.text)
            val stage0 = if (!h.needsModel || !modelCanChangeVerdict(h)) Verdict.SAFE else rulesVerdict(h).verdict
            val w = triageSms(f.text)
            if (stage0 == Verdict.SAFE) assertNull("${f.id}: stage 0 says safe, so no notification", w)
            else {
                assertEquals("${f.id}: warning verdict", stage0, w!!.verdict)
                assertEquals("${f.id}: warning category", rulesVerdict(h).category, w.category)
            }
            when (f.label) {
                "scam" -> { scamTotal++; if (w != null) scamWarned++ }
                "suspicious" -> { suspTotal++; if (w != null) suspWarned++ }
                else -> { safeTotal++; if (w == null) safeSilent++ }
            }
            // The warning is built from the category only: no fixture text, no PII, no long number.
            if (w != null) {
                val shown = "${w.title} ${w.text}"
                for (p in f.pii) assertFalse("${f.id}: '$p' in the warning", leaks(shown, p))
                assertFalse(LONG_DIGITS.containsMatchIn(shown))
                assertFalse("${f.id}: message text in the warning", f.text.length > 12 && shown.contains(f.text.take(12)))
            }
        }
        println("SMS stage 0 on ${FIXTURES.size} fixtures: scam warned $scamWarned/$scamTotal, suspicious warned $suspWarned/$suspTotal, safe silent $safeSilent/$safeTotal")
        // On the fixtures, stage 0 alone warns on every scam and check-first message and stays quiet on every ordinary one.
        assertEquals("scam fixtures warn", scamTotal, scamWarned)
        assertEquals("suspicious fixtures warn", suspTotal, suspWarned)
        assertEquals("safe fixtures stay silent", safeTotal, safeSilent)
    }

    @Test fun ordinaryMessagesProduceNoWarning() {
        for (t in listOf("ok see you at 5", "Ammi, I reached home. Will call after dinner.", "Meeting moved to 3pm tomorrow", "", "   ")) {
            assertNull(t, triageSms(t))
        }
    }

    @Test fun copyIsPlainAndPerCategory() {
        val (title, text) = smsWarningCopy(Verdict.SCAM, ScamCategory.FAKE_PRIZE)
        assertEquals("This looks like a fake prize message", title)
        assertEquals("Don’t share any code or pay a fee. Tap to see why.", text)
        assertEquals("This may be a fake prize message", smsWarningCopy(Verdict.SUSPICIOUS, ScamCategory.FAKE_PRIZE).first)
        for (cat in ScamCategory.entries) for (v in listOf(Verdict.SCAM, Verdict.SUSPICIOUS)) {
            val (t, b) = smsWarningCopy(v, cat)
            assertTrue("$v/$cat title", t.isNotBlank() && !t.endsWith("."))
            assertTrue("$v/$cat text ends with the tap hint", b.endsWith("Tap to see why."))
            assertFalse("no all caps", Regex("\\b[A-Z]{4,}\\b").containsMatchIn(t + b))
        }
    }

    @Test fun senderIsOnlyEverAMaskedLabel() {
        assertEquals("From a number ending in 82", maskedSenderLabel("+92 311 0000482"))
        assertEquals("From a number ending in 82", maskedSenderLabel("03110000482"))
        assertEquals("From a named sender", maskedSenderLabel("BISP-GOV"))
        assertEquals("From a number ending in 70", maskedSenderLabel("8070"))
        assertNull(maskedSenderLabel(null))
        assertNull(maskedSenderLabel(" "))
        assertFalse(LONG_DIGITS.containsMatchIn(maskedSenderLabel("+923110000482")!!))
    }
}
