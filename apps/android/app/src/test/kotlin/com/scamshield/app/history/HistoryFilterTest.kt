package com.scamshield.app.history

import com.scamshield.core.Source
import com.scamshield.core.Verdict
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZoneOffset

class HistoryFilterTest {
    private fun r(id: String, verdict: String, source: String, origin: String, text: String = "Congratulations, you won a prize") =
        HistoryDaoTest.record(id, 0).copy(verdict = verdict, source = source, origin = origin, maskedText = text, snippet = text)

    private val rows = listOf(
        r("s01", "scam", "on-device", "sms"),
        r("s03", "scam", "cloud", "typed", "Your wallet account is blocked [link: jazz-verify.live]"),
        r("n01", "safe", "rules", "typed", "ok see you at 5"),
        r("u02", "suspicious", "on-device", "notification"),
        r("s06", "scam", "on-device", "shared"),
        r("n04", "safe", "rules", "sms", "Dinner at 8?"),
    )

    @Test fun filtersCombineWithAnd() {
        assertEquals(3, rows.filtered(HistoryFilter(verdict = Verdict.SCAM)).size)
        assertEquals(2, rows.filtered(HistoryFilter(source = Source.RULES)).size)
        assertEquals(listOf("n04"), rows.filtered(HistoryFilter(verdict = Verdict.SAFE, origin = CheckOrigin.SMS)).map { it.id })
        assertEquals(listOf("u02"), rows.filtered(HistoryFilter(origin = CheckOrigin.NOTIFICATION)).map { it.id })
        assertEquals(rows, rows.filtered(HistoryFilter()))
        assertEquals(2, HistoryFilter(verdict = Verdict.SAFE, origin = CheckOrigin.SMS).active)
    }

    @Test fun searchIsCaseInsensitiveOverMaskedTextAndLabels() {
        assertEquals(listOf("s03"), rows.filtered(HistoryFilter(query = "WALLET")).map { it.id })
        assertEquals(listOf("s03"), rows.filtered(HistoryFilter(query = "jazz-verify")).map { it.id })
        // Category label ("Fake prize message") is searchable too.
        assertEquals(6, rows.filtered(HistoryFilter(query = "fake prize")).size)
        assertEquals(0, rows.filtered(HistoryFilter(query = "Bilal")).size)
    }

    @Test fun timesReadPlainly() {
        val zone: ZoneId = ZoneOffset.ofHours(5)
        fun ms(y: Int, mo: Int, d: Int, h: Int, mi: Int) = LocalDateTime.of(y, mo, d, h, mi).atZone(zone).toInstant().toEpochMilli()
        val now = ms(2026, 11, 29, 12, 0)
        assertEquals("Today, 10:42", formatWhen(ms(2026, 11, 29, 10, 42), now, zone))
        assertEquals("Yesterday, 18:05", formatWhen(ms(2026, 11, 28, 18, 5), now, zone))
        assertEquals("12 Nov, 09:10", formatWhen(ms(2026, 11, 12, 9, 10), now, zone))
        assertEquals("3 Dec 2025, 07:00", formatWhen(ms(2025, 12, 3, 7, 0), now, zone))
        // QA7-P2-05: the phone's 12-hour setting.
        assertEquals("Today, 6:24 PM", formatWhen(ms(2026, 11, 29, 18, 24), now, zone, use24Hour = false))
        assertEquals("Yesterday, 9:05 AM", formatWhen(ms(2026, 11, 28, 9, 5), now, zone, use24Hour = false))
        // QA8B-P2-03: Urdu names the part of the day, never AM/PM.
        val ur = com.scamshield.core.UiLang.UR
        val evening = formatWhen(ms(2026, 11, 29, 18, 24), now, zone, use24Hour = false, lang = ur)
        assertTrue(evening, evening.contains("شام 6:24") && !evening.contains("PM"))
        assertTrue(formatWhen(ms(2026, 11, 28, 9, 5), now, zone, use24Hour = false, lang = ur).contains("صبح 9:05"))
        assertTrue(formatWhen(ms(2026, 11, 28, 13, 5), now, zone, use24Hour = false, lang = ur).contains("دوپہر 1:05"))
        assertTrue(formatWhen(ms(2026, 11, 28, 23, 5), now, zone, use24Hour = false, lang = ur).contains("رات 11:05"))
        assertTrue(formatWhen(ms(2026, 11, 28, 23, 5), now, zone, use24Hour = true, lang = ur).contains("23:05"))
        assertEquals("412 bytes", formatBytes(412))
        assertEquals("1.2 KB", formatBytes(1234))
    }
}
