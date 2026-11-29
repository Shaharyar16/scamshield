package com.scamshield.app.ui

import com.scamshield.app.i18n.tr
import com.scamshield.app.i18n.AppLang
import com.scamshield.app.i18n.ltr
import com.scamshield.app.remote.RcStatus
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
import com.scamshield.app.check.Copy
import com.scamshield.app.i18n.L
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

private val Code = SsType.Latin.meta.copy(fontFamily = FontFamily.Monospace, fontSize = 13.5.sp, lineHeight = 19.sp)

@Composable
fun MoreScreen(nano: NanoStatus, prefs: PrefsUi, actions: CheckActions, communityEnabled: Boolean = true, family: FamilyUi = FamilyUi()) {
    val c = LocalScamShieldColors.current
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        TopBar(nano)
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            PageTitle(tr("tab.more"))
            // Hidden when Remote Config community_enabled is false.
            if (communityEnabled) LinkRow(BoardCopy.ROW_TITLE, BoardCopy.ROW_BODY, actions::onOpenCommunity)
            LinkRow(
                FamilyCopy.TITLE,
                when {
                    family.stage != FamilyStage.JOINED -> FamilyCopy.ROW_BODY_OFF
                    family.alertsEnabled -> tr("more.familyOn", "name" to family.familyName)
                    else -> tr("more.familyPaused", "name" to family.familyName)
                },
                actions::onOpenFamily,
            )
            LinkRow(tr("more.howTitle"), tr("more.howBody"), actions::onOpenOnboarding)
            LinkRow(tr("hood.title"), tr("more.hoodBody"), actions::onOpenHood)
            VSpace(4.dp)
            Text("ScamShield ${prefs.appVersion}".trim(), style = SsType.bodyMedium, color = c.ink)
            Text(tr("more.about"), style = SsType.meta, color = c.ink2)
            Text(tr("more.fonts"), style = SsType.meta, color = c.ink2)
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
            item { QuietButton(tr("nav.backToMore"), onClick = actions::onCloseHood, icon = SsIcons.Back) }
            item {
                PageTitle(
                    tr("hood.title"),
                    tr("hood.sub"),
                )
            }
            if (s.fakeCloudNote != null) item { Text(s.fakeCloudNote, style = SsType.meta, color = c.ink2) }
            item { Legend() }
            item { SampleLink(actions::onTrySample) }
            item { StatusCard(s, prefs, remote) }
            item { RemoteCard(remote) }
            item { SplitCard(records) }
            item { Text(tr("hood.recent"), style = SsType.h2, color = c.ink, modifier = Modifier.semantics { heading() }) }
            if (recent.isEmpty()) {
                item { Text(tr("hood.none"), style = SsType.body, color = c.ink2) }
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
        Text(tr("hood.howToRead"), style = SsType.h3, color = c.ink, modifier = Modifier.semantics { heading() })
        VSpace(6.dp)
        LegendLine(null, tr("stamp.quickCheck"), tr("hood.legendRules"), c.ink2)
        LegendLine(ModeTag.ONLY_ON_DEVICE, null, tr("hood.legendDevice"), c.green)
        LegendLine(ModeTag.PREFER_ON_DEVICE, null, tr("hood.legendHybrid"), c.cloud)
        LegendLine(ModeTag.ONLY_IN_CLOUD, null, tr("hood.legendCloud"), c.cloud)
        VSpace(4.dp)
        Text(tr("hood.ranNote"), style = SsType.meta, color = c.ink2)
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
        Text(tr("hood.thisPhone"), style = SsType.h3, color = c.ink, modifier = Modifier.semantics { heading() })
        VSpace(6.dp)
        KeyValue(tr("hood.kNano"), nanoWords(s.nano, prefs.download))
        KeyValue(tr("hood.kCloudModel"), remote.values.cloudModelFast, code = true)
        KeyValue(tr("hood.kDeepModel"), remote.values.cloudModelDeep, code = true)
        KeyValue(tr("hood.kBackend"), tr("hood.vBackend"))
        KeyValue(tr("hood.kAsk"), if (s.askBeforeCloud) tr("switch.on") else tr("switch.off"))
        KeyValue(tr("hood.kThreshold"), "${remote.values.escalationThreshold}", code = true)
        KeyValue(tr("hood.kPrompt"), PROMPT_VERSION, code = true)
        KeyValue(tr("hood.kAppVersion"), prefs.appVersion.ifBlank { tr("hood.unknown") }, code = true)
        KeyValue(tr("hood.kInternet"), if (s.online) tr("hood.connected") else tr("hood.offline"))
    }
}

