package com.scamshield.app.remote

import com.scamshield.app.check.CheckConfig
import com.scamshield.app.check.CheckController
import com.scamshield.app.check.FakeEnv
import com.scamshield.app.check.MemSettings
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.check.SpyAdapters
import com.scamshield.app.check.fx
import com.scamshield.core.PROMPT_VERSION
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

@OptIn(ExperimentalCoroutinesApi::class)
class RemoteConfigDefaultsTest {
    private val template by lazy {
        val path = System.getProperty("scamshield.rcTemplate") ?: "../../../remoteconfig.template.json"
        Json.parseToJsonElement(File(path).readText(Charsets.UTF_8)).jsonObject.getValue("parameters").jsonObject
    }

    @Test fun inAppDefaultsEqualTheTemplate() {
        assertEquals("same keys as remoteconfig.template.json", template.keys, REMOTE_DEFAULTS.keys)
        assertEquals(template.keys, REMOTE_KEYS.toSet())
        for ((k, v) in template) {
            val def = v.jsonObject.getValue("defaultValue").jsonObject.getValue("value").jsonPrimitive.content
            assertEquals(k, def, REMOTE_DEFAULTS.getValue(k))
        }
        // The template's prompt version is the one this build sends.
        assertEquals(PROMPT_VERSION, REMOTE_DEFAULTS.getValue("prompt_version"))
        // Parsed defaults = the typed defaults = the check pipeline's own defaults.
        val parsed = parseRemoteValues { REMOTE_DEFAULTS.getValue(it) }
        assertEquals(RemoteValues(), parsed)
        assertEquals(CheckConfig(), parsed.toCheckConfig())
    }

    @Test fun badValuesFallBackAndNeverThrow() {
        val bad = mapOf(
            "escalation_threshold" to "1.7", "cloud_escalation_enabled" to "maybe", "scam_keywords_extra" to "{not json",
            "prompt_version" to "seven", "community_enabled" to "", "cloud_model_fast" to "gpt-4", "cloud_model_deep" to "gemini-<script>",
            "scam_wave_enabled" to "", "scam_wave_min_reports" to "zero", "scam_wave_category" to "none",
        )
        assertEquals(RemoteValues(), parseRemoteValues { bad.getValue(it) })
        val good = mapOf(
            "escalation_threshold" to " 0.8 ", "cloud_escalation_enabled" to "FALSE", "scam_keywords_extra" to """[" Lucky  Draw ", "x", "lucky draw", 5, "khidmat"]""",
            "prompt_version" to "v9", "community_enabled" to "false", "cloud_model_fast" to "gemini-3.5-flash", "cloud_model_deep" to "gemini-3.5-pro",
            "scam_wave_enabled" to "false", "scam_wave_min_reports" to "5", "scam_wave_category" to " courier_fee ",
        )
        val v = parseRemoteValues { good.getValue(it) }
        assertEquals(0.8, v.escalationThreshold, 0.0)
        assertFalse(v.cloudEscalationEnabled)
        assertEquals(listOf("lucky draw", "khidmat"), v.scamKeywordsExtra)
        assertEquals("v9", v.promptVersion)
        assertFalse(v.communityEnabled)
        assertEquals("gemini-3.5-flash", v.cloudModelFast)
        assertEquals("gemini-3.5-pro", v.cloudModelDeep)
        assertEquals(com.scamshield.core.ScamWaveConfig(enabled = false, minReports = 5, category = "courier_fee"), v.scamWave)
        // The app's own prompt version stays authoritative.
        assertEquals(PROMPT_VERSION, snapshotOf(good, emptyMap(), RcStatus.SUCCESS, 1L, false).activePromptVersion)
    }

    @Test fun changingAValueChangesBehaviourWithoutARelease() = runTest {
        val scope = CoroutineScope(StandardTestDispatcher(testScheduler) + SupervisorJob())
        val spy = SpyAdapters()
        val c = CheckController(spy, FakeEnv(NanoStatus.UNAVAILABLE), MemSettings(false), scope)
        runCurrent()
        // cloud_escalation_enabled = false: the masked cloud check is not called at all.
        c.applyConfig(parseRemoteValues { if (it == "cloud_escalation_enabled") "false" else REMOTE_DEFAULTS.getValue(it) }.toCheckConfig(c.currentConfig))
        assertFalse(c.state.value.cloudEnabled)
        c.setText(fx("s04").text); c.check(); advanceUntilIdle()
        assertTrue("no cloud call while Remote Config turns it off", spy.hybridPrompts.isEmpty())
        // Back on: the next check goes to the (masked) hybrid model.
        c.applyConfig(RemoteValues().toCheckConfig(c.currentConfig))
        c.checkAnother(); c.setText(fx("s04").text); c.check(); advanceUntilIdle()
        assertEquals(1, spy.hybridPrompts.size)
        // scam_keywords_extra reaches stage 0.
        c.applyConfig(RemoteValues(scamKeywordsExtra = listOf("khidmat")).toCheckConfig(c.currentConfig))
        assertEquals(listOf("khidmat"), c.currentConfig.extraKeywords)
    }
}
