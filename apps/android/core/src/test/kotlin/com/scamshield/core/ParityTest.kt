package com.scamshield.core

import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * Parity with packages/core. The golden (core/src/test/resources/parity/golden.json) is written by
 * apps/android/tools/parity-golden.ts from the TypeScript core; `node apps/android/tools/check-parity.mjs`
 * fails when it is stale. This test replays every fixture through the Kotlin port and requires identical
 * results for stage 0, masking, link checks, sanitising, prompts and three router scenarios.
 */
class ParityTest {
    private val golden: JsonObject by lazy {
        val text = javaClass.getResourceAsStream("/parity/golden.json")!!.readBytes().toString(Charsets.UTF_8)
        Json.parseToJsonElement(text).jsonObject
    }
    private val entries: List<JsonObject> by lazy { golden.getValue("fixtures").jsonArray.map { it.jsonObject } }

    @Test
    fun secondOpinionPromptInUrdu() {
        // QA8B-P2-09: the cloud second opinion answers in the UI language; same prompt bytes as TS.
        assertEquals(
            golden.getValue("secondOpinionPromptUr").jsonPrimitive.content,
            secondOpinionPrompt("Pay [PHONE_1] to [PERSON_1] now", "scam", "courier_fee", UiLang.UR),
        )
    }

    @Test
    fun urduReplyGuard() {
        // Real-world QA 2026-11-30: Urdu second opinions never show Roman Urdu, English or internal ids.
        val samples = listOf(
            UrduReplyFields("Yeh aik account_blocked scam hai.", "Scam karne wale bank ya mobile wallet ka naam lekar darate hain.", listOf("PIN kisi ko na batayein.", "اپنا PIN کسی کو نہ بتائیں۔"), listOf("Report the number to PTA")),
            UrduReplyFields("یہ جعلی پیغام ہے۔", "Ahmed Raza کے نام سے آیا یہ پیغام جعلی ہے، WhatsApp پر OTP نہ بتائیں۔", listOf("[PERSON_1] کو اُس نمبر پر فون کریں جو آپ کے پاس ہے۔"), listOf("اس نمبر کی شکایت PTA کو کریں۔")),
            UrduReplyFields("", "یہ fake_prize ہے", emptyList(), emptyList()),
            UrduReplyFields("This is a fake message.", "Do not share your PIN.", listOf("Delete it.", "Call your bank."), listOf("Complain to FIA", "Tell your bank")),
        )
        val cases = golden.getValue("urduReply").jsonArray.map { it.jsonObject }
        assertEquals(ScamCategory.entries.size * 3 * samples.size, cases.size)
        for (c in cases) {
            val smp = samples[c.getValue("sample").jsonPrimitive.content.toInt()]
            val ignore = c.getValue("ignore").jsonArray.map { it.jsonPrimitive.content }
            val v = Verdict.of(c.string("verdict"))!!
            val cat = ScamCategory.of(c.string("category"))!!
            val got = guardUrduReply(smp, v, cat, ignore)
            val want = c.getValue("out").jsonObject
            val label = "${c.string("verdict")}/${c.string("category")}/${c.getValue("sample")}"
            assertEquals(label, want.string("title"), got.title)
            assertEquals(label, want.string("explanation"), got.explanation)
            assertEquals(label, want.getValue("steps").jsonArray.map { it.jsonPrimitive.content }, got.steps)
            assertEquals(label, want.getValue("reportTo").jsonArray.map { it.jsonPrimitive.content }, got.reportTo)
            assertEquals(label, want.getValue("replaced").jsonArray.map { it.jsonPrimitive.content }, got.replaced)
        }
        for (f in golden.getValue("urduField").jsonArray.map { it.jsonObject }) {
            assertEquals(f.string("t"), f.getValue("ok").jsonPrimitive.content.toBoolean(), isUrduField(f.string("t")))
        }
    }

    @Test
    fun goldenCoversEveryFixtureWithTheSameText() {
        val fixtures = Fixtures.all
        assertEquals("fixture count (regenerate the golden: node --experimental-strip-types apps/android/tools/parity-golden.ts)", fixtures.size, entries.size)
        for ((f, g) in fixtures.zip(entries)) {
            assertEquals("fixture order", f.id, g.string("id"))
            assertEquals("${f.id}: text changed since the golden was written", f.text, g.string("text"))
        }
        assertEquals(PROMPT_VERSION, golden.string("promptVersion"))
    }

