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

tasks.test {
    useJUnit()
    inputs.file(fixturesFile)
    systemProperty("scamshield.fixtures", fixturesFile.asFile.absolutePath)
    testLogging { events("failed"); exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL }
}

// So `gradlew testDebugUnitTest` (the app's unit-test task name) also runs the core tests.
tasks.register("testDebugUnitTest") { dependsOn(tasks.test) }
