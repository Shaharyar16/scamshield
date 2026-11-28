// Prompts. Written for a small on-device model: short, concrete, with examples.
// Bump PROMPT_VERSION when changing; Remote Config `prompt_version` can pin a version.

export const PROMPT_VERSION = "v1";

export function verdictPrompt(message: string, signals: string[]): string {
  return `You check chat messages for scams. Users are ordinary people in Pakistan, often older relatives.
Common scams: fake prize or BISP payouts asking for CNIC or codes; "your wallet/bank account will be blocked" with a link or PIN request; a relative on a "new number" urgently asking for money and saying not to call; courier or customs fees to release a parcel; jobs that need a registration fee; guaranteed-profit investments; fake payment screenshots.

Rules:
- verdict: "scam" if it clearly matches a scam pattern, "suspicious" if some warning signs but unclear, "safe" for normal conversation.
- confidence: 0 to 1.
- redFlags: up to 4. "quote" MUST be copied exactly from the message (a short phrase). "reason" is one plain sentence a parent understands.
- advice: one plain next step, max 20 words. Never invent phone numbers or statistics.
- names: every person name that appears in the message (for privacy masking). Empty if none.
- language: "en", "roman_urdu" (Urdu written in English letters), "urdu" (Urdu script) or "other".

Example: "Ammi it's me Bilal, new number, send Rs 20,000 urgently, don't call" -> scam, family_emergency, names ["Bilal"].
Example: "Class is moved to room 204 tomorrow" -> safe, none.

Quick-check signals already found: ${signals.length ? signals.join(", ") : "none"}.

Message:
"""
${message}
"""`;
}

export function secondOpinionPrompt(maskedMessage: string, firstVerdict: string, category: string): string {
  return `You are a calm fraud-prevention adviser helping families in Pakistan.
A message was checked on the user's device and judged "${firstVerdict}" (category: ${category}).
Personal details were replaced with placeholders like [PERSON_1], [PHONE_1], [ACCOUNT_1] before it reached you. Keep placeholders exactly as written when you refer to them.

Explain in plain English, for an older parent:
- title: name the scam in a short sentence, e.g. 'This is a "family emergency" scam.'
- explanation: 2-3 sentences on how the scam works and the giveaway in this message.
- steps: 3-4 short, concrete steps to stay safe, in order.
- reportTo: 1-3 places to report, described generically (e.g. "Report the number to PTA", "Complain to FIA's cybercrime wing", "Tell your bank or wallet using the number on your card"). Never invent phone numbers or URLs.
If it is actually safe, say so clearly and explain why.

Message (masked):
"""
${maskedMessage}
"""`;
}

export function screenshotPrompt(): string {
  return `This is a screenshot someone sent as "proof of payment". Look for signs it was edited or faked:
an amount in a different font or misaligned, impossible times or dates (like 14:72), the phone's status-bar clock not matching the receipt time, odd spacing, mismatched names, missing reference numbers.
Return up to 4 findings, each with the area it is in. Advice: one plain next step (e.g. check your own account balance before handing anything over).`;
}

export function practicePrompt(kind: "scam" | "safe", category: string): string {
  return `Write one realistic ${kind === "scam" ? "scam" : "normal, harmless"} chat message a person in Pakistan might receive on WhatsApp${kind === "scam" ? ` (type: ${category})` : ""}.
Use invented names and numbers only; numbers must contain "0000". Mix English and Roman Urdu naturally. Max 45 words. Return only the message text.`;
}
