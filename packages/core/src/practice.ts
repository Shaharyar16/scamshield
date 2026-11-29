// "Spot the scam" practice (docs/features/practice.md). Fully local: generation only via runOnDevice
// (ONLY_ON_DEVICE); otherwise a bundled bank of invented messages. Never runHybrid/runCloud.

import type { ModelAdapters, RedFlag, ScamCategory } from "./types.ts";
import { CATEGORY_GUIDE } from "./prompts.ts";
import { parseJson } from "./router.ts";

export type PracticeKind = "scam" | "safe";
export type ScamOnly = Exclude<ScamCategory, "none" | "other">;

export interface PracticeItem {
  /** "bank-07" | "gen-<timestamp>" */
  id: string;
  kind: PracticeKind;
  /** "none" when kind === "safe" */
  category: ScamCategory;
  /** "+92 311 0000482", "Ammi", "Office group" */
  sender: string;
  /** 20..320 chars */
  text: string;
  /** 1..4 for scam (quotes appear verbatim in text); [] for safe */
  redFlags: RedFlag[];
  /** [] for scam; 1..2 sentences for safe */
  whySafe: string[];
  /** One plain next step, <= 25 words */
  tip: string;
  origin: "on-device" | "bank";
}

export interface PracticeSlot { kind: PracticeKind; category: ScamCategory }

export const PRACTICE_SCAM_CATEGORIES: readonly ScamOnly[] = ["fake_prize", "account_blocked", "family_emergency", "courier_fee",
  "fake_job", "fake_payment", "investment", "phishing_link"];

export const practiceSchema = {
  type: "object",
  properties: {
    sender: { type: "string" },
    text: { type: "string" },
    redFlags: { type: "array", items: { type: "object", properties: { quote: { type: "string" }, reason: { type: "string" } }, required: ["quote", "reason"] } },
    whySafe: { type: "array", items: { type: "string" } },
    tip: { type: "string" },
  },
  required: ["sender", "text", "redFlags", "whySafe", "tip"],
} as const;

/** Local scenario ideas per category, for variety without sampling options. */
export const SCENARIO_HINTS: Record<ScamOnly | "none", readonly string[]> = {
  fake_prize: ["a lucky draw on a mobile network", "a government payout", "a TV game show prize", "a shopping app anniversary gift"],
  account_blocked: ["a mobile wallet about to be blocked", "a SIM that will be closed", "a bank card that is locked", "a CNIC that needs re-verification"],
  family_emergency: ["a son on a new number after an accident", "a daughter whose phone broke, needing fees", "a cousin stuck at a hospital"],
  courier_fee: ["a parcel held at customs", "a delivery with a wrong address", "a parcel that needs a redelivery fee"],
  fake_job: ["liking videos for money", "online data entry with a joining fee", "a part-time job abroad needing a visa fee"],
  fake_payment: ["a buyer who sent a payment screenshot for a phone", "someone who says they sent extra money by mistake"],
  investment: ["guaranteed daily crypto profit", "a doubling scheme in a WhatsApp group", "a forex plan with fixed weekly returns"],
  phishing_link: ["a fake login page for a chat app", "a fake bank security page", "a fake streaming payment page"],
  none: ["a relative asking to bring groceries", "a class group notice", "a delivery update with no fee and no link", "a friend planning dinner",
    "an office meeting change", "a bill reminder that says to pay in your own app"],
};

function categoryDescription(category: ScamCategory): string {
  const line = CATEGORY_GUIDE.split("\n").find((l) => l.startsWith(`${category}:`));
  return line ? line.slice(category.length + 1).trim() : "a common scam";
}

/** JSON prompt for one practice message. Kind and category are chosen by the client, not the model. */
export function practicePrompt(kind: PracticeKind, category: ScamCategory, scenarioHint: string): string {
  const head = "Write one realistic practice message for a scam-awareness game. Players are ordinary people in Pakistan, often older relatives.";
  const type = kind === "scam"
    ? `Type: a SCAM message of type "${category}" (${categoryDescription(category)}). Scenario idea: ${scenarioHint}.`
    : `Type: an ordinary, harmless message (not a scam). Scenario idea: ${scenarioHint}.`;
  const flags = kind === "scam"
    ? `- redFlags: 2 to 4 warning signs. "quote" MUST be copied exactly from text (a short phrase). "reason" is one plain sentence a parent understands.
- whySafe: empty list.`
    : `- redFlags: empty list.
- whySafe: 1 or 2 plain sentences on why this message is fine.`;
  return `${head}
${type}
Rules:
- text: a WhatsApp or SMS message, max 45 words, English or English mixed with Roman Urdu.
- Use invented names only. Every phone or account number must contain "0000" (like 0311 0000482). Links must be made-up addresses.
- sender: who it appears to come from (an invented number, name or group).
${flags}
- tip: one plain next step, max 20 words. Never invent helpline numbers, websites or statistics.
Return only JSON.`;
}

