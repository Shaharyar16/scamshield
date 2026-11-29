// ScamShield for Android. AGP 9 has Kotlin built in (no org.jetbrains.kotlin.android plugin).
import java.util.Properties
import com.android.build.api.artifact.SingleArtifact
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

// The "judge" build (7i): the APK judges sideload. Signed with the standard Android debug keystore (public values:
// alias androiddebugkey, password android), for sideloading only; never a Play Store key. Same location Gradle uses
// for debug signing: %ANDROID_USER_HOME%\debug.keystore when set, else ~/.android/debug.keystore.
val sideloadKeystore: File = providers.environmentVariable("ANDROID_USER_HOME").orNull
    ?.let { File(it, "debug.keystore") } ?: File(System.getProperty("user.home"), ".android/debug.keystore")

android {
    namespace = "com.scamshield.app"
    compileSdk = 37

    defaultConfig {
        applicationId = "com.scamshield.app"
        // firebase-ai-ondevice (ML Kit Prompt API) needs API 26.
        minSdk = 26
        targetSdk = 37
        // Matches the GitHub release v1.0.10 (both flavors).
        versionCode = 10
        versionName = "1.0.10"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    // Two versions of the same app (platform/Edition.kt):
    // - full: today's app, with "Check incoming text messages" (RECEIVE_SMS, SMS receiver) and "Check message
    //   notifications" (notification listener). Those are declared only in src/full/AndroidManifest.xml.
    // - lite: none of them. Play Protect's "enhanced fraud protection" blocks apps installed from a browser or a chat
    //   that ask for SMS or notification access, so the lite APK is the one to install straight on a phone.
    //   Its own package (".lite"): it never replaces, upgrades or downgrades an installed full app (no signature or
    //   version clash), and both can sit side by side. Firebase needs com.scamshield.app.lite registered (see
    //   docs/modules/android.md, "Lite flavor"); its google-services.json goes in src/lite/ (gitignored).
    flavorDimensions += "edition"
    productFlavors {
        create("full") {
            dimension = "edition"
            buildConfigField("boolean", "INCOMING_CHECKS", "true")
        }
        create("lite") {
            dimension = "edition"
            applicationIdSuffix = ".lite"
            versionNameSuffix = "-lite"
            buildConfigField("boolean", "INCOMING_CHECKS", "false")
        }
    }

    signingConfigs {
        create("sideload") {
            storeFile = sideloadKeystore
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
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
        // The sideloaded judge APK: release-like (not debuggable, R8 on, real cloud, no debug tools: it uses the
        // release source set's no-op DebugTools), but App Check uses the debug provider seeded with the REGISTERED
        // sideload token from the gitignored appcheck-debug.properties (Play Integrity needs a Play install).
        // `gradlew judgeApk` fails when the token file is missing. Revoke the token after judging.
        create("judge") {
            initWith(getByName("release"))
            isDebuggable = false
            isMinifyEnabled = true
            isShrinkResources = true
            signingConfig = signingConfigs.getByName("sideload")
            matchingFallbacks += listOf("release")
            buildConfigField("String", "APPCHECK_DEBUG_TOKEN", "\"$appCheckToken\"")
        }
    }

    sourceSets {
        // No fake cloud, no debug intents: the same no-op DebugTools as release.
        getByName("judge") { kotlin.directories.add("src/release/kotlin") }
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

// `gradlew :app:judgeApk` builds both judge variants and writes apps/android/release/scamshield-android.apk (full)
// and apps/android/release/scamshield-android-lite.apk (lite) (gitignored). judgeFullApk / judgeLiteApk build one.
val judgeTokenPresent = appCheckToken.isNotEmpty()
val judgeOut = rootProject.layout.projectDirectory.dir("release")
tasks.matching { it.name.startsWith("pre") && it.name.endsWith("JudgeBuild") }.configureEach {
    val ok = judgeTokenPresent
    doFirst {
        if (!ok) throw GradleException(
            "The judge build needs the registered App Check debug token: create apps/android/appcheck-debug.properties " +
                "with APPCHECK_DEBUG_TOKEN=<token> (see docs/modules/android.md, App Check). It is gitignored; never commit it.",
        )
    }
}
val judgeApk = tasks.register("judgeApk") {
    group = "build"
    description = "Builds both sideload judge APKs into apps/android/release/ (scamshield-android.apk, scamshield-android-lite.apk)."
}

/** Fails when the lite merged manifest declares anything Play Protect's enhanced fraud protection blocks. */
abstract class CheckLiteManifest : DefaultTask() {
    @get:InputFile abstract val manifest: RegularFileProperty
    @get:OutputFile abstract val report: RegularFileProperty

    @TaskAction
    fun run() {
        val text = manifest.get().asFile.readText()
        val found = LITE_FORBIDDEN.filter { text.contains(it) }
        if (found.isNotEmpty()) throw GradleException("The lite manifest must not declare: ${found.joinToString()} (${manifest.get().asFile})")
        val perms = Regex("""<uses-permission[^>]*android:name="([^"]+)"""").findAll(text).map { it.groupValues[1] }.toList()
        report.get().asFile.writeText("OK: none of ${LITE_FORBIDDEN.size} forbidden entries. Permissions:\n" + perms.joinToString("\n") + "\n")
    }

    companion object {
        val LITE_FORBIDDEN = listOf(
            "android.permission.RECEIVE_SMS", "android.permission.READ_SMS", "android.permission.SEND_SMS",
            "android.permission.RECEIVE_MMS", "android.permission.RECEIVE_WAP_PUSH",
            "android.permission.BIND_NOTIFICATION_LISTENER_SERVICE", "android.service.notification.NotificationListenerService",
            "android.permission.BIND_ACCESSIBILITY_SERVICE", "android.accessibilityservice.AccessibilityService",
            "android.provider.Telephony.SMS_RECEIVED", ".sms.SmsReceiver", ".notif.MessageNotificationListener",
        )
    }
}

androidComponents {
    onVariants(selector().withFlavor("edition" to "lite")) { v ->
        val cap = v.name.replaceFirstChar { it.uppercase() }
        val check = tasks.register<CheckLiteManifest>("verify${cap}NoIncomingAccess") {
            group = "verification"
            description = "Checks that the ${v.name} merged manifest has no SMS, notification-listener or accessibility entries."
            manifest.set(v.artifacts.get(SingleArtifact.MERGED_MANIFEST))
            report.set(layout.buildDirectory.file("reports/lite-manifest/${v.name}.txt"))
        }
        tasks.configureEach { if (name == "assemble$cap" || name == "package$cap" || name == "test${cap}UnitTest") dependsOn(check) }
        // Budget phones are arm / arm64: the lite judge APK leaves out the x86 copies of ML Kit's native library.
        if (v.buildType == "judge") v.packaging.jniLibs.excludes.addAll(listOf("lib/x86/**", "lib/x86_64/**"))
    }
    onVariants(selector().withBuildType("judge")) { v ->
        val apkDir = v.artifacts.get(SingleArtifact.APK)
        val lite = v.flavorName == "lite"
        val out = if (lite) "scamshield-android-lite.apk" else "scamshield-android.apk"
        val copy = tasks.register<Copy>(if (lite) "judgeLiteApk" else "judgeFullApk") {
            group = "build"
            description = "Builds the sideload judge APK into apps/android/release/$out."
            from(apkDir) { include("*.apk"); rename { out } }
            into(judgeOut)
        }
        judgeApk.configure { dependsOn(copy) }
    }
}

// `gradlew testDebugUnitTest` keeps working with flavors: both editions' unit tests (and :core's, see core/build.gradle.kts).
tasks.register("testDebugUnitTest") {
    group = "verification"
    dependsOn("testFullDebugUnitTest", "testLiteDebugUnitTest")
}
