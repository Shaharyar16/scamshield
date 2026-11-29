package com.scamshield.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import com.scamshield.app.check.CheckController
import com.scamshield.app.check.CheckViewModel
import com.scamshield.app.debugtools.DebugTools
import com.scamshield.app.ui.CheckActions
import com.scamshield.app.ui.CheckApp
import com.scamshield.app.ui.theme.ScamShieldTheme

class MainActivity : ComponentActivity() {
    private val vm: CheckViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        DebugTools.onIntent(this, intent)
        vm.refreshDebugNote()
        val actions = ControllerActions(vm.controller)
        setContent {
            val state by vm.controller.state.collectAsState()
            ScamShieldTheme { CheckApp(state, actions) }
        }
        // A fresh launch from the share sheet; not again after a rotation (the ViewModel already has it).
        if (savedInstanceState == null) handleShare(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        DebugTools.onIntent(this, intent)
        vm.refreshDebugNote()
        handleShare(intent)
    }

    /** Text shared into ScamShield (ACTION_SEND, text/plain): check it straight away. Text only in this version. */
    private fun handleShare(intent: Intent?) {
        if (intent?.action != Intent.ACTION_SEND || intent.type?.startsWith("text/") != true) return
        val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        if (text.isNotEmpty()) vm.controller.checkShared(text)
    }
}

/** Screen actions straight to the controller. */
private class ControllerActions(private val c: CheckController) : CheckActions {
    override fun onText(text: String) = c.setText(text)
    override fun onPaste(text: String) = c.setText(text)
    override fun onCheck() = c.check()
    override fun onStopWaiting() = c.stopWaiting()
    override fun onExplain() = c.explain()
    override fun onCheckAnother() = c.checkAnother()
    override fun onAskCloud() = c.askCloud()
    override fun onRetry() = c.retry()
    override fun onShowQuickCheck() = c.showQuickCheck()
    override fun onConfirmConsent() = c.confirmConsent()
    override fun onDeclineConsent() = c.declineConsent()
    override fun onToggleHide(word: String) = c.toggleHide(word)
    override fun onAskBeforeCloud(value: Boolean) = c.setAskBeforeCloud(value)
    override fun onBack() = c.back()
    override fun onRetryOpinion() = c.retryOpinion()
}
