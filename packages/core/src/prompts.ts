// Prompts. Written for a small on-device model: short, concrete, with examples.
// Bump PROMPT_VERSION when changing; Remote Config `prompt_version` can pin a version.

export const PROMPT_VERSION = "v7";

/**
 * Tiny prompt apps send on-device right after start-up to load Gemini Nano before the first real check
 * (cold start is ~35 s on CPU). Contains no user data. Ignore the answer.
 */
export const warmupPrompt = "Reply with the single word: ready";

/**
 * One line per category. Order matters: the model is told to pick the FIRST that fits, so
 * "BISP payment approved, pay a fee" lands on fake_prize, not account_blocked.
 */
export const CATEGORY_GUIDE = `fake_prize: you "won" or were "approved" for money (lottery, BISP, Ehsaas) but must pay a fee or share a code/CNIC
family_emergency: relative or friend on a new number urgently wants money
fake_payment: says they already paid you (screenshot, "sent extra, return it")
courier_fee: parcel held until you pay a fee
fake_job: easy job or high pay that needs a fee
investment: guaranteed or high profit, crypto, forex
account_blocked: bank/wallet/SIM/CNIC will be blocked unless you verify or share a PIN (no prize)
phishing_link: wants you to open a link and log in
other: other warning signs
none: normal message`;

/**
 * Stage-1 verdict prompt. Kept short on purpose: Nano re-reads it on every call (new session per call),
 * and the JSON shape is enforced by responseConstraint / responseSchema, so it is not restated here.
 * The message may be masked ([PERSON_1], [PHONE_1] ...); keep placeholders as written.
 */
export function verdictPrompt(message: string, signals: string[]): string {
  return `Check this chat message for a scam. Readers are ordinary people in Pakistan.
verdict: scam = clearly a scam pattern; suspicious = some warning signs; safe = normal chat.
Ordinary requests to talk, meet or plan with family or friends, with no money, codes or links, are safe.
category (pick the first that fits):
${CATEGORY_GUIDE}
redFlags: max 4, always incl. any ask for a PIN, code, CNIC or money; quote = short phrase copied exactly; reason = one short plain sentence, e.g. "It asks for your PIN."
advice: one calm step, one sentence, max 15 words, no semicolons or phone numbers.
names: person names in the message, else [].
language: en, roman_urdu, urdu or other.
Rule hints: ${signals.length ? signals.join(", ") : "none"}

Message:
"""
${message}
"""`;
}

/** How the second opinion's words are written: plain English, or everyday Urdu for an Urdu-mode user (QA8B-P2-09). */
export const SECOND_OPINION_LANGUAGE: Record<"en" | "ur", string> = {
  en: "Then explain in plain English, for an older parent:",
  ur: "Then explain for an older parent. Write title, explanation, steps and reportTo ONLY in Urdu script (اردو رسم الخط), in simple everyday Urdu. Never write Roman Urdu (Urdu in English letters) and never English sentences. Never write a category id or any word_with_underscores: name the scam in plain Urdu words, e.g. title \"یہ اکاؤنٹ بند ہونے کا جعلی پیغام ہے۔\". Only these words may stay in English letters: WhatsApp, OTP, CNIC, JazzCash, Easypaisa, SMS, PIN, PTA, FIA. Keep placeholders exactly as written:",
};

export function secondOpinionPrompt(maskedMessage: string, firstVerdict: string, category: string, replyLang: "en" | "ur" = "en"): string {
  return `You are a calm fraud-prevention adviser helping families in Pakistan.
A message was checked on the user's device and judged "${firstVerdict}" (category: ${category}).
Personal details were replaced with placeholders like [PERSON_1], [PHONE_1], [ACCOUNT_1], [HIDDEN_1] before it reached you. Keep placeholders exactly as written when you refer to them.

Give your own judgement first (you may disagree with the first check):
- verdict: scam, suspicious or safe; confidence: 0 to 1.
- category (first that fits):
${CATEGORY_GUIDE}
${SECOND_OPINION_LANGUAGE[replyLang === "ur" ? "ur" : "en"]}
- title: name the scam in a short sentence, e.g. 'This is a "family emergency" scam.'
- explanation: 2-3 sentences on how the scam works and the giveaway in this message.
- steps: 3-4 short, concrete steps to stay safe, in order.
- reportTo: 1-3 places to report, described generically (e.g. "Report the number to PTA", "Complain to FIA's cybercrime wing", "Call the helpline printed on your card").
- In EVERY field: no phone numbers, short codes, USSD codes, website addresses or email addresses (we can't check them). Use generic wording only.
If it is actually safe, say so clearly and explain why.

Message (masked):
"""
${maskedMessage}
"""`;
}

/**
 * Screenshot check (on-device only, image attached). Short on purpose: Nano re-reads it every call.
 * Boxes are asked for as fractions (0..1); normalizeBox also accepts percent.
 */
export function screenshotPrompt(): string {
  return `Was this "payment sent" screenshot edited or faked? Look for:
- a time or date that cannot exist on a real clock or calendar
- the phone's clock at the very top vs the payment time
- an amount or name in a different font, size or alignment from the rest
- a missing logo, header or reference number
Report only what you can see. Quote the exact value you read.
verdict: scam = clear signs of editing; suspicious = something looks off; safe = nothing found.
findings: max 3; finding and why: max 12 words each; area = amount, time, date, name, reference, status_bar, logo, layout or other.`;
}
