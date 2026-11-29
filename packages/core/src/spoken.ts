// "Read this to me" (Phase 9.2): a verdict as short, plain sentences for text-to-speech, in English or Urdu.
// Pure: no DOM, no runtime deps. The web app and the extension speak it with the Web Speech API; Android ports it
// to TextToSpeech (same templates, same order).
//
// What is read, in this order (only what the user can already see on the verdict):
//   1. The stamp in words: "This looks like a scam. Very likely." / "یہ فراڈ لگتا ہے۔ قوی امکان۔"
//   2. The category: labelsFor(lang).categoryLabel (skipped for "none" and when not given), or `categoryLabel` as shown.
//   3. The one next step (the slip's heading), as shown. Default: labelsFor(lang).nextStepFor (none for safe).
//   4. An optional detail line as shown (the second opinion's explanation).
//   5. "Warning signs:" then "One: <reason>." for each sign as shown (model reasons included, as shown).
//   6. An optional numbered "What to do:" list (the second opinion's steps).
// Mask tokens are never read as brackets: "[PERSON_1]" → "a name", "[PHONE_1]" → "a number", "[link: x.top]" → "a link".
//
// Fixed words live in SPOKEN_STRINGS (en + ur). Everything else comes from labelsFor(lang) or from the caller.

import type { ScamCategory, ScreenshotResult, Verdict } from "./types.ts";
import { labelsFor, type UiLang } from "./i18n.ts";
import { maskText } from "./redact.ts";

export interface SpokenStrings {
  /** The stamp as a sentence. Screenshots use `suspicious` (always "Check first"). */
  STAMP: Record<Verdict, string>;
  WARNING_SIGNS: string;
  WHAT_TO_DO: string;
  /** Spoken list numbers 1..10; 11 and up are read as digits. */
  NUMBER: readonly string[];
  /** "{n}: {text}" */
  NUMBERED: string;
  /** How a mask token is read aloud. */
  PLACEHOLDER: Record<"name" | "number" | "email" | "word" | "link" | "detail", string>;
}

export const SPOKEN_STRINGS: Record<UiLang, SpokenStrings> = {
  en: {
    STAMP: { scam: "This looks like a scam.", suspicious: "Check first.", safe: "This looks safe." },
    WARNING_SIGNS: "Warning signs:",
    WHAT_TO_DO: "What to do:",
    NUMBER: ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"],
    NUMBERED: "{n}: {text}",
    PLACEHOLDER: { name: "a name", number: "a number", email: "an email address", word: "a hidden word", link: "a link", detail: "a hidden detail" },
  },
  ur: {
    STAMP: { scam: "یہ فراڈ لگتا ہے۔", suspicious: "پہلے تصدیق کریں۔", safe: "یہ محفوظ لگتا ہے۔" },
    WARNING_SIGNS: "خطرے کی نشانیاں:",
    WHAT_TO_DO: "کیا کریں:",
    NUMBER: ["ایک", "دو", "تین", "چار", "پانچ", "چھ", "سات", "آٹھ", "نو", "دس"],
    NUMBERED: "{n}: {text}",
    PLACEHOLDER: { name: "ایک نام", number: "ایک نمبر", email: "ایک ای میل ایڈریس", word: "ایک چھپا ہوا لفظ", link: "ایک لنک", detail: "ایک چھپی ہوئی تفصیل" },
  },
};

/** Reviewer notes for docs/URDU_REVIEW.md (keys like "STAMP.scam"). */
export const SPOKEN_UR_NOTES: Record<string, string> = {
  "STAMP.scam": "Read aloud first, then the small stamp line (e.g. “قوی امکان”).",
  "NUMBER.0": "List numbers are read as words: “ایک: …”, “دو: …”.",
  "PLACEHOLDER.name": "Read instead of a hidden name chip like [PERSON_1], inside a sentence.",
  "PLACEHOLDER.number": "Read instead of a hidden phone, CNIC, account, card or IBAN number.",
};

/** For scripts/urdu-review.mjs: { en, ur, notes } with matching keys. */
export function spokenUrduReview(): { en: SpokenStrings; ur: SpokenStrings; notes: Record<string, string> } {
  return { en: SPOKEN_STRINGS.en, ur: SPOKEN_STRINGS.ur, notes: SPOKEN_UR_NOTES };
}