/** Every 7+ digit run (spaces/dashes ignored) must contain "0000" so no real number can appear. */
function numbersAreInvented(s: string): boolean {
  const runs = s.replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0)).match(/\d(?:[\s-]?\d){6,}/g) ?? [];
  return runs.every((r) => r.replace(/\D/g, "").includes("0000"));
}

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/** Validate and tidy a generated (or bank) item. Returns null when it breaks a rule. */
export function validatePracticeItem(raw: unknown, kind: PracticeKind, category: ScamCategory, id = "gen", origin: PracticeItem["origin"] = "on-device"): PracticeItem | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const text = typeof r.text === "string" ? r.text.trim() : "";
  const sender = typeof r.sender === "string" && r.sender.trim() ? r.sender.trim().slice(0, 40) : "Unknown number";
  const tip = typeof r.tip === "string" ? r.tip.trim() : "";
  if (text.length < 20 || text.length > 320) return null;
  if (!numbersAreInvented(text) || !numbersAreInvented(sender)) return null;
  if (/https?:\/\//i.test(text) || /\S@\S+\.\S/.test(text) || /@/.test(sender)) return null;
  if (!tip || words(tip) > 25) return null;
  const lower = text.toLowerCase();
  const rawFlags = Array.isArray(r.redFlags) ? r.redFlags : [];
  const flags: RedFlag[] = rawFlags
    .filter((f): f is { quote: string; reason: string } => !!f && typeof f === "object" && typeof (f as RedFlag).quote === "string" && typeof (f as RedFlag).reason === "string")
    .map((f) => ({ quote: f.quote.trim(), reason: f.reason.trim() }))
    .filter((f) => f.quote && f.reason && lower.includes(f.quote.toLowerCase()))
    .slice(0, 4);
  const whySafe = (Array.isArray(r.whySafe) ? r.whySafe : []).filter((s): s is string => typeof s === "string" && s.trim() !== "").map((s) => s.trim());
  if (kind === "scam") {
    if (flags.length < 1) return null;
    return { id, kind, category: category === "none" ? "other" : category, sender, text, redFlags: flags, whySafe: [], tip, origin };
  }
  if (rawFlags.length > 0 || whySafe.length < 1) return null;
  return { id, kind, category: "none", sender, text, redFlags: [], whySafe: whySafe.slice(0, 2), tip, origin };
}

type BankSeed = Omit<PracticeItem, "id" | "origin">;
const scam = (category: ScamOnly, sender: string, text: string, redFlags: [string, string][], tip: string): BankSeed =>
  ({ kind: "scam", category, sender, text, redFlags: redFlags.map(([quote, reason]) => ({ quote, reason })), whySafe: [], tip });
const safe = (sender: string, text: string, whySafe: string[], tip: string): BankSeed =>
  ({ kind: "safe", category: "none", sender, text, redFlags: [], whySafe, tip });

const SAFE_TIP = "Normal messages are fine. If one ever asks for money or a code, check with the person first.";

