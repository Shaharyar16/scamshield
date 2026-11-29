package com.scamshield.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.scamshield.app.check.CallTrace
import com.scamshield.app.community.BoardCopy
import com.scamshield.app.family.FamilyCopy
import com.scamshield.app.family.FamilyStage
import com.scamshield.app.family.FamilyUi
import com.scamshield.app.remote.REMOTE_KEYS
import com.scamshield.app.remote.RcSource
import com.scamshield.app.remote.RemoteSnapshot
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import com.scamshield.app.check.CheckUiState
import com.scamshield.app.check.ModeTag
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.history.CheckRecord
import com.scamshield.app.history.Route
import com.scamshield.app.history.calls
import com.scamshield.app.history.formatBytes
import com.scamshield.app.history.formatWhen
import com.scamshield.app.history.originValue
import com.scamshield.app.history.route
import com.scamshield.app.history.sourceValue
import com.scamshield.app.history.verdictValue
import com.scamshield.app.ui.components.Card
import com.scamshield.app.ui.components.Divider
import com.scamshield.app.ui.components.MaskedText
import com.scamshield.app.ui.components.QuietButton
import com.scamshield.app.ui.components.SsIcon
import com.scamshield.app.ui.components.SsIcons
import com.scamshield.app.ui.components.Tag
import com.scamshield.app.ui.components.TagKind
import com.scamshield.app.ui.components.VSpace
import com.scamshield.app.ui.theme.LocalScamShieldColors
import com.scamshield.app.ui.theme.SsType
import com.scamshield.core.InferenceSourceTag
import com.scamshield.core.PROMPT_VERSION
import com.scamshield.core.Source
import com.scamshield.core.VERDICT_STAMP
import com.scamshield.core.formatLatency
import com.scamshield.core.signalLabel

// "Under the hood", for judges: every check from History (masked only), with the route it took, the Firebase AI
// Logic inference mode of each call, the inferenceSource the SDK reported, latency, bytes and the masked payload.

/** How many recent checks the log shows. */
private const val HOOD_ROWS = 25

private val Code = SsType.meta.copy(fontFamily = FontFamily.Monospace, fontSize = 13.5.sp, lineHeight = 19.sp)

@Composable
fun MoreScreen(nano: NanoStatus, prefs: PrefsUi, actions: CheckActions, communityEnabled: Boolean = true, family: FamilyUi = FamilyUi()) {
    val c = LocalScamShieldColors.current
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        TopBar(nano)
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            PageTitle("More")
            // Hidden when Remote Config community_enabled is false.
            if (communityEnabled) LinkRow(BoardCopy.ROW_TITLE, BoardCopy.ROW_BODY, actions::onOpenCommunity)
            LinkRow(
                FamilyCopy.TITLE,
                when {
                    family.stage != FamilyStage.JOINED -> FamilyCopy.ROW_BODY_OFF
                    family.alertsEnabled -> "Sending alerts to ${family.familyName}."
                    else -> "Paused. Nothing is sent to ${family.familyName}."
                },
                actions::onOpenFamily,
            )
            LinkRow("How ScamShield works", "The short tour from the first launch: what it checks, Gemini Nano, and the warnings you can turn on.", actions::onOpenOnboarding)
            LinkRow("Under the hood", "See how each check ran: on this phone or in the cloud, and exactly what was sent.", actions::onOpenHood)
            VSpace(4.dp)
            Text("ScamShield ${prefs.appVersion}".trim(), style = SsType.bodyMedium, color = c.ink)
            Text("A private scam checker. Checks happen on this phone first; the cloud only ever sees a masked copy.", style = SsType.meta, color = c.ink2)
            Text("Fonts: Bitter and Fira Sans, under the SIL Open Font License.", style = SsType.meta, color = c.ink2)
        }
    }
}

@Composable
fun HoodScreen(records: List<CheckRecord>, s: CheckUiState, prefs: PrefsUi, actions: CheckActions, remote: RemoteSnapshot = RemoteSnapshot()) {
    val c = LocalScamShieldColors.current
    val recent = records.take(HOOD_ROWS)
    val nowMs = LocalFixedNow.current ?: System.currentTimeMillis()
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        TopBar(s.nano)
        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            item { QuietButton("Back to More", onClick = actions::onCloseHood, icon = SsIcons.Back) }
            item {
                PageTitle(
                    "Under the hood",
                    "Every check, step by step: what ran, where it ran, and exactly what left this phone. This log is kept only on this phone.",
                )
            }
            if (s.fakeCloudNote != null) item { Text(s.fakeCloudNote, style = SsType.meta, color = c.ink2) }
            item { Legend() }
            item { SampleLink(actions::onTrySample) }
            item { StatusCard(s, prefs, remote) }
            item { RemoteCard(remote) }
            item { SplitCard(records) }
            item { Text("Recent checks", style = SsType.h2, color = c.ink, modifier = Modifier.semantics { heading() }) }
            if (recent.isEmpty()) {
                item { Text("No checks yet on this phone. Check a message and it shows up here.", style = SsType.body, color = c.ink2) }
            } else {
                items(recent, key = { it.id }) { HoodRow(it, nowMs) }
            }
        }
    }
}

