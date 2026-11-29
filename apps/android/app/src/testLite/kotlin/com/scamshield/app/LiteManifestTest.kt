package com.scamshield.app

import android.app.Application
import android.content.pm.PackageManager
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.scamshield.app.platform.Edition
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * The lite build itself (runs only in testLite*UnitTest, on the lite merged manifest). Play Protect's enhanced fraud
 * protection blocks web-installed apps that declare SMS, notification-listener or accessibility access: the lite
 * manifest must declare none. The Gradle task verify<Variant>NoIncomingAccess checks the same on the merged manifest file.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [36], application = Application::class)
class LiteManifestTest {
    private val app: Application = ApplicationProvider.getApplicationContext()

    @Test fun liteHasNoIncomingChecks() {
        assertFalse(BuildConfig.INCOMING_CHECKS)
        assertFalse(Edition.incomingChecks)
        assertEquals("lite", BuildConfig.FLAVOR)
        assertTrue(BuildConfig.APPLICATION_ID, BuildConfig.APPLICATION_ID.endsWith(".lite"))
    }

    @Test fun liteManifestDeclaresNoSmsNotificationListenerOrAccessibility() {
        @Suppress("DEPRECATION")
        val info = app.packageManager.getPackageInfo(
            app.packageName,
            PackageManager.GET_PERMISSIONS or PackageManager.GET_RECEIVERS or PackageManager.GET_SERVICES,
        )
        val perms = info.requestedPermissions?.toList().orEmpty()
        for (p in listOf(
            "android.permission.RECEIVE_SMS", "android.permission.READ_SMS", "android.permission.SEND_SMS",
            "android.permission.RECEIVE_MMS", "android.permission.BIND_NOTIFICATION_LISTENER_SERVICE",
            "android.permission.BIND_ACCESSIBILITY_SERVICE",
        )) assertFalse("$p in $perms", p in perms)
        assertTrue(
            "still declared: POST_NOTIFICATIONS (sample scam) and INTERNET: $perms",
            perms.containsAll(listOf("android.permission.POST_NOTIFICATIONS", "android.permission.INTERNET")),
        )
        val receivers = info.receivers?.map { it.name }.orEmpty()
        val services = info.services.orEmpty()
        assertFalse("SmsReceiver declared: $receivers", receivers.any { it.endsWith(".sms.SmsReceiver") })
        assertFalse("listener declared", services.any { it.name.endsWith(".notif.MessageNotificationListener") })
        assertTrue(
            "no service bound by BIND_NOTIFICATION_LISTENER_SERVICE / BIND_ACCESSIBILITY_SERVICE",
            services.none {
                it.permission == "android.permission.BIND_NOTIFICATION_LISTENER_SERVICE" ||
                    it.permission == "android.permission.BIND_ACCESSIBILITY_SERVICE"
            },
        )
    }
}
