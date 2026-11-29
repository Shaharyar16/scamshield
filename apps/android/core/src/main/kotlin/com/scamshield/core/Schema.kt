package com.scamshield.core

// Port of packages/core/src/schema.ts (the parts core needs). The structured-output schemas themselves are
// @Generable classes in the app module (com.scamshield.app.ai.VerdictOutput / SecondOpinionOutput), because
// @Generable is a Firebase annotation and core has no Firebase imports. The app serialises the object it gets
// back to JSON with the same field names, and core parses that JSON exactly like the TS router does.

val CATEGORIES: List<String> = ScamCategory.entries.map { it.wire }

/** Field names of the stage-1 verdict object (TS verdictSchema.required). */
val VERDICT_FIELDS: List<String> = listOf("verdict", "confidence", "category", "redFlags", "advice", "names", "language")

/** Field names of the stage-2 second opinion object (TS secondOpinionSchema.required). */
val SECOND_OPINION_FIELDS: List<String> = listOf("verdict", "confidence", "category", "title", "explanation", "steps", "reportTo")

/** Field names of the screenshot object (TS screenshotSchema.required) and of one finding. No boxes, no advice. */
val SCREENSHOT_FIELDS: List<String> = listOf("verdict", "confidence", "findings")
val SCREENSHOT_FINDING_FIELDS: List<String> = listOf("finding", "why", "area")
