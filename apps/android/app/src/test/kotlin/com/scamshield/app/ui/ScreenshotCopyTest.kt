package com.scamshield.app.ui

import com.scamshield.app.check.Copy
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.shot.ShotPhase
import org.junit.Assert.assertEquals
import org.junit.Test

/** The line under "Check a payment screenshot" must name the path the picture really takes. */
class ScreenshotCopyTest {
    @Test fun withoutNanoTheLineSaysWeReadTheWords() {
        for (nano in NanoStatus.entries.filter { it != NanoStatus.AVAILABLE }) {
            for (phase in listOf(ShotPhase.PREPARING, ShotPhase.READING, ShotPhase.NO_TEXT, ShotPhase.BAD_IMAGE)) {
                assertEquals("$nano $phase", Copy.SHOT_OCR_LINE, screenshotSubtitle(phase, nano))
            }
        }
        assertEquals("We read the words in your screenshot on this phone. The picture is never sent.", Copy.SHOT_OCR_LINE)
    }

    @Test fun nanoLineOnlyWhenNanoLooksAtThePicture() {
        for (phase in listOf(ShotPhase.CHECKING, ShotPhase.RESULT, ShotPhase.ERROR)) assertEquals(Copy.SHOT_SUB_NANO, screenshotSubtitle(phase, NanoStatus.AVAILABLE))
        assertEquals(Copy.SHOT_SUB_NANO, screenshotSubtitle(ShotPhase.PREPARING, NanoStatus.AVAILABLE))
        assertEquals("Nano was gone at call time: the words are read", Copy.SHOT_OCR_LINE, screenshotSubtitle(ShotPhase.READING, NanoStatus.AVAILABLE))
    }
}
