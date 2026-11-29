@file:Suppress("EnumEntryName") // enum constants are the exact wire values the prompts and core expect

package com.scamshield.app.ai

import com.google.firebase.ai.annotations.Generable
import com.google.firebase.ai.annotations.Guide
import kotlinx.serialization.Serializable

// Structured-output schemas for Firebase AI Logic (port of packages/core/src/schema.ts).
// On-device and hybrid modes require @Generable data classes with an empty companion object (KSP generates
// Type.firebaseAISchema()). Enums are wrapped as properties of a data class, never annotated directly.
// Field names and enum constants are the exact JSON names core parses (VERDICT_FIELDS / SECOND_OPINION_FIELDS).

@Serializable
enum class VerdictValue { safe, suspicious, scam }

@Serializable
enum class CategoryValue { fake_prize, account_blocked, family_emergency, courier_fee, fake_job, fake_payment, investment, phishing_link, other, none }

@Serializable
enum class LanguageValue { en, roman_urdu, urdu, other }

@Serializable
@Generable(description = "One warning sign in the message")
data class RedFlagOutput(
    @Guide(description = "Short phrase copied exactly from the message")
    val quote: String,
    @Guide(description = "One short plain sentence")
    val reason: String,
) {
    companion object
}

/** Stage 1 verdict. Same shape on-device and in the cloud. */
@Serializable
@Generable(description = "Scam check of one chat message")
data class VerdictOutput(
    val verdict: VerdictValue,
    @Guide(description = "How sure, from 0 to 1", minimum = 0.0, maximum = 1.0)
    val confidence: Double,
    val category: CategoryValue,
    @Guide(description = "Warning signs, at most 4", maxItems = 4)
    val redFlags: List<RedFlagOutput>,
    @Guide(description = "One calm next step, one sentence")
    val advice: String,
    @Guide(description = "Person names in the message")
    val names: List<String>,
    val language: LanguageValue,
) {
    companion object
}

/** Stage 2 cloud second opinion. */
@Serializable
@Generable(description = "Second opinion on a masked message")
data class SecondOpinionOutput(
    val verdict: VerdictValue,
    @Guide(description = "How sure, from 0 to 1", minimum = 0.0, maximum = 1.0)
    val confidence: Double,
    val category: CategoryValue,
    val title: String,
    val explanation: String,
    @Guide(description = "3-4 short steps, in order", maxItems = 5)
    val steps: List<String>,
    @Guide(description = "1-3 places to report, described generically", maxItems = 3)
    val reportTo: List<String>,
) {
    companion object
}

@Serializable
@Generable(description = "One sign that a payment screenshot was edited")
data class ScreenshotFindingOutput(
    @Guide(description = "What looks wrong, quoting the exact value, max 12 words")
    val finding: String,
    @Guide(description = "Why it matters, max 12 words")
    val why: String,
    // A plain string, not an enum: "name" can't be a Kotlin enum constant. Core maps anything unknown to "other".
    @Guide(description = "amount, time, date, name, reference, status_bar, logo, layout or other")
    val area: String,
) {
    companion object
}

/** Screenshot check (on-device only, image attached). No boxes and no advice: shorter output on the phone. */
@Serializable
@Generable(description = "Was this payment screenshot edited")
data class ScreenshotOutput(
    val verdict: VerdictValue,
    @Guide(description = "How sure, from 0 to 1", minimum = 0.0, maximum = 1.0)
    val confidence: Double,
    @Guide(description = "Signs of editing, at most 3", maxItems = 3)
    val findings: List<ScreenshotFindingOutput>,
) {
    companion object
}
