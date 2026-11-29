package com.scamshield.app.debugtools

import com.scamshield.core.HybridText
import com.scamshield.core.ModelAdapters
import com.scamshield.core.ModelText
import com.scamshield.core.OnDeviceText
import com.scamshield.core.ScamCategory
import com.scamshield.core.SchemaRef
import com.scamshield.core.Verdict
import com.scamshield.core.analyzeHeuristics
import com.scamshield.core.nextStepFor
import com.scamshield.core.rulesVerdict
import com.scamshield.core.signalLabel
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

enum class FakeCloudMode(val wire: String) {
    ON("on"), OFF("off"), LIMIT("limit"), BUSY("busy");

    companion object {
        fun parse(v: String?): FakeCloudMode? = when (v?.trim()?.lowercase()) {
            "on", "true", "1" -> ON
            "off", "false", "0", "real" -> OFF
            "limit", "quota", "daily" -> LIMIT
            "busy", "429" -> BUSY
            else -> null
        }
    }
}

/** Thrown by the fake cloud in LIMIT / BUSY mode. The message looks like the SDK's 429 so the app classifies it. */
class FakeQuotaException(message: String) : RuntimeException(message)

/**
 * Debug-only stand-in for the cloud side of the adapters (PREFER_ON_DEVICE fallback and ONLY_IN_CLOUD).
 * isOnDeviceAvailable / runOnDevice go to the real ONLY_ON_DEVICE model (nothing leaves the phone there).
 * The canned answers are schema-valid (the fields of VerdictOutput / SecondOpinionOutput) and are built from the
 * MASKED prompt core sends, so placeholders like [PERSON_1] come back and core swaps them back on the phone.
 */
class FakeCloudAdapters(
    private val real: ModelAdapters,
    private val mode: () -> FakeCloudMode,
    private val hybridDelayMs: Long = 1_600,
    private val cloudDelayMs: Long = 2_200,
) : ModelAdapters {
    override suspend fun isOnDeviceAvailable(): Boolean = real.isOnDeviceAvailable()
    override suspend fun runOnDevice(prompt: String, schema: SchemaRef): OnDeviceText = real.runOnDevice(prompt, schema)

    override suspend fun runHybrid(prompt: String, schema: SchemaRef): HybridText {
        val m = mode()
        if (m == FakeCloudMode.OFF) return real.runHybrid(prompt, schema)
        delay(hybridDelayMs)
        fail(m)
        return HybridText(FakeCloud.answer(prompt, schema), ranOnDevice = false)
    }

    override suspend fun runCloud(prompt: String, schema: SchemaRef): ModelText {
        val m = mode()
        if (m == FakeCloudMode.OFF) return real.runCloud(prompt, schema)
        delay(cloudDelayMs)
        fail(m)
        return ModelText(FakeCloud.answer(prompt, schema))
    }

    private fun fail(m: FakeCloudMode) {
        if (m == FakeCloudMode.LIMIT) throw FakeQuotaException("[429] Quota exceeded: GenerateRequestsPerDayPerProjectPerModel-FreeTier (simulated)")
        if (m == FakeCloudMode.BUSY) throw FakeQuotaException("[429] Resource exhausted: too many requests per minute (simulated)")
    }
}

/** Canned, schema-valid answers derived from the masked prompt (stage-0 rules run on the masked text). */
object FakeCloud {
    private val BLOCK = Regex("\"\"\"\\n([\\s\\S]*)\\n\"\"\"")
    private val PERSON = Regex("""\[PERSON_\d+]""")

    fun messageOf(prompt: String): String = BLOCK.find(prompt)?.groupValues?.get(1) ?: prompt

    fun answer(prompt: String, schema: SchemaRef): String = when (schema) {
        SchemaRef.VERDICT -> verdictJson(messageOf(prompt))
        SchemaRef.SECOND_OPINION -> secondOpinionJson(messageOf(prompt))
    }

    private fun s(v: String) = JsonPrimitive(v)
    private fun arr(items: List<String>) = JsonArray(items.map(::s))

    fun verdictJson(masked: String): String {
        val h = analyzeHeuristics(masked)
        val rv = rulesVerdict(h)
        val confidence = when (rv.verdict) {
            Verdict.SCAM -> maxOf(rv.confidence, 0.9)
            Verdict.SUSPICIOUS -> 0.62
            Verdict.SAFE -> 0.86
        }
        val flags = if (rv.verdict == Verdict.SAFE) emptyList() else h.matches.take(4).map {
            JsonObject(mapOf("quote" to s(it.quote), "reason" to s(signalLabel(it.signal))))
        }
        return JsonObject(
            mapOf(
                "verdict" to s(rv.verdict.wire),
                "confidence" to JsonPrimitive(confidence),
                "category" to s(rv.category.wire),
                "redFlags" to JsonArray(flags),
                "advice" to s(nextStepFor(rv.verdict, rv.category) ?: "No action needed."),
                "names" to JsonArray(emptyList()),
                "language" to s(h.language.wire),
            ),
        ).toString()
    }