    @Test
    fun everyFixtureMatchesTheTypeScriptCore() {
        val keywords = golden.getValue("keywords").jsonArray.map { it.jsonPrimitive.content }
        val diffs = mutableListOf<String>()
        var compared = 0
        for (g in entries) {
            val id = g.string("id")
            val text = g.string("text")
            val actual = runBlocking { kotlinView(g, text, keywords) }
            for ((field, value) in actual) {
                compared++
                val expected = g[field] ?: JsonNull
                if (!jsonEquals(expected, value)) diffs.add("$id.$field\n    TS: $expected\n    KT: $value")
            }
        }
        if (diffs.isNotEmpty()) fail("${diffs.size} of $compared fields differ from the TS core:\n" + diffs.take(25).joinToString("\n"))
        assertTrue(compared > 0)
        println("Parity: ${entries.size} fixtures, $compared fields identical to the TS core.")
    }

    private val redteam: List<JsonObject> by lazy { golden.getValue("redteam").jsonArray.map { it.jsonObject } }

    @Test
    fun goldenCoversEveryRedTeamMessageWithTheSameText() {
        val fixtures = Fixtures.redteam
        assertEquals("red-team count (regenerate the golden: node --experimental-strip-types apps/android/tools/parity-golden.ts)", fixtures.size, redteam.size)
        assertEquals(421, fixtures.size)
        for ((f, g) in fixtures.zip(redteam)) {
            assertEquals("red-team order", f.id, g.string("id"))
            assertEquals("${f.id}: text changed since the golden was written", f.text, g.string("text"))
        }
    }

    /** RT1: stage 0 (with and without keywords), the rules verdict, names and masking for all 421 red-team messages. */
    @Test
    fun everyRedTeamMessageMatchesTheTypeScriptCore() {
        val keywords = golden.getValue("keywords").jsonArray.map { it.jsonPrimitive.content }
        val diffs = mutableListOf<String>()
        var compared = 0
        for (g in redteam) {
            val id = g.string("id")
            val text = g.string("text")
            val h = analyzeHeuristics(text)
            val actual = linkedMapOf(
                "heuristics" to heur(h),
                "heuristicsKw" to heur(analyzeHeuristics(text, keywords)),
                "rules" to rulesVerdict(h).let { jObj("verdict" to j(it.verdict.wire), "confidence" to j(it.confidence), "category" to j(it.category.wire)) },
                "stage0" to j(stage0Verdict(text).wire),
                "rulesOnly" to resultView(rulesOnlyVerdict(h, 0)),
                "names" to jStrings(detectNames(text)),
                "mask" to redaction(maskText(text)),
            )
            for ((field, value) in actual) {
                compared++
                val expected = g[field] ?: JsonNull
                if (!jsonEquals(expected, value)) diffs.add("$id.$field\n    TS: $expected\n    KT: $value")
            }
        }
        if (diffs.isNotEmpty()) fail("${diffs.size} of $compared red-team fields differ from the TS core:\n" + diffs.take(25).joinToString("\n"))
        println("Parity: ${redteam.size} red-team messages, $compared fields identical to the TS core.")
    }

    /** The RT1 trigger, the exact message a real budget phone missed: a scam from the rules alone. */
    @Test
    fun realPhoneWhatsAppCodePrizeIsAScamFromRulesAlone() {
        val text = "you just won 10000rs!\nto collect them tell us the code that has been sent to your whatsapp"
        val h = analyzeHeuristics(text)
        assertTrue("prize in ${h.signals}", "prize" in h.signals)
        assertTrue("whatsapp_code in ${h.signals}", "whatsapp_code" in h.signals)
        assertTrue("credential_ask is folded into whatsapp_code", "credential_ask" !in h.signals)
        assertEquals(0.6, h.score, 1e-9)
        assertEquals(Verdict.SCAM, stage0Verdict(text))
        assertEquals(ScamCategory.FAKE_PRIZE, rulesVerdict(h).category)
        val quotes = h.matches.associate { it.signal to it.quote }
        assertEquals("you just won 10000rs", quotes["prize"])
        assertEquals("tell us the code", quotes["whatsapp_code"])
        assertEquals("Asks for a code that came by WhatsApp or SMS.", SIGNAL_LABEL["whatsapp_code"])
    }

