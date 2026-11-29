// "Ask family before you pay" (Phase 9.3, docs/features/ask-family.md). Pure: no DOM, no runtime deps.
// For a scam or check-first verdict, builds a short message the user can send to a relative through their own
// share sheet (navigator.share / WhatsApp / Android ACTION_SEND). It never contains the raw message:
//   - the snippet is maskText(message, names, hiddenWords), cut to SNIPPET_MAX on a word boundary;
//   - links become "[link]" (so the relative can't tap the scam link);
//   - mask tokens read as "[Person 1]" / "[Phone 1]" (labelsFor(lang).placeholderLabel);
//   - throws PrivacyViolation if an original detail would still be in the text.
// Android ports this file (same templates, same order); parity golden: test/golden/ask-family.json.

import type { CheckResult } from "./types.ts";
import { labelsFor, type UiLang } from "./i18n.ts";
import { containsPii, looksMaskedForUpload, maskText, truncateMasked } from "./redact.ts";
import { PrivacyViolation } from "./router.ts";

export const ASK_FAMILY_SNIPPET_MAX = 160;

export interface AskFamilyStrings {
  /** The button on the verdict. */
  BUTTON: string;
  /** First line, by verdict. {category} is labelsFor(lang).categoryPhrase(category). */
  INTRO_SCAM: string;
  INTRO_SUSPICIOUS: string;
  /** Used when the category is "none" / "other" and the sentence would read oddly. */
  INTRO_SCAM_PLAIN: string;
  INTRO_SUSPICIOUS_PLAIN: string;
  /** "{snippet}" is the masked, cut message. */
  SNIPPET: string;
  ASK: string;
  /** How a link reads inside the snippet. */
  LINK: string;
  /** After sharing / copying. */
  COPIED: string;
  SHARE_TITLE: string;
}

export const ASK_FAMILY_STRINGS: Record<UiLang, AskFamilyStrings> = {
  en: {
    BUTTON: "Ask family before you pay",
    INTRO_SCAM: "ScamShield says a message I got is a scam: {category}.",
    INTRO_SUSPICIOUS: "ScamShield says to check a message I got first. It may be {category}.",
    INTRO_SCAM_PLAIN: "ScamShield says a message I got is a scam.",
    INTRO_SUSPICIOUS_PLAIN: "ScamShield says to check a message I got first.",
    SNIPPET: "It says (names and numbers hidden): “{snippet}”",
    ASK: "Can you help me check it before I pay or reply?",
    LINK: "[link]",
    COPIED: "Copied. Paste it in a chat with someone in your family.",
    SHARE_TITLE: "Can you check this message for me?",
  },
  ur: {
    BUTTON: "پیسے بھیجنے سے پہلے گھر والوں سے پوچھیں",
    INTRO_SCAM: "ScamShield کے مطابق مجھے آنے والا ایک میسج فراڈ ہے: {category}۔",
    INTRO_SUSPICIOUS: "ScamShield کہتا ہے کہ مجھے آنے والے ایک میسج کی پہلے تصدیق کر لوں۔ ہو سکتا ہے یہ {category} ہو۔",
    INTRO_SCAM_PLAIN: "ScamShield کے مطابق مجھے آنے والا ایک میسج فراڈ ہے۔",
    INTRO_SUSPICIOUS_PLAIN: "ScamShield کہتا ہے کہ مجھے آنے والے ایک میسج کی پہلے تصدیق کر لوں۔",
    SNIPPET: "میسج میں لکھا ہے (نام اور نمبر چھپا دیے گئے ہیں): “{snippet}”",
    ASK: "پیسے بھیجنے یا جواب دینے سے پہلے کیا آپ اسے چیک کرنے میں میری مدد کر سکتے ہیں؟",
    LINK: "[لنک]",
    COPIED: "کاپی ہو گیا۔ اسے گھر کے کسی فرد کی چیٹ میں پیسٹ کریں۔",
    SHARE_TITLE: "کیا آپ یہ میسج میرے لیے چیک کر سکتے ہیں؟",
  },
};

export const ASK_FAMILY_UR_NOTES: Record<string, string> = {
  BUTTON: "Button under a Scam or Check first verdict. Opens the phone's share sheet / WhatsApp with a short masked summary.",
  INTRO_SCAM: "{category} is a phrase like “ایک جعلی انعام کا پیغام” (same as the family alert). Written so it needs no gender agreement.",
  SNIPPET: "The quoted message has names and numbers replaced by chips like [شخص 1].",
};

/** For scripts/urdu-review.mjs: { en, ur, notes } with matching keys. */
export function askFamilyUrduReview(): { en: AskFamilyStrings; ur: AskFamilyStrings; notes: Record<string, string> } {
  return { en: ASK_FAMILY_STRINGS.en, ur: ASK_FAMILY_STRINGS.ur, notes: ASK_FAMILY_UR_NOTES };
}

export interface AskFamilyMessage {
  /** The whole message to share (lines joined with "\n"). */
  text: string;
  /** The masked snippet alone, as quoted in `text`. */
  snippet: string;
}

/** True when a verdict should offer the button (scam or check first). */
export function canAskFamily(result: Pick<CheckResult, "verdict">): boolean {
  return result.verdict === "scam" || result.verdict === "suspicious";
}

/**
 * The masked "ask family" message, or null for a safe verdict.
 * `names` are the names the model or detector found (out.names); `hiddenWords` the user's own hidden words.
 */
export function buildAskFamilyMessage(
  message: string,
  result: Pick<CheckResult, "verdict" | "category">,
  names: readonly string[],
  lang: UiLang,
  hiddenWords: readonly string[] = [],
): AskFamilyMessage | null {
  if (!canAskFamily(result)) return null;
  const s = ASK_FAMILY_STRINGS[lang === "ur" ? "ur" : "en"];
  const labels = labelsFor(lang === "ur" ? "ur" : "en");
  const r = maskText(typeof message === "string" ? message : "", names, hiddenWords);
  const readable = r.masked
    .replace(/\[link: [^\]]*\]/g, s.LINK)
    .replace(/\[[A-Z]+_\d+\]/g, (tok) => `[${labels.placeholderLabel(tok)}]`)
    .replace(/\s+/g, " ")
    .trim();
  const snippet = truncateMasked(readable, ASK_FAMILY_SNIPPET_MAX).text;
  const generic = result.category === "none" || result.category === "other";
  const intro =
    result.verdict === "scam"
      ? generic ? s.INTRO_SCAM_PLAIN : s.INTRO_SCAM.replace("{category}", () => labels.categoryPhrase(result.category))
      : generic ? s.INTRO_SUSPICIOUS_PLAIN : s.INTRO_SUSPICIOUS.replace("{category}", () => labels.categoryPhrase(result.category));
  const lines = [intro];
  if (snippet) lines.push(s.SNIPPET.replace("{snippet}", () => snippet));
  lines.push(s.ASK);
  const text = lines.join("\n");
  if (containsPii(text, r.map) || !looksMaskedForUpload(snippet || "-", ASK_FAMILY_SNIPPET_MAX)) {
    throw new PrivacyViolation("Ask-family message still contains private details; refusing to share.");
  }
  return { text, snippet };
}

/** WhatsApp's own share link (no number: the user picks the chat). */
export function whatsappShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