    private data class Canned(val title: String, val explanation: String, val steps: List<String>)

    fun secondOpinionJson(masked: String): String {
        val h = analyzeHeuristics(masked)
        val rv = rulesVerdict(h)
        val who = PERSON.find(masked)?.value
        val c = when (rv.category) {
            ScamCategory.FAMILY_EMERGENCY -> Canned(
                "This is a “family emergency” scam.",
                "Someone pretends to be ${who ?: "a relative"} using a new number, then makes you panic so you send money before checking. " +
                    "Asking you not to call is the giveaway: a real call would expose them.",
                listOf(
                    "Call ${who ?: "them"} on the number you already have, even if the message says not to.",
                    "If there is no answer, call someone who is with them or another family member.",
                    "Ask a question only ${who ?: "they"} would know the answer to.",
                    "Don’t send money until you have heard their voice.",
                ),
            )
            ScamCategory.FAKE_PRIZE -> Canned(
                "This is a fake prize message.",
                "Nobody gives away money by text message and then asks for your CNIC or a code. The code they want lets them take over your account or wallet.",
                listOf("Don’t reply and don’t share any code or your CNIC.", "Delete the message.", "If you already shared a code, call your bank or wallet on the number printed on your card."),
            )
            ScamCategory.ACCOUNT_BLOCKED -> Canned(
                "This is a fake “account blocked” message.",
                "It scares you with a deadline so you open the link and type your PIN. Real banks and wallets never ask for your PIN by message.",
                listOf("Don’t open the link.", "Never type your PIN or a code where a message asks for it.", "Open your wallet or bank app yourself to check your account."),
            )
            ScamCategory.COURIER_FEE -> Canned(
                "This is a fake courier fee.",
                "It asks for a small fee to release a parcel. The link takes your card details or your money.",
                listOf("Don’t pay anything through the link.", "Track the parcel yourself on the courier’s own app or website."),
            )
            ScamCategory.FAKE_JOB -> Canned(
                "This is a fake job offer.",
                "It promises easy money, then asks for a joining fee or your details. Real employers don’t charge you to start work.",
                listOf("Don’t pay any fee.", "Don’t share your CNIC or bank details.", "Look the company up yourself before replying."),
            )
            ScamCategory.FAKE_PAYMENT -> Canned(
                "This is fake payment proof.",
                "A screenshot can be edited in seconds. The money is not real until it shows in your own account.",
                listOf("Open your own wallet or bank app and check your balance.", "Don’t send anything back until the money is there."),
            )
            ScamCategory.INVESTMENT -> Canned(
                "This is a too-good-to-be-true investment.",
                "Guaranteed or very high profit is the classic sign. Early payouts are used to make you send more.",
                listOf("Don’t send money.", "Talk to someone you trust before you invest anything."),
            )
            ScamCategory.PHISHING_LINK -> Canned(
                "This link goes to a fake website.",
                "The address copies a real name with extra words, so it looks real at a glance. Anything you type there goes to the scammer.",
                listOf("Don’t open the link.", "If you need the website, type its address yourself."),
            )
            ScamCategory.OTHER -> Canned(
                "This message has warning signs.",
                "It has some signs that scams use. Check with the person or company yourself before you do anything it asks.",
                listOf("Don’t send money or codes yet.", "Check with the person or company on a number you already trust."),
            )
            ScamCategory.NONE -> Canned(
                "This looks like an ordinary message.",
                "It doesn’t ask for money, codes or personal details, and it has no risky links.",
                listOf("No action needed.", "If anything about it surprises you, check with the sender another way."),
            )
        }
        return JsonObject(
            mapOf(
                "verdict" to s(rv.verdict.wire),
                "confidence" to JsonPrimitive(if (rv.verdict == Verdict.SCAM) 0.93 else 0.7),
                "category" to s(rv.category.wire),
                "title" to s(c.title),
                "explanation" to s(c.explanation),
                "steps" to arr(c.steps),
                "reportTo" to arr(listOf("Report the number to PTA")),
            ),
        ).toString()
    }
}