    @Test
    fun whatsappCodeSkipsGenuineNoticesMapPinsAndWifi() {
        for (safe in listOf(
            "Your WhatsApp code: 000-482. Don't share this code with others",
            "drop a pin location for the dinner place",
            "wifi ka password bata do yaar",
            "send me the code for lab 3",
        )) assertTrue("$safe -> ${analyzeHeuristics(safe).signals}", "whatsapp_code" !in analyzeHeuristics(safe).signals)
        // The code-first Roman Urdu form (TS: urgency, verify_update, whatsapp_code; 0.65).
        val ru = analyzeHeuristics("Aapka whatsapp verify karna hai, jo code aya hai wo bata dein abhi")
        assertEquals(listOf("urgency", "verify_update", "whatsapp_code"), ru.signals)
        assertEquals(Verdict.SCAM, stage0Verdict("Aapka whatsapp verify karna hai, jo code aya hai wo bata dein abhi"))
    }

    // ---------------------------------------------------------------------------------------------

    private suspend fun kotlinView(g: JsonObject, text: String, keywords: List<String>): Map<String, JsonElement> {
        val h = analyzeHeuristics(text)
        val mask = maskText(text)
        val named = g.obj("maskNamed")
        val names = named.getValue("names").jsonArray.map { it.jsonPrimitive.content }
        val hidden = named.getValue("hidden").jsonArray.map { it.jsonPrimitive.content }
        val maskNamed = maskText(text, names, hidden)

        val out = linkedMapOf<String, JsonElement>()
        out["heuristics"] = heur(h)
        out["heuristicsKw"] = heur(analyzeHeuristics(text, keywords))
        out["rules"] = rulesVerdict(h).let { jObj("verdict" to j(it.verdict.wire), "confidence" to j(it.confidence), "category" to j(it.category.wire)) }
        out["stage0"] = j(stage0Verdict(text).wire)
        out["rulesOnly"] = resultView(rulesOnlyVerdict(h, 0))
        out["names"] = jStrings(detectNames(text))
        out["mask"] = redaction(mask)
        out["maskNamed"] = JsonObject(linkedMapOf("names" to jStrings(names), "hidden" to jStrings(hidden)) + redaction(maskNamed))
        out["redactPlain"] = redaction(redact(text))
        out["residual"] = jStrings(residualNameRisk(mask.masked))
        out["looksMasked"] = j(looksMaskedForUpload(mask.masked))
        out["containsPiiRaw"] = j(containsPii(text, maskNamed.map))
        out["containsPiiMasked"] = j(containsPii(maskNamed.masked, maskNamed.map))
        out["unmasked"] = j(unmask(maskNamed.masked, maskNamed.map))
        out["truncated"] = truncateMasked(mask.masked, 80).let { jObj("text" to j(it.text), "truncated" to j(it.truncated)) }
        out["links"] = JsonArray(findLinks(text).map { l ->
            val c = analyzeLink(l, null) { 0.0 }
            jObj("link" to j(l), "domain" to j(domainOf(l)), "check" to jObj(
                "domain" to j(c.domain), "risk" to j(c.risk.wire),
                "reasons" to JsonArray(c.reasons.map { jObj("id" to j(it.id.wire), "detail" to j(it.detail)) }),
                "score" to j(c.score),
            ))
        })
        out["sanitized"] = j(stripUnverifiedContacts("Call 0300 0000111 or *786# or visit help.example.com, send Rs 5,000 by 2026.", text))
        out["tidy"] = j(tidySentence(jsSlice(text, 0, 60)))

        // Scenario A: Nano unavailable -> masked hybrid with the recorded reply.
        val a = g.obj("scenarioHybrid")
        val replyA = a.string("reply")
        val extraA = a.getValue("extraNames").jsonArray.map { it.jsonPrimitive.content }
        val recA = Recorder(available = false, reply = replyA, cloudReply = "{}")
        val outA = runCatching { checkMessage(text, recA, CheckOptions(now = { 0.0 }, extraNames = extraA)) }
        out["scenarioHybrid"] = JsonObject(linkedMapOf(
            "reply" to j(replyA), "extraNames" to jStrings(extraA), "prompts" to jStrings(recA.hybrid), "onDeviceCalls" to j(recA.onDevice.size),
        ) + outA.fold(
            { mapOf("result" to resultView(it.result), "names" to jStrings(it.names)) },
            { mapOf("error" to j(it::class.simpleName)) },
        ))

        // Scenario B: Nano available -> on-device verdict.
        val b = g.obj("scenarioOnDevice")
        val replyB = b.string("reply")
        val recB = Recorder(available = true, reply = replyB, cloudReply = "{}")
        val outB = checkMessage(text, recB, CheckOptions(now = { 0.0 }))
        out["scenarioOnDevice"] = jObj(
            "reply" to j(replyB), "prompts" to jStrings(recB.onDevice), "hybridCalls" to j(recB.hybrid.size),
            "result" to resultView(outB.result), "names" to jStrings(outB.names),
            "escalate" to j(shouldEscalate(outB.result)), "escalateLow" to j(shouldEscalate(outB.result, CheckOptions(escalationThreshold = 0.95))),
        )

        // Scenario C: second opinion on B.
        val c = g.obj("scenarioSecond")
        val replyC = c.string("reply")
        val extraC = c.getValue("extraNames").jsonArray.map { it.jsonPrimitive.content }
        val recC = Recorder(available = true, reply = "{}", cloudReply = replyC)
        val op = runCatching { secondOpinion(text, outB.result, outB.names, recC, CheckOptions(now = { 0.0 }, extraNames = extraC)) }
        out["scenarioSecond"] = JsonObject(linkedMapOf(
            "reply" to j(replyC), "extraNames" to jStrings(extraC), "prompts" to jStrings(recC.cloud),
        ) + op.fold(
            {
                mapOf("result" to jObj(
                    "verdict" to j(it.verdict.wire), "confidence" to j(it.confidence), "category" to j(it.category.wire),
                    "title" to j(it.title), "explanation" to j(it.explanation), "steps" to jStrings(it.steps), "reportTo" to jStrings(it.reportTo),
                    "maskedPayload" to j(it.maskedPayload), "stage" to j(it.stage),
                ))
            },
            { mapOf("error" to j(it::class.simpleName)) },
        ))
        return out
    }

