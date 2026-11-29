package com.scamshield.core

// Port of packages/core/src/learned.ts (task 9.2b): the learned first check, a hashed TF-IDF + logistic-regression
// model trained offline on a public spam dataset (UCI SMS Spam Collection) plus invented Pakistani examples
// (docs/eval/LEARNED.md). Runs on the phone; nothing is sent anywhere. Information only while LEARNED_SHIPS is false.
//
// Byte-exact contract (header of learned.ts): ASCII-only lower-casing and digit folding over UTF-16 code units, word
// runs, "w|" / "b|" / "c|" features, FNV-1a over UTF-16 code units masked to the bucket count, sublinear tf * idf,
// L2 norm, sums in ascending bucket order, StrictMath.log / StrictMath.exp (fdlibm, as V8). The model is a copy of
// packages/core/src/learned/model.json, kept in sync by apps/android/tools/learned-golden.ts (check-parity fails if stale).

const val LEARNED_MAX_CHARS = 2000
const val LEARNED_MAX_TOKENS = 400

/** The trained model (integers: w and bias x 10000, idf x 1000). */
class LearnedModel(
    val version: String,
    val buckets: Int,
    val bias: Int,
    val idf: IntArray,
    val w: IntArray,
    /** Score at or above which the learned check calls a message "looks like spam". */
    val threshold: Double,
    /** Ship gate result (docs/eval/LEARNED.md): true only if the blend beat the rules. */
    val ships: Boolean,
)

enum class LearnedKind(val wire: String) { WORD("word"), PAIR("pair"), CHARS("chars") }

data class LearnedFeature(
    /** The feature with its kind prefix stripped: a word, a word pair "a b", or 3-5 characters (spaces = word edges). */
    val text: String,
    val kind: LearnedKind,
    /** Contribution to the score's logit (positive = looks more like spam). */
    val weight: Double,
)

data class LearnedResult(
    /** 0..1: how much the message looks like the spam / scam examples the model was trained on. */
    val score: Double,
    /** The n-grams that pushed the score up most (max 5). */
    val top: List<LearnedFeature>,
)

private fun isWordUnit(c: Int): Boolean =
    (c in 0x61..0x7a) || c == 0x30 || (c in 0x621..0x63a) || (c in 0x641..0x64a) || (c in 0x671..0x6d3) || c == 0x6d5

/** Step 1 of the contract. */
fun normalizeForLearned(text: String): String {
    val s = if (text.length > LEARNED_MAX_CHARS) text.substring(0, LEARNED_MAX_CHARS) else text
    val out = StringBuilder(s.length)
    for (ch in s) {
        var c = ch.code
        if (c in 0x41..0x5a) c += 0x20
        else if ((c in 0x30..0x39) || (c in 0x660..0x669) || (c in 0x6f0..0x6f9)) c = 0x30
        else if (c == 0x64a || c == 0x649) c = 0x6cc
        else if (c == 0x643) c = 0x6a9
        else if ((c in 0x64b..0x65f) || c == 0x670 || c == 0x640 || (c in 0x200b..0x200f) || c == 0xfeff || c == 0xad) continue
        out.append(c.toChar())
    }
    return out.toString()
}

/** Steps 1-2: the tokens of a message. */
fun learnedTokens(text: String): List<String> {
    val s = normalizeForLearned(text)
    val out = ArrayList<String>()
    var start = -1
    for (i in 0..s.length) {
        val w = i < s.length && isWordUnit(s[i].code)
        if (w && start < 0) start = i
        else if (!w && start >= 0) {
            out.add(s.substring(start, i))
            start = -1
            if (out.size == LEARNED_MAX_TOKENS) break
        }
    }
    return out
}

/** Step 3: feature strings, in emission order. */
fun learnedFeatures(tokens: List<String>): List<String> {
    val out = ArrayList<String>(tokens.size * 16)
    for (t in tokens) out.add("w|$t")
    for (i in 0 until tokens.size - 1) out.add("b|${tokens[i]} ${tokens[i + 1]}")
    for (t in tokens) {
        val p = " $t "
        for (n in 3..5) {
            var i = 0
            while (i + n <= p.length) { out.add("c|" + p.substring(i, i + n)); i++ }
        }
    }
    return out
}

/** Step 4: FNV-1a (32-bit) over UTF-16 code units, masked to the bucket count (a power of two). */
fun learnedBucket(feature: String, buckets: Int): Int {
    var h = 0x811c9dc5.toInt()
    for (ch in feature) h = (h xor ch.code) * 0x01000193
    return h and (buckets - 1)
}

/** Bucket counts plus, per bucket, the first feature (emission order) that fell in it. */
class LearnedCounts(val counts: Map<Int, Int>, val first: Map<Int, String>)

