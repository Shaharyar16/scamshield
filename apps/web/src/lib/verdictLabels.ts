// Plain-language labels for verdicts and categories.
// Same names and copy as the planned `packages/core/src/labels.ts` (docs/features/check-message.md §4).
// TODO(web): when core exports labels.ts, re-export from "@scamshield/core" and delete the copies here.
import type { ScamCategory, Verdict } from "@scamshield/core";

export type Tone = "red" | "amber" | "green";

export const CATEGORY_LABEL: Record<ScamCategory, string> = {
  fake_prize: "Fake prize message",
  account_blocked: "Fake “account blocked” message",
  family_emergency: "“Family emergency” money request",
  courier_fee: "Fake courier or customs fee",
  fake_job: "Fake job offer",
  fake_payment: "Fake payment proof",
  investment: "Too-good-to-be-true investment",
  phishing_link: "Link to a fake website",
  other: "Warning signs found",
  none: "Ordinary message",
};

export const VERDICT_TONE: Record<Verdict, Tone> = { scam: "red", suspicious: "amber", safe: "green" };

/** The big word inside the stamp (rendered uppercase by CSS). */
export const VERDICT_STAMP: Record<Verdict, string> = { scam: "Scam", suspicious: "Check first", safe: "Looks safe" };

export function stampFor(verdict: Verdict, confidence: number): { tone: Tone; big: string; small: string } {
  const tone = VERDICT_TONE[verdict];
  const big = VERDICT_STAMP[verdict];
  if (verdict === "scam") return { tone, big, small: confidence >= 0.85 ? "Very likely" : "Likely" };
  if (verdict === "suspicious") return { tone, big, small: "Some warning signs" };
  return { tone, big, small: "No warning signs" };
}

export function confidenceLabel(c: number): string {
  if (c >= 0.85) return "Very sure";
  if (c >= 0.6) return "Fairly sure";
  return "Not sure";
}

/** "0.4 s" with one decimal; "under 0.1 s" for instant checks. */
export function formatLatency(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "";
  if (ms < 100) return "under 0.1 s";
  const s = ms / 1000;
  return `${s < 10 ? s.toFixed(1) : Math.round(s)} s`;
}

/** Generic "What to do" line shown under the model's own advice when the page doesn't pass one. */
export const DEFAULT_NEXT_STEP: Record<Verdict, string | undefined> = {
  scam: "Delete it and don’t reply. If you’re worried, contact the company or person yourself on a number you already trust.",
  suspicious:
    "Don’t send money or codes yet. Check with the person or company yourself, on a number you already trust.",
  safe: undefined,
};