    private fun heur(h: HeuristicResult) = jObj(
        "score" to j(h.score), "signals" to jStrings(h.signals), "needsModel" to j(h.needsModel), "risk" to j(h.risk), "script" to j(h.script),
        "language" to j(h.language.wire),
        "matches" to JsonArray(h.matches.map { jObj("signal" to j(it.signal), "quote" to j(it.quote)) }),
        "candidates" to JsonArray(h.candidates.map {
            jObj("signal" to j(it.signal), "quote" to j(it.quote), "index" to j(it.index),
                "span" to (it.span?.let { s -> JsonArray(listOf(j(s.first), j(s.second))) } ?: JsonNull))
        }),
    )

    private fun redaction(r: Redaction) = jObj(
        "masked" to j(r.masked),
        "map" to JsonArray(r.map.map { (k, v) -> JsonArray(listOf(j(k), j(v))) }),
        "counts" to JsonArray(r.counts.map { (k, v) -> JsonArray(listOf(j(k.name), j(v))) }),
    )

    private fun resultView(r: CheckResult) = jObj(
        "verdict" to j(r.verdict.wire), "confidence" to j(r.confidence), "category" to j(r.category.wire),
        "redFlags" to JsonArray(r.redFlags.map { jObj("quote" to j(it.quote), "reason" to j(it.reason)) }),
        "advice" to j(r.advice), "language" to j(r.language.wire), "source" to j(r.source.wire),
        "signals" to jStrings(r.signals), "stage" to j(r.stage),
        "sentToCloud" to j(r.sentToCloud), "reason" to j(r.reason?.wire),
        "calibrated" to (r.calibrated?.let { jObj("from" to j(it.from.wire), "to" to j(it.to.wire), "reason" to j(it.reason.wire)) } ?: JsonNull),
    )
}

/** Fake adapters that record every prompt and replay fixed replies. */
class Recorder(
    private val available: Boolean,
    private val reply: String,
    private val cloudReply: String,
    private val onDeviceThrows: Boolean = false,
    private val onDeviceSource: InferenceSourceTag = InferenceSourceTag.ON_DEVICE,
    private val hybridRanOnDevice: Boolean = false,
) : ModelAdapters {
    val onDevice = mutableListOf<String>()
    val hybrid = mutableListOf<String>()
    val cloud = mutableListOf<String>()

    override suspend fun isOnDeviceAvailable(): Boolean = available
    override suspend fun runOnDevice(prompt: String, schema: SchemaRef): OnDeviceText {
        onDevice.add(prompt)
        if (!available) throw IllegalStateException("runOnDevice called while on-device is unavailable")
        if (onDeviceThrows) throw RuntimeException("session crashed")
        return OnDeviceText(reply, onDeviceSource)
    }
    override suspend fun runHybrid(prompt: String, schema: SchemaRef): HybridText { hybrid.add(prompt); return HybridText(reply, hybridRanOnDevice) }
    override suspend fun runCloud(prompt: String, schema: SchemaRef): ModelText { cloud.add(prompt); return ModelText(cloudReply) }
}