export interface SpokenInput {
  verdict: Verdict;
  /** 0..1, picks "Very likely" / "Likely" for a scam stamp. */
  confidence: number;
  category?: ScamCategory;
  /** The category line as shown, when a surface words it its own way (the extension card's title). "" = none. */
  categoryLabel?: string;
  /** "screenshot": the stamp is always "Check first" with the edit signal as its small line. */
  kind?: "message" | "screenshot";
  editSignal?: ScreenshotResult["editSignal"];
  /** The small stamp line as shown (e.g. "Quick check"). Default: labelsFor(lang).stampFor / screenshotStamp. */
  stampSmall?: string;
  /** The heading as shown: the one next step. Default: labelsFor(lang).nextStepFor (none for safe). "" = none. */
  nextStep?: string;
  /** One more paragraph as shown (e.g. the second opinion's explanation). */
  detail?: string;
  /** Warning signs as shown, in order, in the words on screen. Default: `redFlags` reasons (none for safe). */
  reasons?: readonly string[];
  redFlags?: readonly { reason: string }[];
  /** A numbered "What to do" list as shown. */
  steps?: readonly string[];
}

export interface SpokenOptions {
  /**
   * The voice may run on a server (Web Speech `localService === false`). Every caller-provided line (next step,
   * detail, reasons, steps) is masked on this device first (maskText, plus `names`), so no name, number or account
   * reaches it. Fixed texts are not user data and are read as they are.
   */
  online?: boolean;
  /** Names known on this device (e.g. found by Gemini Nano) to mask when `online`. */
  names?: readonly string[];
}

export interface SpokenSummary {
  lang: UiLang;
  /** One utterance each (short utterances avoid Chrome cutting long speech off). */
  sentences: string[];
  /** sentences joined by a space. */
  text: string;
}

