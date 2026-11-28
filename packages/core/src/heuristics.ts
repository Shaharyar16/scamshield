// Stage 0: instant, rule-based look at a message. No AI.
// Goal: let ordinary chat skip the model entirely, and give the model hints.

export interface HeuristicResult {
  /** 0..1, rough risk score */
  score: number;
  signals: string[];
  /** false = clearly ordinary chat, return "safe" without calling a model */
  needsModel: boolean;
  /** Script-based language guess */
  script: "latin" | "arabic" | "mixed";
}

const SUSPICIOUS_TLDS = [".top", ".xyz", ".site", ".click", ".info", ".live", ".buzz", ".online", ".shop", ".icu", ".cyou", ".rest", ".monster"];
const SHORTENERS = ["bit.ly", "tinyurl.com", "t.ly", "cutt.ly", "is.gd", "rb.gy", "shorturl.at", "tiny.cc", "s.id"];

interface Rule {
  id: string;
  weight: number;
  re: RegExp;
}

const RULES: Rule[] = [
  { id: "credential_ask", weight: 0.35, re: /\b(otp|pin|password|passcode|verification code|6[- ]?digit code|4[- ]?digit|cvv|code (we )?(just )?sent|code you (receive|get)|login code)\b/i },
  { id: "cnic_ask", weight: 0.3, re: /\b(cnic|id card|shanakhti)\b/i },
  { id: "prize", weight: 0.3, re: /\b(congratulations|you have won|has won|winner|lucky draw|jackpot|prize|inaam|inam|qurandazi|qura andazi|jeet gaya|jeet gaye|mubarak ho)\b/i },
  { id: "threat_block", weight: 0.3, re: /\b(blocked|suspended|deactivated|will be closed|band ho|legal action|fir will|police case)\b/i },
  { id: "urgency", weight: 0.2, re: /\b(urgent(ly)?|immediately|right now|within \d+ ?(hours?|minutes?|hrs?)|in \d+ ?(hours?|minutes?)|today before|before \d+ ?(pm|am)|abhi|jaldi|foran|fori|aaj \d+ baje)\b/i },
  { id: "money_request", weight: 0.25, re: /\b(send|transfer|pay|deposit|bhej(o|ein|dein|en)?|jama kar(ao|wa))\b[^.!?\n]{0,40}\b(rs\.?|pkr|rupees?|\d{1,3}(,\d{3})+)/i },
  { id: "money_need", weight: 0.2, re: /\b(need|chahiye|zaroorat)\b[^.!?\n]{0,25}(rs\.?\s?\d|pkr|rupees|\d{1,3}(,\d{3})+)/i },
  { id: "new_number", weight: 0.3, re: /\b(new number|naya number|mera number|phone (fell|broke|lost|is broken)|mine is broken|friend'?s phone|phone kho|lost my phone)\b/i },
  { id: "dont_call", weight: 0.25, re: /\b(don'?t call|can'?t talk|call mat karo|baat nahi kar sakta)\b/i },
  { id: "fee_to_release", weight: 0.25, re: /\b(customs|parcel|courier|delivery)\b[^.!?\n]{0,60}\b(fee|charges?|pay|held)\b/i },
  { id: "job_easy_money", weight: 0.25, re: /\b(work from home|earn rs|earn \d|daily earning|liking videos|part[- ]time job|ghar baith(e)? kar|kamayein|kamaen)\b/i },
  { id: "upfront_fee", weight: 0.2, re: /\b(registration fee|joining fee|processing fee|sirf [^.!?\n]{0,15}fee|fee only)\b/i },
  { id: "fake_payment", weight: 0.25, re: /\b(check the screenshot|payment screenshot|i have sent you rs|sent you rs|hand over|driver)\b/i },
  { id: "too_good", weight: 0.2, re: /\b(business opportunity|change your life|easy money|risk[- ]free)\b/i },
  { id: "investment", weight: 0.25, re: /\b(double your money|guaranteed (profit|return)|crypto|forex|investment plan|\d+% (daily|weekly) (profit|return))\b/i },
  { id: "scarcity", weight: 0.15, re: /\b(limited (seats|slots|offer|time)|only \d+ (slots|seats|spots) left|\d+ slots left|last chance|offer ends)\b/i },
  { id: "impersonate_official", weight: 0.15, re: /\b(bisp|ehsaas|fbr|nadra|pta|state bank|sbp|bank manager|customer care|helpline)\b/i },
  { id: "verify_update", weight: 0.15, re: /\b(verify|verification|update (now|your)|kyc|biometric)\b/i },
];

const ORDINARY_HINTS = /^(ok|okay|k|thanks?|thank you|shukriya|jazakallah|haan|han|nahi|yes|no|sure|done|on my way|coming|see you|good (morning|night)|salam|assalam o alaikum|walaikum assalam|kahan ho|kya haal|khana kha liya)\b/i;

export function findLinks(text: string): string[] {
  const re = /\b((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?)/gi;
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const v = m[1];
    // skip things like "Rs.50" or decimals and plain emails
    if (/^\d/.test(v) || text[m.index - 1] === "@") continue;
    out.push(v);
  }
  return out;
}

export function domainOf(link: string): string {
  return link.replace(/^https?:\/\//i, "").split(/[/?#]/)[0].toLowerCase();
}

export function analyzeHeuristics(text: string, extraKeywords: string[] = []): HeuristicResult {
  const signals: string[] = [];
  let score = 0;

  for (const r of RULES) {
    if (r.re.test(text)) {
      signals.push(r.id);
      score += r.weight;
    }
  }

  const links = findLinks(text);
  if (links.length) {
    signals.push("has_link");
    score += 0.1;
    for (const l of links) {
      const d = domainOf(l);
      if (SHORTENERS.includes(d)) { signals.push("short_link"); score += 0.2; }
      if (SUSPICIOUS_TLDS.some((t) => d.endsWith(t))) { signals.push("suspicious_domain"); score += 0.25; }
      if (/\d{2,}|-(verify|secure|update|login|claim)|(verify|secure|update|login|claim)-/.test(d)) { signals.push("lookalike_domain"); score += 0.2; }
    }
  }

  const lower = text.toLowerCase();
  for (const k of extraKeywords) {
    if (k && lower.includes(k.toLowerCase())) { signals.push(`keyword:${k}`); score += 0.15; }
  }

  const hasArabic = /[؀-ۿ]/.test(text);
  const hasLatin = /[a-z]/i.test(text);
  const script: HeuristicResult["script"] = hasArabic && hasLatin ? "mixed" : hasArabic ? "arabic" : "latin";

  score = Math.min(1, Number(score.toFixed(2)));
  const short = text.trim().length < 40;
  const ordinary = signals.length === 0 && (short || ORDINARY_HINTS.test(text.trim()));
  // Urdu-script text can't be judged by our English rules: always send to a model.
  const needsModel = script !== "latin" ? true : !ordinary && (signals.length > 0 || text.trim().length >= 40);

  return { score, signals: [...new Set(signals)], needsModel, script };
}
