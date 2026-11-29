package com.scamshield.app

import android.app.Application
import android.content.pm.PackageManager
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.scamshield.app.platform.Edition
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** The full build keeps the incoming checks (src/full/AndroidManifest.xml). Runs only in testFull*UnitTest. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [36], application = Application::class)
class FullManifestTest {
    private val app: Application = ApplicationProvider.getApplicationContext()

    @Test fun fullDeclaresTheSmsReceiverAndTheNotificationListener() {
        assertTrue(BuildConfig.INCOMING_CHECKS)
        assertTrue(Edition.incomingChecks)
        assertEquals("com.scamshield.app", BuildConfig.APPLICATION_ID)
        @Suppress("DEPRECATION")
        val info = app.packageManager.getPackageInfo(
            app.packageName,
            PackageManager.GET_PERMISSIONS or PackageManager.GET_RECEIVERS or PackageManager.GET_SERVICES,
        )
        assertTrue("android.permission.RECEIVE_SMS" in info.requestedPermissions.orEmpty())
        assertTrue(info.receivers.orEmpty().any { it.name.endsWith(".sms.SmsReceiver") })
        assertTrue(info.services.orEmpty().any { it.name.endsWith(".notif.MessageNotificationListener") })
    }
}