/** The short plain-English key to the three modes. */
@Composable
private fun Legend() {
    val c = LocalScamShieldColors.current
    Card {
        Text("How to read this", style = SsType.h3, color = c.ink, modifier = Modifier.semantics { heading() })
        VSpace(6.dp)
        LegendLine(null, "Quick check", "Rules on this phone. No AI, nothing sent.", c.ink2)
        LegendLine(ModeTag.ONLY_ON_DEVICE, null, "Gemini Nano on this phone reads the real message. Nothing is sent.", c.green)
        LegendLine(ModeTag.PREFER_ON_DEVICE, null, "Hybrid. Only the masked copy goes in: Nano if the phone has it, otherwise Gemini in the cloud.", c.cloud)
        LegendLine(ModeTag.ONLY_IN_CLOUD, null, "Second opinion. The masked copy goes to Gemini in the cloud.", c.cloud)
        VSpace(4.dp)
        Text("“Ran” is what the Firebase AI Logic SDK reported for each call (inferenceSource).", style = SsType.meta, color = c.ink2)
    }
}

@Composable
private fun LegendLine(mode: ModeTag?, word: String?, body: String, dot: Color) {
    val c = LocalScamShieldColors.current
    Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.Top) {
        Box(Modifier.padding(top = 7.dp).size(10.dp).background(dot, CircleShape))
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            if (mode != null) Text(mode.name, style = Code.copy(fontWeight = FontWeight.SemiBold), color = c.ink)
            if (word != null) Text(word, style = SsType.bodyMedium, color = c.ink)
            Text(body, style = SsType.meta, color = c.ink2)
        }
    }
}

@Composable
private fun StatusCard(s: CheckUiState, prefs: PrefsUi, remote: RemoteSnapshot) {
    val c = LocalScamShieldColors.current
    Card {
        Text("This phone", style = SsType.h3, color = c.ink, modifier = Modifier.semantics { heading() })
        VSpace(6.dp)
        KeyValue("Gemini Nano", nanoWords(s.nano, prefs.download))
        KeyValue("Cloud model", remote.values.cloudModelFast, code = true)
        KeyValue("Second-opinion model", remote.values.cloudModelDeep, code = true)
        KeyValue("Backend", "Gemini Developer API (Firebase AI Logic)")
        KeyValue("Ask before the cloud", if (s.askBeforeCloud) "On" else "Off")
        KeyValue("Escalation threshold", "${remote.values.escalationThreshold}", code = true)
        KeyValue("Prompt version", PROMPT_VERSION, code = true)
        KeyValue("App version", prefs.appVersion.ifBlank { "unknown" }, code = true)
        KeyValue("Internet", if (s.online) "Connected" else "Offline: cloud steps are skipped")
    }
}

/** Remote Config: the live values, where each came from, and the fetch status. Values only come down. */
@Composable
private fun RemoteCard(r: RemoteSnapshot) {
    val c = LocalScamShieldColors.current
    val now = LocalFixedNow.current ?: System.currentTimeMillis()
    Card {
        Text("Remote Config", style = SsType.h3, color = c.ink, modifier = Modifier.semantics { heading() })
        VSpace(4.dp)
        val fetched = r.fetchedAt?.let { " · last fetched " + formatWhen(it, now, use24Hour = use24Hour()).replaceFirstChar { ch -> ch.lowercase() } } ?: ""
        Text("Fetch: ${r.status.wire}$fetched" + if (r.realtime) " · real-time updates on" else "", style = SsType.meta, color = c.ink2)
        VSpace(6.dp)
        for (k in REMOTE_KEYS) {
            val src = when (r.sources[k]) { RcSource.REMOTE -> "remote"; RcSource.DEFAULT -> "default"; else -> "static" }
            KeyValue(k, "${r.raw[k] ?: ""} ($src)", code = true)
        }
        VSpace(4.dp)
        Text(
            if (r.values.promptVersion == r.activePromptVersion) "Prompts in use: ${r.activePromptVersion}."
            else "Remote Config asks for ${r.values.promptVersion}; this build sends ${r.activePromptVersion} (the app's own prompts always win).",
            style = SsType.meta, color = c.ink2,
        )
        Text("Changes apply from the next check, without an app update.", style = SsType.meta, color = c.ink2)
    }
}

