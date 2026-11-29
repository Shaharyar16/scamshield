package com.scamshield.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File

/** A fixture from packages/core/test/fixtures/messages.json (read in place: one source of truth). */
data class Fixture(val id: String, val label: String, val category: String?, val lang: String?, val text: String, val pii: List<String>)

object Fixtures {
    val all: List<Fixture> by lazy { load(System.getProperty("scamshield.fixtures") ?: "../../../packages/core/test/fixtures/messages.json") }

    /** The RT1 red team, packages/core/test/fixtures/redteam.json (171 scams, 100 tricky safes). */
    val redteam: List<Fixture> by lazy { load(System.getProperty("scamshield.redteam") ?: "../../../packages/core/test/fixtures/redteam.json") }

    private fun load(path: String): List<Fixture> =
        Json.parseToJsonElement(File(path).readText(Charsets.UTF_8)).jsonArray.map { e ->
            val o = e.jsonObject
            Fixture(
                id = o.getValue("id").jsonPrimitive.content,
                label = o.getValue("label").jsonPrimitive.content,
                category = (o["category"] as? JsonPrimitive)?.content,
                lang = (o["lang"] as? JsonPrimitive)?.content,
                text = o.getValue("text").jsonPrimitive.content,
                pii = (o["pii"] as? JsonArray)?.map { it.jsonPrimitive.content } ?: emptyList(),
            )
        }
}

private val NUMBERISH = Regex("[0-9۰-۹@]")
private val SPACE_DASH = Regex("[\\s-]")

/** Same as leaks() in packages/core/test/harness.ts: names as whole words, numbers ignoring spaces/dashes. */
fun leaks(text: String, pii: String): Boolean {
    if (NUMBERISH.containsMatchIn(pii)) {
        fun norm(s: String) = s.replace(SPACE_DASH, "").lowercase()
        return norm(text).contains(norm(pii))
    }
    return jsRegex("""(?<![\p{L}\[])${escapeRe(pii)}(?![\p{L}\]])""", "iu").containsMatchIn(text)
}

/** The message block inside a verdict / second-opinion prompt (same as messageBlock() in harness.ts). */
fun messageBlock(prompt: String): String {
    val m = Regex("\"\"\"\\n([\\s\\S]*)\\n\"\"\"").find(prompt)
    return m?.groupValues?.get(1) ?: prompt
}

// ---- JSON helpers for the parity comparison ----

fun j(v: String?): JsonElement = if (v == null) JsonNull else JsonPrimitive(v)
fun j(v: Number): JsonElement = JsonPrimitive(v)
fun j(v: Boolean): JsonElement = JsonPrimitive(v)
fun jStrings(v: List<String>): JsonElement = JsonArray(v.map { JsonPrimitive(it) })
fun jObj(vararg pairs: Pair<String, JsonElement>): JsonObject = JsonObject(linkedMapOf(*pairs))

/** Structural equality where numbers compare as doubles (2 == 2.0) and key order does not matter. */
fun jsonEquals(a: JsonElement, b: JsonElement): Boolean = when {
    a is JsonNull || b is JsonNull -> a is JsonNull && b is JsonNull
    a is JsonObject && b is JsonObject -> a.keys == b.keys && a.keys.all { jsonEquals(a.getValue(it), b.getValue(it)) }
    a is JsonArray && b is JsonArray -> a.size == b.size && a.indices.all { jsonEquals(a[it], b[it]) }
    a is JsonPrimitive && b is JsonPrimitive -> when {
        a.isString || b.isString -> a.isString && b.isString && a.content == b.content
        a.booleanOrNull != null || b.booleanOrNull != null -> a.booleanOrNull == b.booleanOrNull
        else -> a.doubleOrNull == b.doubleOrNull
    }
    else -> false
}

fun JsonObject.obj(key: String): JsonObject = getValue(key).jsonObject
fun JsonObject.string(key: String): String = getValue(key).jsonPrimitive.content