/** Remote Config: the live values, where each came from, and the fetch status. Values only come down. */
@Composable
private fun RemoteCard(r: RemoteSnapshot) {
    val c = LocalScamShieldColors.current
    val now = LocalFixedNow.current ?: System.currentTimeMillis()
    Card {
        Text(tr("hood.rc"), style = SsType.h3, color = c.ink, modifier = Modifier.semantics { heading() })
        VSpace(4.dp)
        val fetched = r.fetchedAt?.let { tr("hood.lastFetched", "when" to formatWhen(it, now, use24Hour = use24Hour()).replaceFirstChar { ch -> ch.lowercase() }) } ?: ""
        // QA8B-P2-03: the status word is a label people read, so it is translated (English keeps the SDK's word).
        val status = when (r.status) {
            RcStatus.NO_FETCH_YET -> tr("hood.st.noFetchYet")
            RcStatus.FETCHING -> tr("hood.st.fetching")
            RcStatus.SUCCESS -> tr("hood.st.success")
            RcStatus.FAILURE -> tr("hood.st.failure")
            RcStatus.THROTTLE -> tr("hood.st.throttle")
        }
        Text(tr("hood.fetch", "status" to status, "fetched" to fetched) + if (r.realtime) tr("hood.realtime") else "", style = SsType.meta, color = c.ink2)
        VSpace(6.dp)
        for (k in REMOTE_KEYS) {
            val src = when (r.sources[k]) { RcSource.REMOTE -> tr("hood.srcRemote"); RcSource.DEFAULT -> tr("hood.srcDefault"); else -> tr("hood.srcStatic") }
            KeyValue(k, "${r.raw[k] ?: ""} ($src)", code = true, keyCode = true)
        }
        VSpace(4.dp)
        Text(
            if (r.values.promptVersion == r.activePromptVersion) tr("hood.promptsInUse", "v" to r.activePromptVersion)
            else tr("hood.promptsAsk", "want" to r.values.promptVersion, "have" to r.activePromptVersion),
            style = SsType.meta, color = c.ink2,
        )
        Text(tr("hood.changesApply"), style = SsType.meta, color = c.ink2)
    }
}

private fun nanoWords(n: NanoStatus, d: NanoDownloadUi): String = when {
    n == NanoStatus.AVAILABLE -> tr("hood.nanoReady")
    d.running || n == NanoStatus.DOWNLOADING -> tr("hood.nanoDownloading", "pct" to (d.percent?.let { if (AppLang.rtl) " $it فیصد" else " $it%" } ?: ""))
    n == NanoStatus.DOWNLOADABLE -> tr("hood.nanoDownloadable")
    n == NanoStatus.UNAVAILABLE -> tr("hood.nanoUnavailable")
    else -> tr("hood.nanoChecking")
}

