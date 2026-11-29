// Prompts. Written for a small on-device model: short, concrete, with examples.
// Bump PROMPT_VERSION when changing; Remote Config `prompt_version` can pin a version.

export const PROMPT_VERSION = "v6";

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

export function secondOpinionPrompt(maskedMessage: string, firstVerdict: string, category: string): string {
  return `You are a calm fraud-prevention adviser helping families in Pakistan.
A message was checked on the user's device and judged "${firstVerdict}" (category: ${category}).
Personal details were replaced with placeholders like [PERSON_1], [PHONE_1], [ACCOUNT_1], [HIDDEN_1] before it reached you. Keep placeholders exactly as written when you refer to them.

Give your own judgement first (you may disagree with the first check):
- verdict: scam, suspicious or safe; confidence: 0 to 1.
- category (first that fits):
${CATEGORY_GUIDE}
Then explain in plain English, for an older parent:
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
  return `Is this "payment sent" screenshot edited or fake? Check:
- impossible times or dates (14:72, 31 Feb)
- the phone's top status-bar clock vs the payment time
- amounts or names in a different font, size or alignment, or amounts that don't match each other
- a cropped or missing header, logo or reference number
verdict: scam = clear signs of editing; suspicious = something looks off; safe = none found.
findings: max 4; area = amount, time, date, name, reference, status_bar, logo, layout or other; box = [x, y, w, h] as fractions 0 to 1 of the image, only if sure.
advice: one plain step, max 20 words.`;
}
