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

/** Screenshot check (image input, on-device). */
export const screenshotSchema = {
  type: "object",
  properties: {
    verdict: { type: "string", enum: ["safe", "suspicious", "scam"] },
    confidence: { type: "number" },
    findings: {
      type: "array",
      items: {
        type: "object",
        properties: {
          finding: { type: "string" },
          why: { type: "string" },
          area: { type: "string", enum: ["amount", "time", "date", "name", "reference", "status_bar", "logo", "layout", "other"] },
          // Optional: where on the image, as [x, y, w, h] in percent (0..100). Not required: Nano may omit it.
          box: { type: "array", items: { type: "number" } },
        },
        required: ["finding", "why", "area"],
      },
    },
    advice: { type: "string" },
  },
  required: ["verdict", "confidence", "findings", "advice"],
} as const;