@Composable
private fun KeyValue(key: String, value: String, code: Boolean = false, keyCode: Boolean = false) {
    val c = LocalScamShieldColors.current
    val keyStyle = if (keyCode) Code.copy(color = c.ink2) else SsType.meta.copy(color = c.ink2)
    // Technical values keep their own order inside Urdu ("0.6 (remote)", not "(remote) 0.6"): QA8B-P2-02.
    val shown = if (code) ltr(value) else value
    val valueStyle = if (code) Code.copy(color = c.ink) else SsType.meta.copy(color = c.ink)
    if (AppLang.rtl) {
        // Urdu: label above value, so neither a long key nor a long value wraps mid-word (QA8B-P2-02, P2-08).
        Column(Modifier.fillMaxWidth().padding(vertical = 4.dp).semantics(mergeDescendants = true) {}) {
            Text(key, style = keyStyle)
            Text(shown, style = valueStyle)
        }
    } else {
        Row(Modifier.fillMaxWidth().padding(vertical = 5.dp).semantics(mergeDescendants = true) {}, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(key, style = keyStyle, modifier = Modifier.weight(0.45f).alignByBaseline())
            Text(shown, style = valueStyle, modifier = Modifier.weight(0.55f).alignByBaseline())
        }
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
    val words = tr("hood.splitA11y", "local" to local, "cloud" to cloud, "rules" to rules)
    Card {
        Text(tr("hood.whereRan"), style = SsType.h3, color = c.ink, modifier = Modifier.semantics { heading() })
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
                append(tr("hood.splitLocal"))
                withStyle(SpanStyle(fontWeight = FontWeight.SemiBold, color = c.cloud)) { append("$cloud") }
                append(tr("hood.splitCloud"))
                withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append("$rules") }
                append(tr("hood.splitRules"))
            },
            style = SsType.meta, color = c.ink2,
        )
    }
}

@Composable
private fun RouteTag(r: Route) = when (r) {
    Route.RULES -> Tag(tr("stamp.quickCheck"), TagKind.NEUTRAL, icon = SsIcons.Quick)
    Route.ON_DEVICE, Route.HYBRID_ON_DEVICE -> Tag(tr("tag.onThisPhone"), TagKind.LOCAL, icon = SsIcons.Phone)
    Route.HYBRID_CLOUD, Route.CLOUD -> Tag(tr("tag.cloudMasked"), TagKind.CLOUD, icon = SsIcons.Cloud)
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
            Text(tr("history.whenOrigin", "when" to formatWhen(r.createdAt, nowMs, use24Hour = use24Hour()), "origin" to r.originValue.label), style = SsType.meta, color = c.ink2, modifier = Modifier.weight(1f))
            RouteTag(route)
        }
        Text(
            tr("hood.verdictRoute", "verdict" to L.verdictStamp(r.verdictValue), "route" to route.label),
            style = SsType.bodyMedium, color = c.ink,
        )
        MaskedText(r.snippet, style = SsType.contentMeta.copy(color = c.ink2))
        Pipeline(r, calls)
        if (calls.isEmpty()) {
            Text(tr("hood.noCall"), style = Code, color = c.ink2)
        } else {
            Column(Modifier.fillMaxWidth().background(c.paper, RoundedCornerShape(8.dp)).padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                for (t in calls) CallLine(t)
            }
        }
        val signals = r.signals.split(',').filter { it.isNotBlank() && it != "low_risk_link" }
        if (signals.isNotEmpty()) Text(tr("hood.signs", "list" to signals.joinToString("; ") { L.signalLabel(it).trimEnd('.', '۔').replaceFirstChar { ch -> ch.lowercase() } }), style = SsType.meta, color = c.ink2)
        // 9.2b: the learned first check's score (information only while its ship gate is closed). No n-grams here.
        r.learnedScore?.let { score ->
            Text(
                tr("hood.learned", "score" to "%.2f".format(java.util.Locale.US, score), "state" to tr(if (r.learnedUsed == true) "hood.learnedUsed" else "hood.learnedInfo")),
                style = SsType.meta, color = c.ink2,
            )
        }
        Text(
            tr("hood.timeSent", "time" to (if (r.sourceValue == Source.RULES && calls.isEmpty()) tr("hood.instant") else L.formatLatency(r.latencyMs.toDouble())), "sent" to (if (r.bytesSent == 0L) tr("bytes.many", "n" to 0) else tr("hood.sentMasked", "bytes" to formatBytes(r.bytesSent)))),
            style = SsType.meta, color = c.ink,
        )
        val payload = r.sentPayload
        val opinion = r.opinionPayload
        if (payload != null) CloudBox(Copy.SENT, payload)
        if (opinion != null && opinion != payload) CloudBox(tr("hood.sentOpinion"), opinion)
        if (payload == null && opinion == null) {
            val tried = r.bytesSent > 0
            Row(
                Modifier.fillMaxWidth().background(if (tried) c.cloudWash else c.greenWash, RoundedCornerShape(10.dp)).padding(12.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top,
            ) {
                SsIcon(if (tried) SsIcons.Cloud else SsIcons.Phone, tint = if (tried) c.cloud else c.green, size = 18.dp, modifier = Modifier.padding(top = 2.dp))
                Text(
                    if (tried) tr("hood.triedNoAnswer") else tr("hood.stayed"),
                    style = SsType.meta, color = c.ink,
                )
            }
        }
        Text(
            tr("hood.footer", "nano" to (if (r.nanoStatus == NanoStatus.CHECKING.name) tr("hood.nanoNotAsked") else tr("hood.nanoWas", "status" to r.nanoStatus)), "prompt" to r.promptVersion) +
                if (r.cloudModel.isNotBlank()) tr("hood.footerModel", "model" to r.cloudModel) else "",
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
            true to if (r.sourceValue == Source.ON_DEVICE) tr("tag.onThisPhone") else tr("hood.inCloudMasked")
        verdictCall != null -> true to tr("hood.triedQuickKept")
        r.quickReason != null -> false to tr("hood.notRun", "why" to skipWords(r.quickReason))
        else -> false to tr("hood.notNeeded")
    }
    val step3 = when {
        opinionCall?.ok == true -> true to tr("hood.inCloudMasked")
        opinionCall != null -> true to tr("hood.triedNoAnswerShort")
        else -> false to tr("hood.notAsked")
    }
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Step(1, tr("stamp.quickCheck"), true, tr("tag.onThisPhone"))
        Step(2, tr("hood.stepVerdict"), step2.first, step2.second)
        Step(3, tr("hood.stepOpinion"), step3.first, step3.second)
    }
}