private fun nanoWords(n: NanoStatus, d: NanoDownloadUi): String = when {
    n == NanoStatus.AVAILABLE -> "Ready (AVAILABLE)"
    d.running || n == NanoStatus.DOWNLOADING -> "Downloading" + (d.percent?.let { " $it%" } ?: "") + " (DOWNLOADING)"
    n == NanoStatus.DOWNLOADABLE -> "Not downloaded yet (DOWNLOADABLE)"
    n == NanoStatus.UNAVAILABLE -> "Not on this phone (UNAVAILABLE)"
    else -> "Checking"
}

@Composable
private fun KeyValue(key: String, value: String, code: Boolean = false) {
    val c = LocalScamShieldColors.current
    Row(Modifier.fillMaxWidth().padding(vertical = 5.dp).semantics(mergeDescendants = true) {}, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(key, style = SsType.meta, color = c.ink2, modifier = Modifier.weight(0.45f))
        Text(value, style = if (code) Code.copy(color = c.ink) else SsType.meta.copy(color = c.ink), modifier = Modifier.weight(0.55f))
    }
}

/** On-device vs cloud vs quick check, over the whole history (like the extension popup's split bar). */
@Composable
private fun SplitCard(records: List<CheckRecord>) {
    val c = LocalScamShieldColors.current
    val local = records.count { it.sourceValue == Source.ON_DEVICE }
    val cloud = records.count { it.sourceValue == Source.CLOUD }
    val rules = records.size - local - cloud
    val total = records.size.coerceAtLeast(1).toFloat()
    val words = "$local checked on this phone, $cloud in the cloud (masked), $rules quick check only."
    Card {
        Text("Where checks ran", style = SsType.h3, color = c.ink, modifier = Modifier.semantics { heading() })
        VSpace(10.dp)
        Row(Modifier.fillMaxWidth().height(12.dp).clip(RoundedCornerShape(6.dp)).background(c.sunk).semantics { contentDescription = words }) {
            if (local > 0) Box(Modifier.weight(local / total).fillMaxHeight().background(c.green))
            if (cloud > 0) Box(Modifier.weight(cloud / total).fillMaxHeight().background(c.cloud))
            if (rules > 0) Box(Modifier.weight(rules / total).fillMaxHeight().background(c.sunk))
        }
        VSpace(10.dp)
        Text(
            buildAnnotatedString {
                withStyle(SpanStyle(fontWeight = FontWeight.SemiBold, color = c.green)) { append("$local") }
                append(" on this phone · ")
                withStyle(SpanStyle(fontWeight = FontWeight.SemiBold, color = c.cloud)) { append("$cloud") }
                append(" in the cloud, masked · ")
                withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append("$rules") }
                append(" quick check only")
            },
            style = SsType.meta, color = c.ink2,
        )
    }
}

@Composable
private fun RouteTag(r: Route) = when (r) {
    Route.RULES -> Tag("Quick check", TagKind.NEUTRAL, icon = SsIcons.Quick)
    Route.ON_DEVICE, Route.HYBRID_ON_DEVICE -> Tag("On this phone", TagKind.LOCAL, icon = SsIcons.Phone)
    Route.HYBRID_CLOUD, Route.CLOUD -> Tag("Cloud, masked", TagKind.CLOUD, icon = SsIcons.Cloud)
}

@Composable
private fun HoodRow(r: CheckRecord, nowMs: Long) {
    val c = LocalScamShieldColors.current
    val calls = r.calls
    val route = r.route()
    Column(
        Modifier.fillMaxWidth().background(c.surface, RoundedCornerShape(12.dp)).border(1.dp, c.line, RoundedCornerShape(12.dp)).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("${formatWhen(r.createdAt, nowMs, use24Hour = use24Hour())} · ${r.originValue.label}", style = SsType.meta, color = c.ink2, modifier = Modifier.weight(1f))
            RouteTag(route)
        }
        Text(
            "${VERDICT_STAMP.getValue(r.verdictValue)}: ${route.label}",
            style = SsType.bodyMedium, color = c.ink,
        )
        MaskedText(r.snippet, style = SsType.meta.copy(color = c.ink2))
        Pipeline(r, calls)
        if (calls.isEmpty()) {
            Text("No model call", style = Code, color = c.ink2)
        } else {
            Column(Modifier.fillMaxWidth().background(c.paper, RoundedCornerShape(8.dp)).padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                for (t in calls) CallLine(t)
            }
        }
        val signals = r.signals.split(',').filter { it.isNotBlank() && it != "low_risk_link" }
        if (signals.isNotEmpty()) Text("Quick-check signs: " + signals.joinToString("; ") { signalLabel(it).trimEnd('.').replaceFirstChar { ch -> ch.lowercase() } }, style = SsType.meta, color = c.ink2)
        Text(
            "Time taken ${if (r.sourceValue == Source.RULES && calls.isEmpty()) "instant" else formatLatency(r.latencyMs.toDouble())} · Sent ${if (r.bytesSent == 0L) "0 bytes" else formatBytes(r.bytesSent) + ", masked"}",
            style = SsType.meta, color = c.ink,
        )
        val payload = r.sentPayload
        val opinion = r.opinionPayload
        if (payload != null) CloudBox("Sent to Gemini (masked)", payload)
        if (opinion != null && opinion != payload) CloudBox("Sent for the second opinion (masked)", opinion)
        if (payload == null && opinion == null) {
            val tried = r.bytesSent > 0
            Row(
                Modifier.fillMaxWidth().background(if (tried) c.cloudWash else c.greenWash, RoundedCornerShape(10.dp)).padding(12.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top,
            ) {
                SsIcon(if (tried) SsIcons.Cloud else SsIcons.Phone, tint = if (tried) c.cloud else c.green, size = 18.dp, modifier = Modifier.padding(top = 2.dp))
                Text(
                    if (tried) "A masked copy went to the cloud, and no answer came back." else "Stayed on this phone. Nothing left this phone for this check.",
                    style = SsType.meta, color = c.ink,
                )
            }
        }
        Text(
            "Nano ${if (r.nanoStatus == NanoStatus.CHECKING.name) "not asked (background check)" else "was " + r.nanoStatus} · Prompt ${r.promptVersion}" +
                if (r.cloudModel.isNotBlank()) " · Cloud model ${r.cloudModel}" else "",
            style = Code, color = c.ink3,
        )
    }
}

