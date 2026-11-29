package com.scamshield.app.i18n

import com.scamshield.core.SIGNAL_LABEL
import com.scamshield.core.UiLang
import com.scamshield.core.analyzeHeuristics
import com.scamshield.core.labelsFor
import com.scamshield.core.rulesOnlyVerdict
import com.scamshield.core.signalLabel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** QA8B-P1-01: rule-made warning signs are shown in Urdu; the model's own words stay as returned. */
class LocalFlagReasonTest {
    private val urduLetter = Regex("[\\u0600-\\u06FF]")

    @Test fun everyRuleSentenceHasItsUrduSentence() {
        for ((id, en) in SIGNAL_LABEL) {
            val ur = localFlagReason(en, UiLang.UR)
            assertEquals(id, labelsFor(UiLang.UR).signalLabel(id), ur)
            assertTrue("$id is Urdu: $ur", urduLetter.containsMatchIn(ur))
            assertEquals("English unchanged", en, localFlagReason(en, UiLang.EN))
        }
    }

    @Test fun keywordSentenceKeepsTheWord() {
        val en = signalLabel("keyword:lucky draw")
        val ur = localFlagReason(en, UiLang.UR)
        assertEquals(labelsFor(UiLang.UR).signalLabel("keyword:lucky draw"), ur)
        assertTrue(ur.contains("lucky draw") && urduLetter.containsMatchIn(ur))
    }

    @Test fun modelWordsStayAsReturned() {
        val model = "Claims to be from the bank but uses a personal number."
        assertEquals(model, localFlagReason(model, UiLang.UR))
    }

    @Test fun theQaWalletMessageQuickCheckIsAllUrdu() {
        val msg = "Your JazzCash wallet will be BLOCKED today. Verify now at wallet-verify-pk.top/login and send the code you get."
        val r = rulesOnlyVerdict(analyzeHeuristics(msg), 3)
        assertTrue("has rule flags", r.redFlags.isNotEmpty())
        for (f in r.redFlags) {
            val shown = localFlagReason(f.reason, UiLang.UR)
            assertTrue("Urdu: $shown (from ${f.reason})", urduLetter.containsMatchIn(shown))
        }
    }
}
