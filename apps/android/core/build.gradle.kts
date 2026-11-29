// Pure-Kotlin detection core (port of packages/core). No android.* and no Firebase: plain JVM unit tests.
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.kotlin.jvm)
    alias(libs.plugins.kotlin.serialization)
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

kotlin {
    compilerOptions { jvmTarget.set(JvmTarget.JVM_17) }
}

dependencies {
    api(libs.kotlinx.coroutines.core)
    implementation(libs.kotlinx.serialization.json)
    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
}

// The shared fixtures stay in packages/core: one source of truth for TS and Kotlin.
val fixturesFile = rootProject.layout.projectDirectory.file("../../packages/core/test/fixtures/messages.json")
val redteamFile = rootProject.layout.projectDirectory.file("../../packages/core/test/fixtures/redteam.json")

tasks.test {
    useJUnit()
    inputs.file(fixturesFile)
    inputs.file(redteamFile)
    systemProperty("scamshield.fixtures", fixturesFile.asFile.absolutePath)
    systemProperty("scamshield.redteam", redteamFile.asFile.absolutePath)
    testLogging { events("failed"); exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL }
}

// So `gradlew testDebugUnitTest` / `testFullDebugUnitTest` / `testLiteDebugUnitTest` (the app's unit-test task
// names) also run the core tests.
for (name in listOf("testDebugUnitTest", "testFullDebugUnitTest", "testLiteDebugUnitTest")) tasks.register(name) { dependsOn(tasks.test) }
