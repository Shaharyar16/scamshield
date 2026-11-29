package com.scamshield.app.check

import com.scamshield.app.debugtools.FakeCloud
import com.scamshield.core.HybridText
import com.scamshield.core.InferenceSourceTag
import com.scamshield.core.ModelAdapters
import com.scamshield.core.ModelText
import com.scamshield.core.OnDeviceText
import com.scamshield.core.SchemaRef
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertFalse
import java.io.File

// ---- fakes ----

internal class FakeEnv(var status: NanoStatus, online: Boolean = true) : DeviceEnvironment {
    override val online = MutableStateFlow(online)
    override suspend fun nanoStatus() = status
}

internal class MemSettings(initial: Boolean?) : SettingsStore {
    val flow = MutableStateFlow(initial)
    override val askBeforeCloud = flow
    override suspend fun setAskBeforeCloud(value: Boolean) { flow.value = value }
}

/** Spy adapters: record every prompt; answers come from the debug fake cloud (schema-valid canned JSON). */
internal class SpyAdapters(var available: Boolean = false) : ModelAdapters {
    val onDevicePrompts = mutableListOf<String>()
    val hybridPrompts = mutableListOf<String>()
    val cloudPrompts = mutableListOf<String>()
    var onDevice: suspend (String) -> OnDeviceText = { OnDeviceText(FakeCloud.verdictJson(FakeCloud.messageOf(it)), InferenceSourceTag.ON_DEVICE) }
    var hybrid: suspend (String) -> HybridText = { HybridText(FakeCloud.answer(it, SchemaRef.VERDICT)) }
    var cloud: suspend (String) -> ModelText = { ModelText(FakeCloud.answer(it, SchemaRef.SECOND_OPINION)) }

    override suspend fun isOnDeviceAvailable() = available
    override suspend fun runOnDevice(prompt: String, schema: SchemaRef): OnDeviceText { onDevicePrompts += prompt; return onDevice(prompt) }
    override suspend fun runHybrid(prompt: String, schema: SchemaRef): HybridText { hybridPrompts += prompt; return hybrid(prompt) }
    override suspend fun runCloud(prompt: String, schema: SchemaRef): ModelText { cloudPrompts += prompt; return cloud(prompt) }
}

internal data class Fx(val id: String, val label: String, val text: String, val pii: List<String>)

internal val FIXTURES: List<Fx> by lazy {
    val path = System.getProperty("scamshield.fixtures") ?: "../../../packages/core/test/fixtures/messages.json"
    Json.parseToJsonElement(File(path).readText(Charsets.UTF_8)).jsonArray.map { e ->
        val o = e.jsonObject
        Fx(
            o.getValue("id").jsonPrimitive.content, o.getValue("label").jsonPrimitive.content, o.getValue("text").jsonPrimitive.content,
            (o["pii"]?.jsonArray?.map { it.jsonPrimitive.content }) ?: emptyList(),
        )
    }
}

internal fun fx(id: String) = FIXTURES.first { it.id == id }

/** Same rule as leaks() in the core tests: names as whole words, numbers ignoring spaces and dashes. */
internal fun leaks(text: String, pii: String): Boolean {
    if (Regex("[0-9۰-۹@]").containsMatchIn(pii)) {
        fun norm(s: String) = s.replace(Regex("[\\s-]"), "").lowercase()
        return norm(text).contains(norm(pii))
    }
    return Regex("(?<![\\p{L}\\[])${Regex.escape(pii)}(?![\\p{L}\\]])", RegexOption.IGNORE_CASE).containsMatchIn(text)
}

internal val LONG_DIGITS = Regex("""\d{7,}""")

internal fun assertNoPii(prompt: String, f: Fx) {
    val block = FakeCloud.messageOf(prompt)
    for (p in f.pii) assertFalse("${f.id}: '$p' reached a cloud-capable adapter", leaks(block, p))
    assertFalse("${f.id}: a 7+ digit run reached a cloud-capable adapter: $block", LONG_DIGITS.containsMatchIn(block.replace(Regex("[\\s-]"), "")))
}

