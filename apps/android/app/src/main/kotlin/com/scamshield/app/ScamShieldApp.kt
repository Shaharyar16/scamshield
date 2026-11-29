package com.scamshield.app

import android.app.Application
import com.google.firebase.FirebaseApp
import com.scamshield.app.ai.FirebaseModels

class ScamShieldApp : Application() {
    /** Firebase AI Logic adapters for core. Models are created lazily on first use; nothing is called at start-up. */
    val models: FirebaseModels by lazy { FirebaseModels() }

    override fun onCreate() {
        super.onCreate()
        // google-services.json is applied by the plugin; FirebaseInitProvider usually initialises the default app already.
        val app = FirebaseApp.initializeApp(this) ?: FirebaseApp.getInstance()
        AppCheckSetup.install(this, app)
    }
}
