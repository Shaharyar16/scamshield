// Plain-language labels for verdicts and categories.
// Same names and copy as the planned `packages/core/src/labels.ts` (docs/features/check-message.md §4).
// TODO(web): when core exports labels.ts, re-export from "@scamshield/core" and delete the copies here.
import { CORE_STRINGS, labelsFor, type CheckResult, type ScamCategory, type UiLang, type Verdict } from "@scamshield/core";
import { translate } from "../i18n/translate";
import type { StringKey } from "../i18n/strings";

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

/** What the stamp shows. A screenshot is always "Check first", never "Scam" or "Looks safe" (screenshot-check.md),
 *  so history and Under the hood show the same stamp the user saw on /check. */
export function shownVerdict(verdict: Verdict, isScreenshot: boolean): Verdict {
  return isScreenshot ? "suspicious" : verdict;
}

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

/** "0.4 s" / "14.2 s" with one decimal; "under 0.1 s" for instant checks. */
export function formatLatency(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "";
  if (ms < 100) return "under 0.1 s";
  const s = ms / 1000;
  return `${s < 100 ? s.toFixed(1) : Math.round(s)} s`;
}

/** Generic "What to do" line shown under the model's own advice when the page doesn't pass one. */
export const DEFAULT_NEXT_STEP: Record<Verdict, string | undefined> = {
  scam: "Delete it and don’t reply. If you’re worried, contact the company or person yourself on a number you already trust.",
  suspicious:
    "Don’t send money or codes yet. Check with the person or company yourself, on a number you already trust.",
  safe: undefined,
};

/**
 * QA1-P1-08: the "What to do" box matches the kind of scam, so it backs up the headline instead of giving a
 * second, different instruction (no "contact the company" on a family emergency). No invented facts.
 */
export const NEXT_STEP_BY_CATEGORY: Partial<Record<ScamCategory, string>> = {
  family_emergency: "Call them on the number you already have. Ask something only they would know.",
  fake_prize: "Delete it. A real prize or payment never asks you for a fee, a code or your CNIC by message.",
  account_blocked: "Delete it. If you’re worried, open your wallet or bank app yourself, or call the helpline printed on your card.",
  courier_fee: "Delete it. Track the parcel yourself on the courier’s own app or website.",
  fake_job: "Don’t pay any fee. Real employers don’t charge you to start work.",
  fake_payment: "Open your own wallet or bank app and check your balance. A screenshot is never proof of payment.",
  investment: "Don’t send money. A promise of guaranteed profit is a classic scam sign.",
  phishing_link: "Don’t open the link. If you need the website, type its address yourself.",
};

/** The one plain next step for a verdict: by kind of scam, else the generic line. None for safe. */
export function nextStepFor(r: Pick<CheckResult, "verdict" | "category">): string | undefined {
  if (r.verdict === "safe") return undefined;
  return NEXT_STEP_BY_CATEGORY[r.category] ?? DEFAULT_NEXT_STEP[r.verdict];
}

/** Stage-0 signal ids (packages/core heuristics) in plain words. Used for quick-look results. */
export const SIGNAL_LABEL: Record<string, string> = {
  credential_ask: "Asks for a code, PIN or password.",
  whatsapp_code: "Asks for a code that came by WhatsApp or SMS.",
  cnic_ask: "Asks for your CNIC number.",
  prize: "Says you won money or a prize.",
  threat_block: "Threatens to block or close your account.",
  new_number: "Says they have a new number.",
  money_to_number: "Asks you to send money to a number.",
  money_request: "Asks you to send money.",
  dont_call: "Asks you not to call them.",
  fee_to_release: "Asks for a fee to release a parcel or payment.",
  job_easy_money: "Offers easy money for little work.",
  fake_payment: "Talks about a payment you can’t see in your own account.",
  investment: "Promises investment profits.",
  urgency: "Rushes you to act quickly.",
  money_need: "Says they urgently need money.",
  upfront_fee: "Asks for a fee before you get anything.",
  payment_claim: "Says they already sent you money.",
  too_good: "Sounds too good to be true.",
  scarcity: "Says there are only a few places left.",
  impersonate_official: "Claims to be from an official body.",
  verify_update: "Asks you to verify or update your details.",
  unknown_contact: "Comes from someone you may not know.",
  has_link: "Contains a link.",
  short_link: "Uses a short link that hides where it goes.",
  suspicious_domain: "The link goes to an unusual website.",
  lookalike_domain: "The link looks like a fake copy of a real website.",
};