fun learnedCounts(text: String, buckets: Int): LearnedCounts {
    val counts = HashMap<Int, Int>()
    val first = HashMap<Int, String>()
    for (f in learnedFeatures(learnedTokens(text))) {
        val b = learnedBucket(f, buckets)
        counts[b] = (counts[b] ?: 0) + 1
        if (b !in first) first[b] = f
    }
    return LearnedCounts(counts, first)
}

/** Steps 5-6 with any model. */
fun learnedScoreWith(m: LearnedModel, text: String): LearnedResult {
    val (counts, first) = learnedCounts(text, m.buckets).let { it.counts to it.first }
    val keys = counts.keys.filter { m.idf[it] > 0 }.sorted()
    val xs = DoubleArray(keys.size) { i -> (1 + StrictMath.log(counts.getValue(keys[i]).toDouble())) * (m.idf[keys[i]] / 1000.0) }
    var sq = 0.0
    for (x in xs) sq += x * x
    val norm = StrictMath.sqrt(sq)
    var z = m.bias / 10000.0
    val contrib = ArrayList<Pair<String, Double>>()
    if (norm > 0) {
        for (i in keys.indices) {
            val c = (m.w[keys[i]] / 10000.0) * (xs[i] / norm)
            z += c
            if (c > 0) contrib.add((first[keys[i]] ?: "") to c)
        }
    }
    val score = 1 / (1 + StrictMath.exp(-z))
    val top = contrib
        .sortedWith(compareByDescending<Pair<String, Double>> { it.second }.thenBy { it.first })
        .take(5)
        .map { (f, c) ->
            val kind = when (f.firstOrNull()) { 'w' -> LearnedKind.WORD; 'b' -> LearnedKind.PAIR; else -> LearnedKind.CHARS }
            LearnedFeature(if (f.length >= 2) f.substring(2) else "", kind, c)
        }
    return LearnedResult(score, top)
}

/**
 * Reads model.json. Hand-rolled for its fixed shape (two long integer arrays), so loading the 286 KB file on a phone
 * takes milliseconds and builds no JSON tree.
 */
fun parseLearnedModel(json: String): LearnedModel {
    fun scalar(key: String): String {
        val m = Regex(""""$key"\s*:\s*("([^"]*)"|[^,}\]]+)""").find(json) ?: error("model.json: no $key")
        return m.groupValues[2].ifEmpty { m.groupValues[1].trim() }
    }
    fun ints(key: String): IntArray {
        val start = json.indexOf("\"$key\"").also { require(it >= 0) { "model.json: no $key" } }
        val open = json.indexOf('[', start)
        val close = json.indexOf(']', open)
        val out = ArrayList<Int>(32768)
        var i = open + 1
        while (i < close) {
            while (i < close && (json[i] == ',' || json[i].isWhitespace())) i++
            if (i >= close) break
            var j = i
            if (json[j] == '-') j++
            while (j < close && json[j] in '0'..'9') j++
            out.add(json.substring(i, j).toInt())
            i = j
        }
        return out.toIntArray()
    }
    val buckets = scalar("buckets").toInt()
    val idf = ints("idf")
    val w = ints("w")
    require(Integer.bitCount(buckets) == 1 && idf.size == buckets && w.size == buckets) { "model.json: bad sizes" }
    return LearnedModel(scalar("version"), buckets, scalar("bias").toInt(), idf, w, scalar("threshold").toDouble(), scalar("ships") == "true")
}

/** The bundled model (resource copy of packages/core/src/learned/model.json). Loaded on first use. */
val LEARNED_MODEL: LearnedModel by lazy {
    val bytes = LearnedModel::class.java.getResourceAsStream("/com/scamshield/core/learned-model.json")?.use { it.readBytes() }
        ?: error("learned-model.json missing from :core resources")
    parseLearnedModel(bytes.toString(Charsets.UTF_8))
}

/** Score at or above which the learned check says "looks like spam" (model.json `threshold`). */
val LEARNED_THRESHOLD: Double get() = LEARNED_MODEL.threshold

/** Whether the learned check may change a verdict (ship gate). False = information only. */
val LEARNED_SHIPS: Boolean get() = LEARNED_MODEL.ships

/** The learned check on this device: score (0..1) plus the n-grams that pushed it up. Local only. */
fun learnedCheck(text: String): LearnedResult = learnedScoreWith(LEARNED_MODEL, text)

fun learnedScore(text: String): Double = learnedCheck(text).score

data class LearnedBlend(val verdict: Verdict, val used: Boolean)

/**
 * The only way the learned check may change a verdict: a "safe" from the rules becomes "suspicious" when the score
 * reaches the threshold AND the ship gate passed. Never creates "scam", never lowers anything.
 */
fun blendLearned(verdict: Verdict, score: Double, ships: Boolean = LEARNED_SHIPS, threshold: Double = LEARNED_THRESHOLD): LearnedBlend =
    if (ships && verdict == Verdict.SAFE && score >= threshold) LearnedBlend(Verdict.SUSPICIOUS, true) else LearnedBlend(verdict, false)
