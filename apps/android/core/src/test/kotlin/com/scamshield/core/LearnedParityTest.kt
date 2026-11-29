package com.scamshield.core

import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Parity of the learned first check (task 9.2b) with packages/core/src/learned.ts.
 * - learned-golden.json is a byte copy of packages/core/test/golden/learned.json (407 entries: 16 tokeniser edge
 *   cases, 120 fixtures, 271 red-team messages): same tokens, same bucket count, score and top weights within 1e-6,
 *   same top n-grams in the same order.
 * - learned-attach-golden.json (apps/android/tools/learned-golden.ts): how applyLearned attaches `learned` to a result.
 * - The model the phone loads is a byte copy of packages/core/src/learned/model.json (check-parity fails if stale).
 */
class LearnedParityTest {
    private fun res(path: String): JsonObject =
        Json.parseToJsonElement(javaClass.getResourceAsStream(path)!!.readBytes().toString(Charsets.UTF_8)).jsonObject

    private val golden by lazy { res("/parity/learned-golden.json") }
    private val attach by lazy { res("/parity/learned-attach-golden.json") }

    @Test fun modelMatchesTheGoldenAndTheTsSource() {
        assertEquals(golden.string("modelVersion"), LEARNED_MODEL.version)
        assertEquals(golden.getValue("threshold").jsonPrimitive.double, LEARNED_THRESHOLD, 0.0)
        assertEquals(golden.getValue("ships").jsonPrimitive.boolean, LEARNED_SHIPS)
        assertFalse("ship gate is closed: information only (docs/eval/LEARNED.md)", LEARNED_SHIPS)
        assertEquals(32768, LEARNED_MODEL.buckets)
        // The bundled copy is byte-identical to the TS model (also checked by tools/check-parity.mjs).
        val ts = File(System.getProperty("scamshield.fixtures") ?: "../../../packages/core/test/fixtures/messages.json")
            .parentFile.parentFile.parentFile.resolve("src/learned/model.json")
        if (ts.exists()) {
            val copy = javaClass.getResourceAsStream("/com/scamshield/core/learned-model.json")!!.readBytes()
            assertTrue("learned-model.json is stale: node --experimental-strip-types apps/android/tools/learned-golden.ts", ts.readBytes().contentEquals(copy))
        }
    }

    @Test fun everyEntryMatches() {
        val entries = golden.getValue("entries").jsonArray
        assertEquals(407, entries.size)
        for (e in entries) {
            val o = e.jsonObject
            val id = o.string("id")
            val text = o.string("text")
            assertEquals("$id tokens", o.getValue("tokens").jsonArray.map { it.jsonPrimitive.content }, learnedTokens(text))
            assertEquals("$id buckets", o.getValue("buckets").jsonPrimitive.int, learnedCounts(text, LEARNED_MODEL.buckets).counts.size)
            val r = learnedCheck(text)
            assertEquals("$id score", o.getValue("score").jsonPrimitive.double, r.score, 1e-6)
            val top = o.getValue("top").jsonArray.map { it.jsonObject }
            assertEquals("$id top size", top.size, r.top.size)
            for ((i, t) in top.withIndex()) {
                assertEquals("$id top $i text", t.string("text"), r.top[i].text)
                assertEquals("$id top $i kind", t.string("kind"), r.top[i].kind.wire)
                assertEquals("$id top $i weight", t.getValue("weight").jsonPrimitive.double, r.top[i].weight, 1e-6)
            }
        }
    }

    private fun learnedJson(l: LearnedInfo) = jObj(
        "score" to j(l.score), "threshold" to j(l.threshold), "flagged" to j(l.flagged), "used" to j(l.used),
        "top" to kotlinx.serialization.json.JsonArray(l.top.map { jObj("text" to j(it.text), "kind" to j(it.kind.wire), "weight" to j(it.weight)) }),
    )

    private fun view(r: CheckResult) = jObj(
        "verdict" to j(r.verdict.wire), "category" to j(r.category.wire), "confidence" to j(r.confidence), "advice" to j(r.advice),
        "redFlags" to j(r.redFlags.size), "learned" to (r.learned?.let { learnedJson(it) } ?: JsonNull),
    )

    @Test fun attachingIsIdentical() {
        assertEquals(attach.getValue("ships").jsonPrimitive.boolean, LEARNED_SHIPS)
        val cases = attach.getValue("cases").jsonArray
        assertEquals(391, cases.size)
        var lifted = 0
        for (e in cases) {
            val c = e.jsonObject
            val text = c.string("text")
            val base = rulesOnlyVerdict(analyzeHeuristics(text), 0)
            val l = learnedCheck(text)
            val safe = base.copy(verdict = Verdict.SAFE, category = ScamCategory.NONE, redFlags = emptyList(), reason = RulesReason.ORDINARY)
            val got = mapOf(
                "off" to view(applyLearned(base, l, LEARNED_SHIPS)),
                "safeOff" to view(applyLearned(safe, l, false)),
                "safeOn" to view(applyLearned(safe, l, true)),
            )
            for ((k, v) in got) assertTrue("${c.string("id")} $k\n want ${c.getValue(k)}\n got  $v", jsonEquals(c.getValue(k), v))
            if (c.obj("safeOn").obj("learned").getValue("used").jsonPrimitive.boolean) lifted++
        }
        assertTrue("the lift path is covered", lifted > 50)
    }

    /** checkMessage attaches `learned` on every path and never changes a verdict while the gate is closed. */
    @Test fun checkMessageAttachesLearnedAndNeverChangesTheVerdict() = runTest {
        val off = object : ModelAdapters {
            override suspend fun isOnDeviceAvailable() = false
            override suspend fun runOnDevice(prompt: String, schema: SchemaRef): OnDeviceText = error("not called")
            override suspend fun runHybrid(prompt: String, schema: SchemaRef): HybridText = error("not called")
            override suspend fun runCloud(prompt: String, schema: SchemaRef): ModelText = error("not called")
        }
        for (f in Fixtures.all + Fixtures.redteam) {
            val out = checkMessage(f.text, off, CheckOptions(cloudEscalationEnabled = false, now = { 0.0 }))
            assertNotNull(f.id, out.result.learned)
            val l = out.result.learned!!
            assertFalse(l.used)
            assertEquals(jsRound(learnedScore(f.text) * 10000) / 10000.0, l.score, 0.0)
            val withoutLearned = out.result.copy(learned = null)
            val h = analyzeHeuristics(f.text)
            if (h.needsModel && modelCanChangeVerdict(h)) assertEquals(f.id, rulesOnlyVerdict(h, 0).verdict, withoutLearned.verdict)
            else assertEquals(f.id, Verdict.SAFE, withoutLearned.verdict)
        }
    }
}
