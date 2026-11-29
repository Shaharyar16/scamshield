// DEV ONLY (loaded with a dynamic import behind import.meta.env.DEV): sample history for screenshots and QA.
// Every message is invented; numbers use 0000 blocks. Records go through toHistoryRecord, so they are masked
// exactly like real ones.
import type { CheckResult, ScamCategory, Source, Verdict } from "@scamshield/core";
import { saveCheck, toHistoryRecord, type Site } from "../../lib/history";

interface Demo {
  minutesAgo: number;
  site: Site;
  source: Source;
  verdict: Verdict;
  category: ScamCategory;
  confidence: number;
  text: string;
  names: string[];
  reasons: string[];
  advice: string;
  opinion?: string;
  latencyMs: number;
}

const H = 60;
const D = 24 * H;

const DEMOS: Demo[] = [
  {
    minutesAgo: 35,
    site: "whatsapp",
    source: "on-device",
    verdict: "scam",
    category: "fake_prize",
    confidence: 0.94,
    text: "Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai. Inaam lene ke liye apna CNIC number aur 6-digit code reply karein. bisp-inaam.site/claim",
    names: [],
    reasons: ["Says you won money in a draw you never entered", "Asks for your CNIC and a one-time code", "The link is not a government website"],
    advice: "Delete it and don’t reply. BISP never asks for codes on WhatsApp.",
    latencyMs: 11_400,
  },
  {
    minutesAgo: 2 * H + 10,
    site: "web",
    source: "cloud",
    verdict: "scam",
    category: "family_emergency",
    confidence: 0.91,
    text: "Ammi, it's me Bilal. My phone fell in water, this is my new number 0321 0000917. Please send Rs 35,000 to 0110 0000 4455 urgently. Don't call, I can't talk.",
    names: ["Bilal"],
    reasons: ["A new number asking for money", "Tells you not to call", "Uses a family member's name to feel real"],
    advice: "Call Bilal on his old number before you send anything.",
    opinion: "A stranger pretending to be Bilal",
    latencyMs: 14_800,
  },
  {
    minutesAgo: D + 3 * H,
    site: "gmail",
    source: "on-device",
    verdict: "suspicious",
    category: "phishing_link",
    confidence: 0.62,
    text: "Your parcel could not be delivered. Confirm your address within 24 hours: parcel-update-pk.online/track",
    names: [],
    reasons: ["Short deadline", "The link is not the courier’s website"],
    advice: "Don’t open the link. Track the parcel on the courier’s own app.",
    latencyMs: 9_700,
  },
  {
    // Catch-all category: the row is titled by its first warning sign, not "Warning signs found" (QA4-P2-08).
    minutesAgo: D + 5 * H,
    site: "whatsapp",
    source: "rules",
    verdict: "suspicious",
    category: "other",
    confidence: 0.55,
    text: "Salam, I sent a code to your phone by mistake. Please send it back to me quickly.",
    names: [],
    reasons: ["Asks for a code, PIN or password."],
    advice: "Don’t share the code. Nobody needs a code that was sent to your phone.",
    latencyMs: 4,
  },
  {
    minutesAgo: D + 6 * H,
    site: "whatsapp",
    source: "rules",
    verdict: "safe",
    category: "none",
    confidence: 0.9,
    text: "ok see you at 5, bring the cake",
    names: [],
    reasons: [],
    advice: "",
    latencyMs: 4,
  },
  {
    minutesAgo: 3 * D,
    site: "web",
    source: "on-device",
    verdict: "scam",
    category: "account_blocked",
    confidence: 0.88,
    text: "Dear customer, your mobile wallet account will be BLOCKED in 2 hours. Update now: wallet-verify-pk.top/update and enter your 4-digit PIN.",
    names: [],
    reasons: ["Threatens to block your account", "Asks for your PIN", "The link is not your wallet’s website"],
    advice: "Don’t enter your PIN. Call the helpline printed on your card.",
    latencyMs: 12_100,
  },
  {
    minutesAgo: 5 * D,
    site: "web",
    source: "on-device",
    verdict: "safe",
    category: "none",
    confidence: 0.86,
    text: "Salam beta, dinner is at Khala's house tonight at 8. Please pick up the sweets from the bakery on your way.",
    names: [],
    reasons: [],
    advice: "",
    latencyMs: 10_300,
  },
  {
    minutesAgo: 9 * D,
    site: "whatsapp",
    source: "cloud",
    verdict: "suspicious",
    category: "fake_job",
    confidence: 0.58,
    text: "Part time job! Ghar baith kar Rs 2000 daily kamayein. Sirf joining fee Rs 700 jama karwa dein. Contact Sana 0300 0000123.",
    names: ["Sana"],
    reasons: ["Asks for a joining fee", "Easy money for little work"],
    advice: "Real jobs don’t ask you to pay to start.",
    latencyMs: 13_900,
  },
];

export async function seedDemoHistory(now = Date.now()): Promise<number> {
  for (const d of DEMOS) {
    const result: CheckResult = {
      verdict: d.verdict,
      confidence: d.confidence,
      category: d.category,
      redFlags: d.reasons.map((reason) => ({ quote: "", reason })),
      advice: d.advice,
      language: "en",
      source: d.source,
      latencyMs: d.latencyMs,
      signals: [],
      stage: d.source === "rules" ? 0 : 1,
    };
    const rec = toHistoryRecord(result, d.text, d.names, d.site, "text", d.opinion ? { secondOpinion: { title: d.opinion } } : {});
    await saveCheck({ ...rec, createdAt: now - d.minutesAgo * 60_000 });
  }
  return DEMOS.length;
}