/** Plain list of what stage 0 noticed, skipping ids with no wording (e.g. safety_notice, keyword:*). Urdu wording comes from core. */
export function signalLabels(signals: readonly string[], lang: UiLang = "en"): string[] {
  const out: string[] = [];
  const specificLink = signals.some((s) => s === "short_link" || s === "suspicious_domain" || s === "lookalike_domain");
  const ur = lang === "ur" ? labelsFor("ur") : null;
  for (const s of signals) {
    if (s === "has_link" && specificLink) continue;
    const label = ur
      ? s.startsWith("keyword:") || (SIGNAL_LABEL[s] && s in CORE_STRINGS.ur.SIGNAL_LABEL)
        ? ur.signalLabel(s)
        : undefined
      : s.startsWith("keyword:")
        ? `Uses the phrase “${s.slice(8)}”.`
        : SIGNAL_LABEL[s];
    if (label && !out.includes(label)) out.push(label);
  }
  return out;
}

const KIND_WORD: Record<string, [string, string]> = {
  PERSON: ["Person", "name"],
  PHONE: ["Phone", "phone number"],
  CNIC: ["CNIC", "CNIC"],
  ACCOUNT: ["Account", "account number"],
  CARD: ["Card", "card number"],
  EMAIL: ["Email", "email address"],
  IBAN: ["IBAN", "IBAN"],
};

/** "[PERSON_1]" -> "Person 1". Unknown tokens are returned without brackets. */
export function placeholderLabel(token: string): string {
  const m = /^\[([A-Z]+)_(\d+)\]$/.exec(token);
  if (!m) return token.replace(/^\[|\]$/g, "");
  return `${KIND_WORD[m[1]]?.[0] ?? m[1].charAt(0) + m[1].slice(1).toLowerCase()} ${m[2]}`;
}

