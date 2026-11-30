// Plain-language labels shared by the web app and the extension.
// The first block mirrors apps/web/src/lib/verdictLabels.ts exactly (same names, same copy), so the web
// app can re-export from "@scamshield/core" and delete its copy. Copy rules: sentence case, plain English.

import type { Language, RedFlag, ScamCategory, ScreenshotArea, ScreenshotResult, Verdict } from "./types.ts";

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
 * QA1-P1-08: the "What to do" step matches the kind of scam (mirrors apps/web/src/lib/verdictLabels.ts).
 * No invented facts.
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
export function nextStepFor(r: { verdict: Verdict; category: ScamCategory }): string | undefined {
  if (r.verdict === "safe") return undefined;
  return NEXT_STEP_BY_CATEGORY[r.category] ?? DEFAULT_NEXT_STEP[r.verdict];
}

// ---------------------------------------------------------------------------------------------
// Additions from the feature specs (check-message, report-flow, community-board, screenshot-check).

/** Stage-0 signal ids → one plain sentence (under-the-hood page, rules-only results). */
export const SIGNAL_LABEL: Record<string, string> = {
  credential_ask: "Asks for a code, PIN or password.",
  whatsapp_code: "Asks for a code that came by WhatsApp or SMS.",
  cnic_ask: "Asks for your CNIC or ID card number.",
  details_ask: "Asks for your bank, card or account details.",
  prize: "Says you won a prize or were approved for money.",
  threat_block: "Threatens to block or close your account.",
  urgency: "Rushes you to act right now.",
  money_request: "Asks you to send money.",
  money_to_number: "Asks you to send money to a number or account.",
  money_need: "Says they urgently need money.",
  new_number: "Says this is a new number or a friend’s phone.",
  dont_call: "Tells you not to call.",
  fee_to_release: "Asks for a fee to release a parcel.",
  job_easy_money: "Offers easy money for simple work.",
  upfront_fee: "Asks for a fee before you get anything.",
  fake_payment: "Points to a screenshot as proof of payment.",
  payment_claim: "Says they already paid you.",
  loan_offer: "Says a loan is approved, usually before asking for a fee.",
  stranger_friendly: "A stranger being unusually friendly.",
  account_alert: "Warns about unusual activity on your account.",
  reassurance: "Reports money that already moved and asks for nothing.",
  too_good: "Sounds too good to be true.",
  investment: "Promises guaranteed or very high profit.",
  scarcity: "Says there are only a few places left.",
  impersonate_official: "Uses the name of a government body, bank or helpline.",
  verify_update: "Asks you to verify or update your details.",
  unknown_contact: "Comes from someone you don’t know.",
  contact_number: "Asks you to contact them on a number.",
  has_link: "Contains a link.",
  short_link: "Uses a short link that hides where it goes.",
  suspicious_domain: "The link ends in an address often used by scam sites.",
  lookalike_domain: "The link copies a real name with extra words or numbers.",
  safety_notice: "Reads like a genuine “never share your code” notice.",
};

export function signalLabel(id: string): string {
  if (id.startsWith("keyword:")) return `Contains “${id.slice(8)}”, a word seen in recent scams.`;
  return SIGNAL_LABEL[id] ?? "Has a warning sign.";
}

const PLACEHOLDER_KIND: Record<string, string> = {
  PERSON: "Person", PHONE: "Phone", ACCOUNT: "Account", CNIC: "CNIC", CARD: "Card", EMAIL: "Email", IBAN: "IBAN", HIDDEN: "Hidden word",
};

/** Screen-reader text for a mask chip. */
export const PLACEHOLDER_ARIA: Record<string, string> = {
  PERSON: "hidden name", HIDDEN: "hidden word", PHONE: "hidden phone number", ACCOUNT: "hidden account number", CNIC: "hidden CNIC number",
  CARD: "hidden card number", EMAIL: "hidden email address", IBAN: "hidden bank account (IBAN)", LINK: "link, website name only",
};

/** "[PERSON_1]" → "Person 1"; "[link: x.top/…]" → "Link: x.top"; anything else is returned unchanged. */
export function placeholderLabel(token: string): string {
  const m = token.match(/^\[([A-Z]+)_(\d+)\]$/);
  if (m && PLACEHOLDER_KIND[m[1]]) return `${PLACEHOLDER_KIND[m[1]]} ${m[2]}`;
  const l = token.match(/^\[link: ([^\]/]+)(?:\/…)?\]$/);
  if (l) return `Link: ${l[1]}`;
  return token;
}