const TOKEN_RE = /\[(?:([A-Z]+)_\d+|link:[^\]]*)\]/g;
const NUMBER_KINDS = new Set(["PHONE", "CNIC", "ACCOUNT", "CARD", "IBAN"]);
const URDU_SCRIPT = /[؀-ۿ]/;
const TERMINAL = /[.!?۔؟:…]["'”’)]*$/u;

/** Replace mask tokens with plain words ("[PERSON_1]" → "a name"), so speech never says "bracket". */
export function speakableText(text: string, lang: UiLang): string {
  const P = SPOKEN_STRINGS[lang].PLACEHOLDER;
  return text
    .replace(TOKEN_RE, (_m, kind?: string) => {
      if (!kind) return P.link;
      if (kind === "PERSON") return P.name;
      if (NUMBER_KINDS.has(kind)) return P.number;
      if (kind === "EMAIL") return P.email;
      if (kind === "HIDDEN") return P.word;
      return P.detail;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** End a line with a full stop in its own script ("." or "۔") unless it already ends a sentence. */
function sentence(text: string): string {
  const s = text.trim();
  if (!s || TERMINAL.test(s)) return s;
  return s + (URDU_SCRIPT.test(s) ? "۔" : ".");
}

function fillNumbered(template: string, n: string, text: string): string {
  return template.replace("{n}", () => n).replace("{text}", () => text);
}

/**
 * The verdict as short plain sentences in `lang`. Pure.
 *
 *   spokenSummary({ verdict: "scam", confidence: 0.92, category: "fake_prize", redFlags }, "en").text
 *   → "This looks like a scam. Very likely. Fake prize message. Delete it. A real prize … by message.
 *      Warning signs: One: Asks for a code, PIN or password. Two: …"
 */
export function spokenSummary(input: SpokenInput, lang: UiLang, opts: SpokenOptions = {}): SpokenSummary {
  const S = SPOKEN_STRINGS[lang];
  const L = labelsFor(lang);
  const screenshot = input.kind === "screenshot";
  const stampVerdict: Verdict = screenshot ? "suspicious" : input.verdict;
  const defaultSmall = screenshot
    ? L.screenshotStamp({ editSignal: input.editSignal ?? (input.verdict === "scam" ? "looks_edited" : input.verdict === "safe" ? "no_edits_found" : "cant_confirm") }).small
    : L.stampFor(input.verdict, input.confidence).small;
  const known = (opts.names ?? []).filter((n) => typeof n === "string");
  /** A caller-provided line: masked on this device first when the voice may be online, then made speakable. */
  // Placeholder words follow the line's own script: an English model reason inside the Urdu UI reads "a name".
  const shown = (text: string): string =>
    speakableText(opts.online ? maskText(text, known).masked : text, lang === "ur" && !URDU_SCRIPT.test(text) ? "en" : lang);

  const out: string[] = [];
  const push = (s: string) => {
    const v = sentence(s);
    if (v) out.push(v);
  };

  push(S.STAMP[stampVerdict]);
  push(input.stampSmall ?? defaultSmall);
  if (input.categoryLabel !== undefined) push(input.categoryLabel);
  else if (input.category && input.category !== "none") push(L.categoryLabel(input.category));

  const next = input.nextStep ?? (screenshot ? undefined : L.nextStepFor({ verdict: input.verdict, category: input.category ?? "other" }));
  if (next) push(shown(next));
  if (input.detail) push(shown(input.detail));

  const reasons = (input.reasons ?? (input.verdict === "safe" ? [] : (input.redFlags ?? []).map((f) => f.reason)))
    .map((r) => (typeof r === "string" ? shown(r) : ""))
    .filter((r) => r.length > 0);
  const list = (heading: string, items: readonly string[]) => {
    if (!items.length) return;
    push(heading);
    items.forEach((item, i) => push(fillNumbered(S.NUMBERED, S.NUMBER[i] ?? String(i + 1), sentence(item))));
  };
  list(S.WARNING_SIGNS, reasons);
  list(S.WHAT_TO_DO, (input.steps ?? []).map((s) => (typeof s === "string" ? shown(s) : "")).filter(Boolean));

  return { lang, sentences: out, text: out.join(" ") };
}

// ---------------------------------------------------------------------------------------------
// Voice choice (pure, so every surface picks the same way).

/** The parts of a Web Speech `SpeechSynthesisVoice` (or an Android TTS voice) the choice needs. */
export interface VoiceLike {
  lang: string;
  /** true = runs on this device; false = the browser sends the text to a speech server. */
  localService: boolean;
  name?: string;
  default?: boolean;
}

export interface VoicePick<V extends VoiceLike> {
  voice: V;
  /** The voice is not on this device (say so, and pass `online: true` to spokenSummary). */
  online: boolean;
}

/** "en_US" → "en-us". */
function tag(lang: string): string {
  return lang.trim().replace(/_/g, "-").toLowerCase();
}

/** Region preference inside a language: Pakistan first, then the closest everyday accents. */
const REGION_RANK: Record<UiLang, readonly string[]> = {
  ur: ["ur-pk", "ur-in", "ur"],
  en: ["en-pk", "en-in", "en-gb", "en-us"],
};

/** Does this voice speak the UI language? Urdu: "ur" / "ur-*"; English: "en" / "en-*". */
export function voiceSpeaks(v: Pick<VoiceLike, "lang">, lang: UiLang): boolean {
  const t = tag(v.lang);
  return t === lang || t.startsWith(`${lang}-`);
}

/**
 * The best voice for the UI language, or null when none speaks it (e.g. no Urdu voice installed).
 * Order: on-device voices before online ones (privacy), then the region (ur-PK, en-PK, en-IN, en-GB, en-US),
 * then the system default, then the list order.
 */
export function pickVoice<V extends VoiceLike>(voices: readonly V[], lang: UiLang): VoicePick<V> | null {
  const ranks = REGION_RANK[lang];
  let best: { v: V; score: number; i: number } | null = null;
  voices.forEach((v, i) => {
    if (!v || typeof v.lang !== "string" || !voiceSpeaks(v, lang)) return;
    const r = ranks.indexOf(tag(v.lang));
    const score = (v.localService ? 1000 : 0) + (r >= 0 ? (ranks.length - r) * 10 : 0) + (v.default ? 1 : 0);
    if (!best || score > best.score) best = { v, score, i };
  });
  const b = best as { v: V; score: number; i: number } | null;
  return b ? { voice: b.v, online: !b.v.localService } : null;
}