/** Three steps: reached ones in ink with how they ran, skipped ones in grey with why. */
@Composable
private fun Pipeline(r: CheckRecord, calls: List<CallTrace>) {
    val verdictCall = calls.lastOrNull { it.adapter == "runOnDevice" || it.adapter == "runHybrid" || it.adapter == "runOnDeviceImage" }
    val opinionCall = calls.lastOrNull { it.adapter == "runCloud" }
    val step2 = when {
        verdictCall != null && r.stage >= 1 && r.sourceValue != Source.RULES ->
            true to if (r.sourceValue == Source.ON_DEVICE) "On this phone" else "In the cloud, masked"
        verdictCall != null -> true to "Tried, no usable answer: quick check kept"
        r.quickReason != null -> false to "Not run: " + skipWords(r.quickReason)
        else -> false to "Not needed: ordinary message"
    }
    val step3 = when {
        opinionCall?.ok == true -> true to "In the cloud, masked"
        opinionCall != null -> true to "Tried, no answer came back"
        else -> false to "Not asked"
    }
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Step(1, "Quick check", true, "On this phone")
        Step(2, "Verdict", step2.first, step2.second)
        Step(3, "Second opinion", step3.first, step3.second)
    }
}

private fun skipWords(q: String?): String = when (q) {
    "OFFLINE" -> "no internet"
    "ASK_FIRST" -> "waiting for you to allow the cloud"
    "CLOUD_LIMIT" -> "the cloud’s daily limit was reached"
    "CLOUD_BUSY" -> "the cloud was busy"
    "CLOUD_DISABLED" -> "Gemini Nano isn’t ready and cloud checks are paused"
    "TIMEOUT" -> "Gemini Nano took too long"
    "STOPPED" -> "you chose the quick check"
    else -> "the model didn’t give a usable answer"
}

@Composable
private fun Step(n: Int, name: String, reached: Boolean, detail: String) {
    val c = LocalScamShieldColors.current
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Box(
            Modifier.size(22.dp).background(if (reached) c.ink else c.sunk, CircleShape),
            contentAlignment = Alignment.Center,
        ) { Text("$n", style = SsType.meta.copy(fontSize = 13.sp, lineHeight = 16.sp, fontWeight = FontWeight.SemiBold), color = if (reached) c.surface else c.ink3) }
        Text(
            buildAnnotatedString {
                withStyle(SpanStyle(fontWeight = FontWeight.Medium, color = if (reached) c.ink else c.ink3)) { append(name) }
                append(": ")
                append(detail)
            },
            style = SsType.meta, color = if (reached) c.ink2 else c.ink3,
        )
    }
}

/** "runHybrid · PREFER_ON_DEVICE · ran IN_CLOUD · 1.6 s · 1.2 KB" */
@Composable
private fun CallLine(t: CallTrace) {
    val c = LocalScamShieldColors.current
    val ran = when {
        !t.ok && t.source == InferenceSourceTag.UNKNOWN -> "failed"
        else -> "ran ${t.source.name}"
    }
    val sent = if (t.bytesSent == 0) "0 bytes" else formatBytes(t.bytesSent.toLong())
    Text(
        "${t.adapter} · ${t.mode.name} · $ran · ${formatLatency(t.ms.toDouble())} · $sent",
        style = Code, color = if (t.ok) c.ink else c.red,
    )
}