export interface MaskedPart { text: string; placeholder?: { kind: string; label: string; aria: string } }

/** Split masked text into plain text and placeholder parts, for a MaskedText renderer. */
export function splitMasked(masked: string): MaskedPart[] {
  const parts: MaskedPart[] = [];
  const re = /\[(?:[A-Z]+_\d+|link: [^\]]+)\]/g;
  let last = 0;
  for (const m of masked.matchAll(re)) {
    const i = m.index ?? 0;
    if (i > last) parts.push({ text: masked.slice(last, i) });
    const kind = m[0].startsWith("[link:") ? "LINK" : m[0].slice(1, m[0].indexOf("_"));
    parts.push({ text: m[0], placeholder: { kind, label: placeholderLabel(m[0]), aria: PLACEHOLDER_ARIA[kind] ?? "hidden detail" } });
    last = i + m[0].length;
  }
  if (last < masked.length) parts.push({ text: masked.slice(last) });
  return parts;
}

/**
 * Red flags in reading order with their position in the message, so the UI can underline and number them.
 * Flags whose quote isn't in the message are dropped; overlapping flags keep the first.
 */
export function orderFlags(message: string, flags: readonly RedFlag[]): (RedFlag & { start: number; end: number })[] {
  const lower = message.toLowerCase();
  const placed = flags
    .map((f) => ({ ...f, start: lower.indexOf(f.quote.toLowerCase()) }))
    .filter((f) => f.quote.length > 0 && f.start >= 0)
    .map((f) => ({ ...f, end: f.start + f.quote.length }))
    .sort((a, b) => a.start - b.start);
  const out: (RedFlag & { start: number; end: number })[] = [];
  for (const f of placed) if (!out.length || f.start >= out[out.length - 1].end) out.push(f);
  return out;
}

export const LANGUAGE_LABEL: Record<Language, string> = { en: "English", roman_urdu: "Roman Urdu", urdu: "Urdu", other: "Other" };

export type ReportSite = "whatsapp" | "gmail" | "sms" | "web" | "other";
/** "Where they arrive" labels on the community board. */
export const SITE_LABEL: Record<ReportSite, string> = { whatsapp: "WhatsApp", sms: "SMS", gmail: "Email", web: "Websites", other: "Other" };

/** Community board titles and subtitles (shorter design titles). */
export const COMMUNITY_LABEL: Record<Exclude<ScamCategory, "none">, { title: string; subtitle: string }> = {
  fake_prize: { title: "Fake prize draw", subtitle: "Asks for CNIC and a code" },
  account_blocked: { title: "Account blocked", subtitle: "Fake link, asks for PIN" },
  family_emergency: { title: "Family emergency", subtitle: "New number, urgent money" },
  courier_fee: { title: "Courier fee", subtitle: "Pay to release a parcel" },
  fake_job: { title: "Fake job offer", subtitle: "Asks for a joining fee" },
  fake_payment: { title: "Fake payment proof", subtitle: "A screenshot instead of money" },
  investment: { title: "Too-good investment", subtitle: "Promises guaranteed profit" },
  phishing_link: { title: "Fake login link", subtitle: "Steals passwords and card details" },
  other: { title: "Other scams", subtitle: "Doesn’t fit a known pattern" },
};

/** Pin-rail labels for screenshot findings without a box. */
export const SCREENSHOT_AREA_LABEL: Record<ScreenshotArea, string> = {
  amount: "Amount", time: "Time", date: "Date", name: "Name", reference: "Reference",
  status_bar: "Phone clock", logo: "Logo", layout: "Layout", other: "Other",
};

/** A screenshot is never proof of payment: always the amber "Check first" stamp. */
export function screenshotStamp(r: Pick<ScreenshotResult, "editSignal">): { tone: "amber"; big: "Check first"; small: string } {
  const small = r.editSignal === "looks_edited" ? "Looks edited" : r.editSignal === "cant_confirm" ? "Can’t confirm" : "No edits found";
  return { tone: "amber", big: "Check first", small };
}
