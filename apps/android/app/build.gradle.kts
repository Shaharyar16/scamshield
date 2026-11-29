// ScamShield for Android. AGP 9 has Kotlin built in (no org.jetbrains.kotlin.android plugin).
import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.ksp)
    alias(libs.plugins.google.services)
}

// Registered App Check debug token for sideloaded/emulator builds. The file is gitignored; when it is
// missing the token is empty and the debug provider falls back to its own random secret (see logcat).
val appCheckToken: String = rootProject.file("appcheck-debug.properties").let { f ->
    if (!f.exists()) "" else Properties().apply { f.inputStream().use { load(it) } }
        .getProperty("APPCHECK_DEBUG_TOKEN", "").trim()
}
require(appCheckToken.matches(Regex("[A-Za-z0-9-]*"))) { "APPCHECK_DEBUG_TOKEN has unexpected characters" }

android {
    namespace = "com.scamshield.app"
    compileSdk = 37

    defaultConfig {
        applicationId = "com.scamshield.app"
        // firebase-ai-ondevice (ML Kit Prompt API) needs API 26.
        minSdk = 26
        targetSdk = 37
        versionCode = 1
        versionName = "0.1.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    buildTypes {
        debug {
            buildConfigField("String", "APPCHECK_DEBUG_TOKEN", "\"$appCheckToken\"")
            // firebase-appcheck-debug 20.1.0 reads this resource first (and ignores it in non-debuggable builds).
            resValue("string", "firebase_app_check_debug_token", appCheckToken)
        }
        release {
            isMinifyEnabled = false
            // Never ship the debug token in a release build.
            buildConfigField("String", "APPCHECK_DEBUG_TOKEN", "\"\"")
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
        buildConfig = true
        resValues = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
        optIn.add("com.google.firebase.ai.type.PublicPreviewAPI")
    }
}

dependencies {
    implementation(project(":core"))

    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.process)
    implementation(libs.androidx.lifecycle.runtime.ktx)

    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.foundation)
    implementation(libs.compose.material3)
    implementation(libs.compose.ui.tooling.preview)
    debugImplementation(libs.compose.ui.tooling)

    // Firebase: the on-device SDK is not in the BoM, so AI Logic is pinned (docs/modules/android.md).
    implementation(platform(libs.firebase.bom))
    implementation(libs.firebase.ai)
    implementation(libs.firebase.ai.ondevice)
    implementation(libs.firebase.appcheck.debug)
    ksp(libs.firebase.ai.ksp)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.core)

    testImplementation(libs.junit)
}