/** Footer on /check/explain, built only from what was really masked. Null when nothing was masked. */
export function formatSwapFooter(counts: Partial<Record<string, number>>, lang: UiLang = "en"): string | null {
  const order = ["PERSON", "PHONE", "CNIC", "ACCOUNT", "CARD", "EMAIL", "IBAN"];
  const parts: string[] = [];
  let total = 0;
  for (const k of order) {
    const n = counts[k] ?? 0;
    if (!n) continue;
    total += n;
    const word = lang === "ur" ? translate("ur", `swap.kind.${k}` as StringKey) : KIND_WORD[k][1];
    parts.push(lang === "ur" ? `${n} ${word}` : `${n} ${n === 1 ? word : `${word}s`}`);
  }
  if (!parts.length) return null;
  if (lang === "ur") {
    const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join("، ")} ${translate("ur", "swap.and")} ${parts[parts.length - 1]}`;
    return translate("ur", "swap.footer", { list });
  }
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return `${list} ${total === 1 ? "was" : "were"} swapped back in on your laptop. Gemini only ever saw placeholders.`;
}

/** UTF-8 byte length (what "bytes sent" means). */
export function utf8Bytes(s: string): number {
  return new TextEncoder().encode(s).length;
}

const LINK_SIGNALS = new Set(["has_link", "low_risk_link", "short_link", "suspicious_domain", "lookalike_domain"]);

/**
 * The slip's headline: exactly one plain, hand-written next step for scam / check-first results (QA3-P1-03),
 * whatever stage answered. Model advice varies run to run and can be alarming, so it never heads the card.
 * A details request with no link is filed under "fake website" by the rules; "don't open the link" would be wrong there.
 * Safe results keep their own short line.
 */
export function headlineFor(r: Pick<CheckResult, "verdict" | "category" | "advice"> & { signals?: readonly string[] }, lang: UiLang = "en"): string {
  if (r.verdict === "safe") return r.advice;
  const hasLink = (r.signals ?? []).some((s) => LINK_SIGNALS.has(s));
  if (lang === "ur") {
    const L = labelsFor("ur");
    if (r.category === "phishing_link" && r.signals && !hasLink) return L.defaultNextStep(r.verdict) ?? r.advice;
    return L.nextStepFor(r) ?? r.advice;
  }
  if (r.category === "phishing_link" && r.signals && !hasLink) return DEFAULT_NEXT_STEP[r.verdict] ?? r.advice;
  return nextStepFor(r) ?? r.advice;
}

/** Report button label: a "Check first" result isn't called a scam (QA3-P2-06). */
export function reportLabel(verdict: Verdict, lang: UiLang = "en"): string {
  return translate(lang, verdict === "scam" ? "report.thisScam" : "report.thisMessage");
}

const REPORT_PTA = "report.stepPta";
const REPORT_BANK = "report.stepBank";
const REPORT_BLOCK = "report.stepBlock";

/**
 * "Report it" rows on the second opinion (QA4-P2-05): hand-written and generic per category. The model's own
 * `reportTo` list is ignored, because it names agencies and remits we can't check (no invented facts in UI copy).
 */
const REPORT_KEYS_BY_CATEGORY: Partial<Record<ScamCategory, StringKey[]>> = {
  account_blocked: [REPORT_BANK, REPORT_PTA],
  phishing_link: [REPORT_BANK, REPORT_PTA],
  fake_prize: [REPORT_PTA, "report.stepPrize"],
  family_emergency: [REPORT_PTA, "report.stepFamily"],
  fake_payment: ["report.stepMarketplace", REPORT_PTA],
  fake_job: ["report.stepAdvert", REPORT_PTA],
};

/** English rows (kept for tests and callers that don't pass a language). */
export const REPORT_STEPS_BY_CATEGORY: Partial<Record<ScamCategory, string[]>> = Object.fromEntries(
  Object.entries(REPORT_KEYS_BY_CATEGORY).map(([c, keys]) => [c, keys.map((k) => translate("en", k))]),
);

export function reportStepsFor(category: ScamCategory, lang: UiLang = "en"): string[] {
  return (REPORT_KEYS_BY_CATEGORY[category] ?? [REPORT_PTA, REPORT_BLOCK]).map((k) => translate(lang, k));
}

let EN_REASON_ID: Map<string, string> | null = null;

/**
 * Warning-sign text in the UI language. Rules (and model flags that core `reconcileFlags` matched to a rule) carry
 * core's fixed English sentence; in Urdu that sentence is swapped for core's Urdu one. Anything else is a model's own
 * words and is shown as returned.
 */
export function localFlagReason(reason: string, lang: UiLang): string {
  if (lang === "en") return reason;
  if (!EN_REASON_ID) {
    EN_REASON_ID = new Map();
    for (const [id, text] of Object.entries(CORE_STRINGS.en.SIGNAL_LABEL)) EN_REASON_ID.set(text, id);
    for (const [id, text] of Object.entries(SIGNAL_LABEL)) if (!EN_REASON_ID.has(text)) EN_REASON_ID.set(text, id);
  }
  const id = EN_REASON_ID.get(reason);
  if (id) return labelsFor(lang).signalLabel(id);
  const kw = /^Contains “(.+)”, a word seen in recent scams\.$/.exec(reason) ?? /^Uses the phrase “(.+)”\.$/.exec(reason);
  return kw ? labelsFor(lang).signalLabel(`keyword:${kw[1]}`) : reason;
}
