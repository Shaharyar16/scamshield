// Plain-language labels for verdicts and categories.
// Same names and copy as the planned `packages/core/src/labels.ts` (docs/features/check-message.md §4).
// TODO(web): when core exports labels.ts, re-export from "@scamshield/core" and delete the copies here.
import type { CheckResult, ScamCategory, Verdict } from "@scamshield/core";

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

/** Plain list of what stage 0 noticed, skipping ids with no wording (e.g. safety_notice, keyword:*). */
export function signalLabels(signals: readonly string[]): string[] {
  const out: string[] = [];
  const specificLink = signals.some((s) => s === "short_link" || s === "suspicious_domain" || s === "lookalike_domain");
  for (const s of signals) {
    if (s === "has_link" && specificLink) continue;
    const label = s.startsWith("keyword:") ? `Uses the phrase “${s.slice(8)}”.` : SIGNAL_LABEL[s];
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
export function formatSwapFooter(counts: Partial<Record<string, number>>): string | null {
  const order = ["PERSON", "PHONE", "CNIC", "ACCOUNT", "CARD", "EMAIL", "IBAN"];
  const parts: string[] = [];
  let total = 0;
  for (const k of order) {
    const n = counts[k] ?? 0;
    if (!n) continue;
    total += n;
    const word = KIND_WORD[k][1];
    parts.push(`${n} ${n === 1 ? word : `${word}s`}`);
  }
  if (!parts.length) return null;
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
export function headlineFor(r: Pick<CheckResult, "verdict" | "category" | "advice"> & { signals?: readonly string[] }): string {
  if (r.verdict === "safe") return r.advice;
  const hasLink = (r.signals ?? []).some((s) => LINK_SIGNALS.has(s));
  if (r.category === "phishing_link" && r.signals && !hasLink) return DEFAULT_NEXT_STEP[r.verdict] ?? r.advice;
  return nextStepFor(r) ?? r.advice;
}

/** Report button label: a "Check first" result isn't called a scam (QA3-P2-06). */
export function reportLabel(verdict: Verdict): string {
  return verdict === "scam" ? "Report this scam" : "Report this message";
}

const REPORT_PTA = "Report the sender’s number to PTA if it came by SMS or WhatsApp.";
const REPORT_BANK = "Call your bank or wallet on the helpline printed on your card.";
const REPORT_BLOCK = "Block the sender.";

/**
 * "Report it" rows on the second opinion (QA4-P2-05): hand-written and generic per category. The model's own
 * `reportTo` list is ignored, because it names agencies and remits we can't check (no invented facts in UI copy).
 */
export const REPORT_STEPS_BY_CATEGORY: Partial<Record<ScamCategory, string[]>> = {
  account_blocked: [REPORT_BANK, REPORT_PTA],
  phishing_link: [REPORT_BANK, REPORT_PTA],
  fake_prize: [REPORT_PTA, "If you shared a code or your CNIC, call your bank or wallet on the number printed on your card."],
  family_emergency: [REPORT_PTA, "Tell your family about the message, so they don’t fall for it either."],
  fake_payment: ["Tell the marketplace or app where you listed the item.", REPORT_PTA],
  fake_job: ["Report the advert on the site or app where you saw it.", REPORT_PTA],
};

export function reportStepsFor(category: ScamCategory): string[] {
  return REPORT_STEPS_BY_CATEGORY[category] ?? [REPORT_PTA, REPORT_BLOCK];
}
