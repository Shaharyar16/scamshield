package com.scamshield.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import com.scamshield.app.check.NanoStatus
import com.scamshield.app.family.FamilyCopy
import com.scamshield.app.family.FamilyStage
import com.scamshield.app.family.FamilyUi
import com.scamshield.app.ui.components.Card
import com.scamshield.app.ui.components.GhostButton
import com.scamshield.app.ui.components.MaskedText
import com.scamshield.app.ui.components.Notice
import com.scamshield.app.ui.components.NoticeTone
import com.scamshield.app.ui.components.PrimaryButton
import com.scamshield.app.ui.components.QuietButton
import com.scamshield.app.ui.components.SsIcon
import com.scamshield.app.ui.components.SsIcons
import com.scamshield.app.ui.components.VSpace
import com.scamshield.app.ui.theme.LocalScamShieldColors
import com.scamshield.app.ui.theme.SsType

// Family circle on the protected phone: the same flow and words as the extension's "Join a family circle"
// (code, consent with the exact list, device name, joined; pause and leave). Composed from 08-privacy.html.

@Composable
fun FamilyScreen(f: FamilyUi, nano: NanoStatus, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding()) {
        TopBar(nano)
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            QuietButton("Back to More", onClick = actions::onCloseFamily, icon = SsIcons.Back)
            when (f.stage) {
                FamilyStage.CODE -> CodeStep(f, actions)
                FamilyStage.CONSENT -> ConsentStep(f, actions)
                FamilyStage.JOINED -> JoinedStep(f, actions)
            }
            f.error?.let {
                Notice(FamilyCopy.error(it), tone = NoticeTone.AMBER, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
            }
        }
    }
}

@Composable
private fun CodeStep(f: FamilyUi, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    PageTitle(FamilyCopy.JOIN_TITLE, FamilyCopy.JOIN_BODY)
    SsTextField(
        FamilyCopy.CODE_LABEL, f.code, actions::onFamilyCode, FamilyCopy.CODE_PLACEHOLDER,
        style = SsType.h2.copy(fontWeight = FontWeight.ExtraBold), caps = KeyboardCapitalization.Characters, imeAction = ImeAction.Go,
        onDone = actions::onFamilyContinue,
    )
    PrimaryButton(if (f.busy) "Checking the code…" else FamilyCopy.CONTINUE, onClick = actions::onFamilyContinue, enabled = !f.busy && f.code.isNotBlank(), modifier = Modifier.fillMaxWidth())
    GhostButton(FamilyCopy.NOT_NOW, onClick = actions::onCloseFamily, modifier = Modifier.fillMaxWidth())
    Text(
        "A family member makes the code on the ScamShield website (Family circle, after signing in with Google). It works for 24 hours.",
        style = SsType.meta, color = c.ink2,
    )
}

@Composable
private fun ConsentStep(f: FamilyUi, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    PageTitle("Join ${f.familyName}?", FamilyCopy.CONSENT_BODY)
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        for (item in FamilyCopy.CONSENT_LIST) {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.Top) {
                SsIcon(SsIcons.Check, tint = c.green, size = 18.dp, modifier = Modifier.padding(top = 3.dp))
                Text(item, style = SsType.body, color = c.ink)
            }
        }
    }
    Text(FamilyCopy.CONSENT_NEVER, style = SsType.body, color = c.ink)
    Column(
        Modifier.fillMaxWidth().background(c.surface, RoundedCornerShape(12.dp)).border(1.dp, c.line, RoundedCornerShape(12.dp)).padding(14.dp)
            .semantics(mergeDescendants = true) {},
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text("Example alert", style = SsType.meta, color = c.ink2)
        Text(FamilyCopy.EXAMPLE_HEAD, style = SsType.bodyMedium, color = c.ink)
        MaskedText(FamilyCopy.EXAMPLE_SNIPPET, style = SsType.meta.copy(color = c.ink2))
    }
    SsTextField(FamilyCopy.LABEL_FIELD, f.label, actions::onFamilyLabel, FamilyCopy.LABEL_PLACEHOLDER, onDone = actions::onFamilyJoin)
    PrimaryButton(if (f.busy) "Joining…" else FamilyCopy.JOIN, onClick = actions::onFamilyJoin, enabled = !f.busy && f.label.isNotBlank(), modifier = Modifier.fillMaxWidth())
    GhostButton(FamilyCopy.NOT_NOW, onClick = actions::onFamilyNotNow, modifier = Modifier.fillMaxWidth())
}

@Composable
private fun JoinedStep(f: FamilyUi, actions: CheckActions) {
    val c = LocalScamShieldColors.current
    PageTitle(FamilyCopy.joinedTitle(f.familyName), FamilyCopy.joinedBody(f.familyName))
    Card {
        SettingSwitchRow(
            FamilyCopy.ALERTS_SWITCH, if (f.alertsEnabled) FamilyCopy.ALERTS_ON_HINT else FamilyCopy.ALERTS_PAUSED_HINT,
            f.alertsEnabled, actions::onFamilyAlerts,
        )
        VSpace(6.dp)
        Text("Your family sees this phone as “${f.label}”.", style = SsType.meta, color = c.ink2)
        Text(FamilyCopy.CONSENT_NEVER, style = SsType.meta, color = c.ink2)
    }
    if (f.confirmLeave) {
        Notice(FamilyCopy.leaveTitle(f.familyName), tone = NoticeTone.PLAIN, body = FamilyCopy.LEAVE_BODY, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) {
            VSpace(8.dp)
            PrimaryButton(if (f.busy) "Leaving…" else FamilyCopy.LEAVE_YES, onClick = actions::onFamilyLeaveConfirm, enabled = !f.busy, modifier = Modifier.fillMaxWidth())
            VSpace(4.dp)
            GhostButton(FamilyCopy.LEAVE_NO, onClick = actions::onFamilyLeaveCancel, modifier = Modifier.fillMaxWidth())
        }
    } else {
        GhostButton(FamilyCopy.LEAVE, onClick = actions::onFamilyLeave, modifier = Modifier.fillMaxWidth())
    }
}
