// JSON schemas for structured output.
// Keep the on-device schema small: Gemini Nano is a small model and long schemas hurt accuracy.

export const CATEGORIES = [
  "fake_prize", "account_blocked", "family_emergency", "courier_fee", "fake_job",
  "fake_payment", "investment", "phishing_link", "other", "none",
] as const;

/** Stage 1 verdict. Same JSON shape on-device and in the cloud. */
export const verdictSchema = {
  type: "object",
  properties: {
    verdict: { type: "string", enum: ["safe", "suspicious", "scam"] },
    confidence: { type: "number" },
    category: { type: "string", enum: [...CATEGORIES] },
    redFlags: {
      type: "array",
      items: {
        type: "object",
        properties: {
          quote: { type: "string" },
          reason: { type: "string" },
        },
        required: ["quote", "reason"],
      },
    },
    advice: { type: "string" },
    names: { type: "array", items: { type: "string" } },
    language: { type: "string", enum: ["en", "roman_urdu", "urdu", "other"] },
  },
  required: ["verdict", "confidence", "category", "redFlags", "advice", "names", "language"],
} as const;

/**
 * Phase 8: for `warmupPrompt` only. The warm-up just loads Gemini Nano; with verdictSchema it had to write a whole
 * verdict (5.7 s of model time, measured warm) that a check typed right away would wait behind. This answer is 1.3 s.
 */
export const warmupSchema = {
  type: "object",
  properties: { ok: { type: "boolean" } },
  required: ["ok"],
} as const;

/** Stage 2 cloud second opinion. */
export const secondOpinionSchema = {
  type: "object",
  properties: {
    verdict: { type: "string", enum: ["safe", "suspicious", "scam"] },
    confidence: { type: "number" },
    category: { type: "string", enum: [...CATEGORIES] },
    title: { type: "string" },
    explanation: { type: "string" },
    steps: { type: "array", items: { type: "string" } },
    reportTo: { type: "array", items: { type: "string" } },
  },
  required: ["verdict", "confidence", "category", "title", "explanation", "steps", "reportTo"],
} as const;

/**
 * Screenshot check (image input, on-device). Kept small on purpose: Nano writes ~5 tokens/s on CPU, so every
 * field costs seconds. No boxes (Nano guessed them; the app shows findings in its pin rail) and no advice
 * (the app uses the fixed SCREENSHOT_FALLBACK_ADVICE).
 */
export const screenshotSchema = {
  type: "object",
  properties: {
    verdict: { type: "string", enum: ["safe", "suspicious", "scam"] },
    confidence: { type: "number" },
    findings: {
      type: "array",
      maxItems: 3,
      items: {
        type: "object",
        properties: {
          finding: { type: "string" },
          why: { type: "string" },
          area: { type: "string", enum: ["amount", "time", "date", "name", "reference", "status_bar", "logo", "layout", "other"] },
        },
        required: ["finding", "why", "area"],
      },
    },
  },
  required: ["verdict", "confidence", "findings"],
} as const;