private fun skipWords(q: String?): String = when (q) {
    "OFFLINE" -> tr("hood.skipOffline")
    "ASK_FIRST" -> tr("hood.skipAsk")
    "CLOUD_LIMIT" -> tr("hood.skipLimit")
    "CLOUD_BUSY" -> tr("hood.skipBusy")
    "CLOUD_DISABLED" -> tr("hood.skipDisabled")
    "TIMEOUT" -> tr("hood.skipTimeout")
    "STOPPED" -> tr("hood.skipStopped")
    else -> tr("hood.skipError")
}

@Composable
private fun Step(n: Int, name: String, reached: Boolean, detail: String) {
    val c = LocalScamShieldColors.current
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Box(
            Modifier.size(22.dp).background(if (reached) c.ink else c.sunk, CircleShape),
            contentAlignment = Alignment.Center,
        ) { Text("$n", style = SsType.Latin.meta.copy(fontSize = 13.sp, lineHeight = 16.sp, fontWeight = FontWeight.SemiBold), color = if (reached) c.surface else c.ink3) }
        Text(
            buildAnnotatedString {
                withStyle(SpanStyle(fontWeight = FontWeight.Medium, color = if (reached) c.ink else c.ink3)) { append(name) }
                append(tr("hood.colon"))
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
        !t.ok && t.source == InferenceSourceTag.UNKNOWN -> tr("hood.failed")
        else -> tr("hood.ran", "source" to t.source.name)
    }
    val sent = if (t.bytesSent == 0) tr("bytes.many", "n" to 0) else formatBytes(t.bytesSent.toLong())
    Text(
        "${t.adapter} · ${t.mode.name} · $ran · ${L.formatLatency(t.ms.toDouble())} · $sent",
        style = Code, color = if (t.ok) c.ink else c.red,
    )
}