/** Invented practice messages. Every item passes validatePracticeItem. Numbers contain "0000". */
export const PRACTICE_BANK: PracticeItem[] = ([
  scam("fake_prize", "+92 311 0000482", "Mubarak ho! Your number won Rs 25,000 in the lucky draw. Send your CNIC and the 6-digit code to claim it today.",
    [["Your number won Rs 25,000", "You can’t win a draw you never entered."], ["Send your CNIC and the 6-digit code", "Real prizes never need your CNIC or a code."]],
    "Don’t reply. Delete the message and never share a code with anyone."),
  scam("fake_prize", "Support payment cell", "Your family is approved for a Rs 12,000 support payment. Pay a Rs 500 processing fee to 0300 0000318 to receive it.",
    [["approved for a Rs 12,000 support payment", "You didn’t apply, so this approval is a trick."], ["Pay a Rs 500 processing fee", "Real government payments never ask you to pay first."]],
    "Don’t pay anything. Real support payments never ask for a fee."),
  scam("account_blocked", "Wallet support", "Your wallet account will be blocked in 2 hours. Reply with your 4-digit PIN to keep it active.",
    [["will be blocked in 2 hours", "Scammers rush you so you don’t stop to think."], ["Reply with your 4-digit PIN", "No real company ever asks for your PIN."]],
    "Never share your PIN. Open your wallet app yourself if you’re worried."),
  scam("account_blocked", "+92 345 0000219", "Aap ka bank account band ho jayega. Verification ke liye apna ATM PIN aur CNIC is number par bhejein.",
    [["account band ho jayega", "Threats about closing your account are a common trick."], ["apna ATM PIN aur CNIC", "Your bank will never ask for your PIN."]],
    "Call your bank on the number printed on your card."),
  scam("family_emergency", "+92 321 0000917", "Ammi it’s me, my phone fell in water. This is my new number. Please send Rs 30,000 urgently, don’t call, I can’t talk.",
    [["This is my new number", "Scammers pretend to be family on a new number."], ["send Rs 30,000 urgently", "Urgent money requests are the main sign of this scam."], ["don’t call", "They don’t want you to check with your real child."]],
    "Call your child on their old number before sending anything."),
  scam("family_emergency", "+92 300 0000771", "Abbu main hoon, naya number hai. Accident ho gaya, foran Rs 20,000 bhej dein. Call mat karna abhi.",
    [["naya number hai", "A new number asking for money is a warning sign."], ["foran Rs 20,000 bhej dein", "They rush you to send money at once."], ["Call mat karna", "They stop you from checking with your real son."]],
    "Call your son on his old number first."),
  scam("courier_fee", "Courier service", "Your parcel is held at customs. Pay Rs 1,200 within 24 hours at parcel-release-pk.online or it will be returned.",
    [["Pay Rs 1,200 within 24 hours", "A deadline to pay a fee is a common trick."], ["parcel-release-pk.online", "This is not a real courier website."]],
    "Don’t open the link. Ask the courier company yourself, using its own app."),
  scam("courier_fee", "Delivery desk", "Aap ka parcel address ki wajah se ruka hua hai. Rs 350 delivery charges jama karwayein warna parcel wapas chala jayega.",
    [["Rs 350 delivery charges jama karwayein", "Couriers don’t ask for surprise fees by message."], ["warna parcel wapas chala jayega", "A threat to make you pay without thinking."]],
    "If you expect a parcel, call the shop you ordered from."),
  scam("fake_job", "Hiring team", "Work from home and earn Rs 3,000 daily by liking videos! Pay Rs 500 registration fee to start today.",
    [["earn Rs 3,000 daily by liking videos", "Nobody pays this much for liking videos."], ["Pay Rs 500 registration fee", "Real jobs never ask you to pay to join."]],
    "Never pay to get a job. Ignore and delete it."),
  scam("fake_job", "+92 346 0000127", "Online job mil gayi hai! Ghar baith kar Rs 2,000 roz kamayein. Pehle sirf Rs 700 joining fee bhejein.",
    [["Rs 2,000 roz kamayein", "Easy money for nothing is too good to be true."], ["Pehle sirf Rs 700 joining fee bhejein", "Paying a fee first is how this scam works."]],
    "Don’t send the fee. Real employers pay you, not the other way round."),
  scam("fake_payment", "Buyer", "I have sent Rs 45,000 for the phone, check the screenshot. Please give the phone to my driver now, the money will show tomorrow.",
    [["check the screenshot", "A screenshot can be edited and is not proof of payment."], ["the money will show tomorrow", "Real transfers show up in your account straight away."], ["give the phone to my driver now", "They want the phone before you can check."]],
    "Open your own wallet or bank app and check the balance first."),
  scam("fake_payment", "+92 333 0000654", "Bhai maine galti se Rs 5,000 zyada bhej diye, screenshot dekh lo. Please wapis bhej do jaldi.",
    [["galti se Rs 5,000 zyada bhej diye", "The 'extra money by mistake' story is a known trick."], ["screenshot dekh lo", "A screenshot is not proof that money arrived."], ["wapis bhej do jaldi", "They rush you to send real money back."]],
    "Check your own balance. If nothing arrived, send nothing."),
  scam("investment", "Profit club", "Invest Rs 10,000 today and get guaranteed profit of 5% daily. Only 3 slots left, join now!",
    [["guaranteed profit of 5% daily", "No real investment can promise profit like this."], ["Only 3 slots left", "Fake limits push you to decide fast."]],
    "Don’t invest through messages. Ask someone you trust first."),
  scam("investment", "Crypto group", "Sirf Rs 5,000 lagayein aur har hafte 30% profit kamayein. Koi risk nahi, guaranteed return!",
    [["har hafte 30% profit", "Such high weekly profit is not real."], ["Koi risk nahi, guaranteed return", "Every real investment has some risk."]],
    "Leave the group and don’t send money."),
  scam("phishing_link", "Bank alert", "Your debit card is locked due to suspicious activity. Unlock it now at card-secure-login.xyz to avoid a permanent block.",
    [["Unlock it now at card-secure-login.xyz", "This link copies a bank page to steal your details."], ["avoid a permanent block", "A scary threat to make you click."]],
    "Don’t click. Open your bank’s own app or call the number on your card."),
  scam("phishing_link", "+92 312 0000839", "Your WhatsApp will stop working today. Verify your account at chat-verify.site and enter the code you receive.",
    [["Verify your account at chat-verify.site", "This is not the real app’s website."], ["enter the code you receive", "Anyone who gets that code can take over your account."]],
    "Never type a login code into a website from a message."),
  safe("Ammi", "Beta, on your way home please bring milk and bread. And call your khala, she was asking about you.",
    ["It’s a normal family request with no money, codes or links."], SAFE_TIP),
  safe("Class group", "Reminder: the quiz is moved to Thursday. Please bring your calculators and lab manuals.",
    ["It’s a class notice that doesn’t ask for money or personal details."], SAFE_TIP),
  safe("Courier service", "Your parcel is out for delivery today between 2 and 6 PM. No payment is due. The rider will call when he arrives.",
    ["It doesn’t ask for any fee, code or link."], "Real delivery updates don’t ask you to pay through a link."),
  safe("Sana", "Are we still on for dinner at Nani’s on Saturday? Let me know if you need a ride.",
    ["A friend making plans. Nothing is asked of you except a reply."], SAFE_TIP),
  safe("Wallet notice", "Your login code is 000482. Never share this code with anyone, not even our staff.",
    ["It warns you never to share the code, and doesn’t ask you to send it anywhere."], "If you didn’t try to log in, ignore it and never share the code."),
  safe("Abbu", "Main theek hoon, bas thora late ho jaunga. Khana mere liye rakh dena.",
    ["A family member saying they’ll be late. No money or codes."], SAFE_TIP),
  safe("Office group", "Meeting moved to 3 PM in room 204. Please bring the sprint report.",
    ["A normal work update with nothing to pay or share."], SAFE_TIP),
  safe("Bank statement", "Your monthly e-statement for October is ready. You can view it in your banking app.",
    ["There’s no link and nothing to send. It points you to your own app."], "Open statements in your own banking app, not from links."),
  safe("Khala", "Kal shaam ko ghar aa jana, sab log khana saath khayenge. Bachon ko bhi le aana.",
    ["A family dinner invitation. Nothing is asked except to come."], SAFE_TIP),
  safe("Electricity company", "Your bill of Rs 4,350 is due on 15 December. Pay through your banking app or at any bank branch.",
    ["It doesn’t ask you to pay through a link or send money to a person."], "Pay bills only through your own app or a bank branch."),
  safe("Kamran", "Thanks for lending me the book! I’ll return it on Monday after class.",
    ["A friend saying thank you. There’s no request at all."], SAFE_TIP),
  safe("Ayesha", "Eid Mubarak! Kal milte hain, Ammi ne sab ko lunch pe bulaya hai.",
    ["A festival greeting and a lunch invitation. No money, codes or links."], SAFE_TIP),
] as BankSeed[]).map((s, i) => ({ ...s, id: `bank-${String(i + 1).padStart(2, "0")}`, origin: "bank" as const }));

