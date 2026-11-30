// Guard for the cloud second opinion when the user reads Urdu (real-world QA, 2026-11-30): Gemini answered an
// Urdu-mode "Explain in detail" in ROMAN Urdu and echoed the internal id ("Yeh aik account_blocked scam hai…").
// The prompt now asks for Urdu script only (prompts.ts SECOND_OPINION_LANGUAGE.ur); this is the safety net:
//   A field that is mostly Latin letters (Roman Urdu or English), holds a snake_case id (account_blocked …) or
//   is empty is replaced with fixed Urdu text: the title with the plain Urdu category label, the explanation
//   with the category's next step; a bad step or report line is dropped (fixed Urdu lines if none are left).
// Brand words we tell the model to keep in Latin (WhatsApp, JazzCash, PIN …), [PLACEHOLDER] tokens and the
// user's own names / numbers (swapped back in on the client) don't count as Latin.
// Pure: no DOM, no Firebase. Android ports this file (Kotlin UrduReply.kt, golden in parity-golden.ts).

import { labelsFor } from "./i18n.ts";
import type { ScamCategory, Verdict } from "./types.ts";

/** Words the Urdu prompt tells the model to keep in Latin letters. */
export const URDU_REPLY_LATIN_OK: readonly string[] = [
  "WhatsApp", "OTP", "CNIC", "JazzCash", "Easypaisa", "SMS", "PIN", "PTA", "FIA", "SIM", "ATM", "BISP", "Ehsaas", "app", "link", "bank", "code", "wallet",
];

export const URDU_REPLY_STRINGS = {
  en: {
    SAFE_EXPLANATION: "We found no warning signs in this message.",
    REPORT_PTA: "Report the number to PTA.",
    REPORT_BANK: "Tell your bank or wallet using the number printed on your card.",
  },
  ur: {
    SAFE_EXPLANATION: "اس میسج میں فراڈ کی کوئی نشانی نہیں ملی۔",
    REPORT_PTA: "اس نمبر کی شکایت PTA کو کریں۔",
    REPORT_BANK: "اپنے کارڈ پر لکھے نمبر پر فون کر کے اپنے بینک یا والٹ کو بتائیں۔",
  },
} as const;

export const URDU_REPLY_UR_NOTES: Record<string, string> = {
  SAFE_EXPLANATION: "Shown on the detailed explanation when the cloud's Urdu answer was not usable and the message looks safe.",
  REPORT_PTA: "Fallback 'where to report' line on the detailed explanation (Urdu mode).",
};

/** For scripts/urdu-review.mjs. */
export function urduReplyUrduReview(): { en: Record<string, string>; ur: Record<string, string>; notes: Record<string, string> } {
  return { en: { ...URDU_REPLY_STRINGS.en }, ur: { ...URDU_REPLY_STRINGS.ur }, notes: URDU_REPLY_UR_NOTES };
}

const ID_EDGE_L = "(?<![A-Za-z0-9_])";
const ID_EDGE_R = "(?![A-Za-z0-9_])";
/** Any lowercase snake_case word left over (an internal id). [PERSON_1] style tokens are uppercase. */
const SNAKE_ID = new RegExp(`${ID_EDGE_L}[a-z]+(?:_[a-z]+)+${ID_EDGE_R}`);
const PLACEHOLDER = /\[[A-Z]+_\d+\]/g;
const LATIN_OK = new RegExp(`${ID_EDGE_L}(?:${URDU_REPLY_LATIN_OK.join("|")})s?${ID_EDGE_R}`, "gi");

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Letters in Latin script vs Arabic script, ignoring placeholders, allowed brand words and the user's own details. */
export function scriptCounts(text: string, ignore: readonly string[] = []): { latin: number; arabic: number } {
  let t = text.replace(PLACEHOLDER, " ");
  for (const w of ignore) if (w.trim()) t = t.replace(new RegExp(escapeRe(w.trim()), "gi"), " ");
  t = t.replace(LATIN_OK, " ");
  let latin = 0;
  let arabic = 0;
  for (const ch of t) {
    if (/[A-Za-zÀ-ɏ]/.test(ch)) latin++;
    else if (/[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/.test(ch)) arabic++;
  }
  return { latin, arabic };
}

/** Is this field usable as an Urdu answer? Mostly Urdu script and no internal id. */
export function isUrduField(text: string, ignore: readonly string[] = []): boolean {
  if (!text.trim() || SNAKE_ID.test(text)) return false;
  const { latin, arabic } = scriptCounts(text, ignore);
  return arabic > 0 && latin <= arabic;
}

export interface UrduReplyFields {
  title: string;
  explanation: string;
  steps: string[];
  reportTo: string[];
}

/**
 * Make a cloud answer safe to show to an Urdu reader. `ignore` = the user's own details swapped back in
 * (mask map values), which may be in Latin letters. Returns the fixed fields and which ones were replaced.
 */
export function guardUrduReply(
  op: UrduReplyFields & { verdict: Verdict; category: ScamCategory },
  ignore: readonly string[] = [],
): UrduReplyFields & { replaced: Array<keyof UrduReplyFields> } {
  const L = labelsFor("ur");
  const S = URDU_REPLY_STRINGS.ur;
  const replaced: Array<keyof UrduReplyFields> = [];
  const ok = (s: string) => isUrduField(s, ignore);

  let title = op.title;
  if (!ok(title)) {
    title = L.categoryLabel(op.verdict === "safe" ? "none" : op.category);
    replaced.push("title");
  }
  const nextStep = L.nextStepFor({ verdict: op.verdict, category: op.category }) ?? S.SAFE_EXPLANATION;
  let explanation = op.explanation;
  if (!ok(explanation)) {
    explanation = nextStep;
    replaced.push("explanation");
  }
  let steps = op.steps.filter(ok);
  if (steps.length !== op.steps.length) {
    replaced.push("steps");
    if (!steps.length && op.verdict !== "safe") {
      const d = L.defaultNextStep(op.verdict);
      steps = d && d !== explanation ? [d] : [];
    }
  }
  let reportTo = op.reportTo.filter(ok);
  if (reportTo.length !== op.reportTo.length) {
    replaced.push("reportTo");
    if (!reportTo.length) reportTo = [S.REPORT_PTA, S.REPORT_BANK];
  }
  return { title, explanation, steps, reportTo, replaced };
}
