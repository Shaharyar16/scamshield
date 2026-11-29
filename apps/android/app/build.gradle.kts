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

    testOptions {
        // Robolectric (screenshot tests) needs the merged resources, fonts included.
        unitTests.isIncludeAndroidResources = true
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
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.datastore.preferences)
    // History of past checks (masked text only), on the phone only.
    implementation(libs.androidx.room.runtime)
    implementation(libs.androidx.room.ktx)
    ksp(libs.androidx.room.compiler)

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
    // Community board, masked reports and family alerts (Firestore, anonymous Auth) and Remote Config (BoM versions).
    implementation(libs.firebase.auth)
    implementation(libs.firebase.firestore)
    implementation(libs.firebase.config)
    ksp(libs.firebase.ai.ksp)
    // Screenshot words, read on the phone when Gemini Nano is not available (bundled model, no download, no network).
    implementation(libs.mlkit.text.recognition)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.core)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    // JVM screenshot tests (Robolectric native graphics + Roborazzi), run only with -Pscreenshots (see ScreenshotTest).
    testImplementation(platform(libs.compose.bom))
    testImplementation(libs.compose.ui.test.junit4)
    testImplementation(libs.androidx.test.ext.junit)
    testImplementation(libs.robolectric)
    testImplementation(libs.roborazzi)
    testImplementation(libs.roborazzi.compose)
    debugImplementation(libs.compose.ui.test.manifest)
}

// The shared fixtures stay in packages/core (one source of truth for TS and Kotlin).
val fixturesFile = rootProject.layout.projectDirectory.file("../../packages/core/test/fixtures/messages.json")
// The Remote Config template: the in-app defaults must equal it (RemoteConfigDefaultsTest).
val rcTemplateFile = rootProject.layout.projectDirectory.file("../../remoteconfig.template.json")
// `gradlew :app:testDebugUnitTest -Pscreenshots` renders docs/screenshots/android/*.png with Roborazzi.
val screenshots = providers.gradleProperty("screenshots").isPresent
val screenshotDir = rootProject.layout.projectDirectory.dir("../../docs/screenshots/android").asFile.absolutePath

tasks.withType<Test>().configureEach {
    inputs.file(fixturesFile)
    inputs.file(rcTemplateFile)
    systemProperty("scamshield.fixtures", fixturesFile.asFile.absolutePath)
    systemProperty("scamshield.rcTemplate", rcTemplateFile.asFile.absolutePath)
    systemProperty("scamshield.screenshots", screenshots.toString())
    systemProperty("scamshield.screenshotDir", screenshotDir)
    if (screenshots) {
        systemProperty("roborazzi.test.record", "true")
        outputs.upToDateWhen { false }
    }
    maxHeapSize = "1536m"
    testLogging { events("failed"); exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL }
}