/** Deterministic rng for tests: mulberry32. */
export function seededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(xs: readonly T[], rng: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export const ROUND_SIZE = 10;

/** 10 slots: 5–7 scams, each a different scam category, the rest safe; shuffled. */
export function planRound(rng: () => number = Math.random): PracticeSlot[] {
  const nScam = 5 + Math.floor(rng() * 3);
  const cats = shuffle(PRACTICE_SCAM_CATEGORIES, rng).slice(0, nScam);
  const slots: PracticeSlot[] = [
    ...cats.map((category) => ({ kind: "scam" as const, category })),
    ...Array.from({ length: ROUND_SIZE - nScam }, () => ({ kind: "safe" as const, category: "none" as const })),
  ];
  return shuffle(slots, rng);
}

/** A bank item for the slot: same kind and category if possible, never one already used this round. */
export function pickBankItem(slot: PracticeSlot, usedIds: Set<string>, rng: () => number = Math.random): PracticeItem {
  const unused = PRACTICE_BANK.filter((i) => !usedIds.has(i.id));
  const tiers = [
    unused.filter((i) => i.kind === slot.kind && (slot.kind === "safe" || i.category === slot.category)),
    unused.filter((i) => i.kind === slot.kind),
    unused,
    PRACTICE_BANK.filter((i) => i.kind === slot.kind),
  ];
  const pool = tiers.find((t) => t.length > 0) ?? PRACTICE_BANK;
  const item = pool[Math.floor(rng() * pool.length)];
  usedIds.add(item.id);
  return { ...item, redFlags: item.redFlags.map((f) => ({ ...f })), whySafe: [...item.whySafe] };
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

/**
 * Generate a practice message on this device, or fall back to the bank: when Nano is unavailable, the call
 * throws or times out, or the output is invalid twice in a row. Uses ONLY runOnDevice.
 */
export async function generatePracticeItem(
  slot: PracticeSlot,
  models: Pick<ModelAdapters, "isOnDeviceAvailable" | "runOnDevice">,
  usedIds: Set<string>,
  rng: () => number = Math.random,
  opts: { timeoutMs?: number; now?: () => number } = {},
): Promise<PracticeItem> {
  const timeoutMs = opts.timeoutMs ?? 12_000;
  try {
    if (!(await withTimeout(models.isOnDeviceAvailable(), timeoutMs))) return pickBankItem(slot, usedIds, rng);
    const hints = SCENARIO_HINTS[slot.kind === "safe" ? "none" : (slot.category as ScamOnly)] ?? SCENARIO_HINTS.none;
    for (let attempt = 0; attempt < 2; attempt++) {
      const hint = hints[Math.floor(rng() * hints.length)];
      const res = await withTimeout(models.runOnDevice(practicePrompt(slot.kind, slot.category, hint), practiceSchema), timeoutMs);
      let raw: unknown;
      try { raw = parseJson(res.text); } catch { continue; }
      const id = `gen-${Math.round((opts.now ?? Date.now)())}-${attempt}`;
      const item = validatePracticeItem(raw, slot.kind, slot.category, id, "on-device");
      if (item) return item;
    }
  } catch {
    /* unavailable, threw or timed out: use the bank */
  }
  return pickBankItem(slot, usedIds, rng);
}

// ---------------------------------------------------------------------------------------------
// Scoring

export const isCorrect = (item: Pick<PracticeItem, "kind">, answer: PracticeKind): boolean => item.kind === answer;

export interface RoundAnswer { item: PracticeItem; answer: PracticeKind }

export interface RoundSummary { score: number; total: number; headline: string; sentence: string; encouragement: string; misses: PracticeItem[] }

/** "8 out of 10", "You spotted 8 of 10 messages correctly." and the encouragement line from the spec. */
export function summarizeRound(answers: readonly RoundAnswer[]): RoundSummary {
  const total = answers.length;
  const misses = answers.filter((a) => !isCorrect(a.item, a.answer)).map((a) => a.item);
  const score = total - misses.length;
  const ratio = total ? score / total : 0;
  const encouragement = ratio >= 0.9 ? "Well done. You’re hard to fool." : ratio >= 0.6 ? "Good work. Look again at the ones you missed." : "Scammers are clever. Practising again really helps.";
  return { score, total, headline: `${score} out of ${total}`, sentence: `You spotted ${score} of ${total} messages correctly.`, encouragement, misses };
}

/** Feedback heading for one answer. */
export function feedbackHeading(item: Pick<PracticeItem, "kind">, answer: PracticeKind): string {
  if (isCorrect(item, answer)) return "You got it right.";
  return item.kind === "scam" ? "Not quite. This one was a scam." : "Not quite. This one was normal.";
}

export interface PracticeStats { bestScore: number; roundsPlayed: number; lastPlayedAt: number }

/** New localStorage stats after a round. bestScore only goes up. */
export function updatePracticeStats(prev: Partial<PracticeStats> | null | undefined, score: number, now: number): PracticeStats {
  const best = typeof prev?.bestScore === "number" && Number.isFinite(prev.bestScore) ? prev.bestScore : 0;
  const rounds = typeof prev?.roundsPlayed === "number" && Number.isFinite(prev.roundsPlayed) ? prev.roundsPlayed : 0;
  return { bestScore: Math.max(best, score), roundsPlayed: rounds + 1, lastPlayedAt: now };
}
