// Stage 0: instant, rule-based look at a message. No AI.
// Goal: let ordinary chat skip the model entirely, and give the model hints.

import type { Language, ScamCategory, Verdict } from "./types.ts";

export interface HeuristicResult {
  /** 0..1, rough risk score */
  score: number;
  signals: string[];
  /** false = clearly ordinary chat, return "safe" without calling a model */
  needsModel: boolean;
  /** Script-based language guess */
  script: "latin" | "arabic" | "mixed";
  /** Cheap language guess: Urdu script, Roman Urdu (common function words) or English. */
  language: Language;
  /**
   * Where each warning sign is: the first match per signal, as an exact substring of the message. Max 4, chosen
   * by priority (hard evidence first, then weight), overlaps dropped, then ordered by position. Lets a rules-only
   * result underline and number its warning signs. A link is quoted once, under its most specific link signal.
   * (safety_notice / reassurance are not warning signs and never appear here.)
   */
  matches: { signal: string; quote: string }[];
  /**
   * Every warning sign that has a quote (first match per signal, `index` = start in the message), before the
   * pick-4. Used to reconcile a model's red flags with the rules. `span` = [start, end) of the rule's whole match
   * when the quote is a narrower phrase (a model quoting "parcel is held" still hits fee_to_release).
   * Optional for backward compatibility.
   */
  candidates?: { signal: string; quote: string; index: number; span?: [number, number] }[];
}

import { SHORTENERS, SUSPICIOUS_TLDS } from "./linkLists.ts";
import { analyzeLink } from "./links.ts";

export { SHORTENERS, SUSPICIOUS_TLDS };

interface Rule {
  id: string;
  weight: number;
  /** English / Roman Urdu pattern */
  re: RegExp;
  /** Urdu-script pattern (no \b: it does not work for Arabic letters) */
  ur?: RegExp;
  /** The most specific phrase to underline when present (e.g. "new number" over "phone fell"). */
  quote?: RegExp;
}

const AMOUNT = String.raw`(?:rs\.?\s?\d|pkr|rupees?|\d{1,3}(?:,\d{3})+|\d+\s?(?:k|hazar|hazaar|lakh)\b)`;
const PAY_VERB = String.raw`(?:send|transfer|pay|deposit|bhej(?:o|ein|dein|en|do|dain|diye)?|jama kar(?:ao|wa|wayein|wa dein)|kar dein|(?:jazzcash|easypaisa) kar(?:ein|o|dein|do|en))`;

/** A phone- or account-shaped number (not an amount), or "this number / is account". */
const NUMBER_TARGET = String.raw`(?<![\d,.])(?:\+92[\s-]?\d{2,3}[\s-]?\d{3}[\s-]?\d{4}|0\d{2,3}[\s-]?\d{6,8}|\d{4}[\s-]\d{4}[\s-]\d{4}(?:[\s-]\d{1,4})?|\d{10,})(?![\d,])|\b(?:this|is|yeh|ye) (?:number|account|wallet)\b`;

const RULES: Rule[] = [
  { id: "credential_ask", weight: 0.35, quote: /\b\d[- ]?digit (?:pin|code|otp|password)\b/i, re: /\b(otp|pin|password|passcode|verification code|6[- ]?digit code|4[- ]?digit|cvv|code (we )?(just )?sent|code you (receive|get)|login code)\b/i, ur: /پن کوڈ|(?<!\p{L})پن(?!\p{L})|پاس ورڈ|او ٹی پی|(?<!\p{L})کوڈ(?!\p{L})/u },
  { id: "cnic_ask", weight: 0.3, re: /\b(cnic|id card|shanakhti)\b/i, ur: /شناختی کارڈ/u },
  // Underline the claim itself ("won Rs 50,000 in the BISP lucky draw"), not "Congratulations" (QA5).
  { id: "prize", weight: 0.3, quote: /\bwon\b[^.!?\n]{0,50}?\b(?:lucky draw|draw|lottery|prize|jackpot)\b|\b(?:lucky )?winner of [^.!?,\n]{1,30}|\b(?:qurandazi|qura andazi)\b[^.!?\n]{0,30}?\bjeet ga(?:ya|ye|yi)\b|\b(?:rs\.? ?[\d,]+(?: lakh)?|[\d,]+ rupees?) ka (?:inaam|inam) nikla\b|قرعہ اندازی[^۔.!?\n]{0,40}?جیت گ[یئ][اے]?/iu, re: /\b(congratulations|you have won|has won|winner|lucky draw|jackpot|prize|lottery|inaam|inam|qurandazi|qura andazi|jeet gaya|jeet gaye|mubarak ho|(payment|amount|rs\.? ?[\d,]+) (has been |is )?approved|approved for your family)\b/i, ur: /انعام|قرعہ اندازی|مبارک ہو|جیت گی|جیت گئ|منتخب/u },
  { id: "threat_block", weight: 0.3, re: /\b(blocked|block|locked|suspended|suspension|deactivated|will be closed|band ho|legal action|fir will|police case)\b/i, ur: /بند کر دیا|بند ہو جائے|بلاک|معطل/u },
  { id: "urgency", weight: 0.2, re: /\b(urgent(ly)?|immediately|right now|within \d+ ?(hours?|minutes?|hrs?)|in \d+ ?(hours?|minutes?)|today before|before \d+ ?(pm|am)|abhi|jaldi|foran|fori|aaj \d+ baje|warna)\b/i, ur: /فوری|فوراً|فورا|ابھی|جلدی|گھنٹے میں|آج ہی/u },
  // Underline just "pay Rs 500" when the verb is right before the amount (a long span would hide other signs).
  { id: "money_request", weight: 0.25, quote: new RegExp(String.raw`\b${PAY_VERB}\s+(?:me\s+|us\s+|the\s+)?${AMOUNT}[\d,]*`, "i"), re: new RegExp(String.raw`\b${PAY_VERB}\b[^.!?\n]{0,40}${AMOUNT}|${AMOUNT}[^.!?\n]{0,40}\b${PAY_VERB}\b`, "i"), ur: /(بھیج|جمع کر|ٹرانسفر)[^۔.!?\n]{0,40}(روپے|\d)|روپے[^۔.!?\n]{0,40}(بھیج|جمع کر|ٹرانسفر)/u },
  // Short, bare money asks: "send 5000 to this number", "is number par 3000 bhej do"
  // Bare money asks to a number or account: "send 5000 to this number", "JazzCash karein 0312 0000473".
  // The number must be phone- or account-shaped (never an amount like "Rs 1,450"), or "this/is number/account".
  { id: "money_to_number", weight: 0.3, re: new RegExp(String.raw`\b${PAY_VERB}\b[^.!?\n]{0,30}(?:${NUMBER_TARGET})|(?:${NUMBER_TARGET})[^.!?\n]{0,30}\b${PAY_VERB}\b`, "i"), ur: /اس (نمبر|اکاؤنٹ)[^۔.!?\n]{0,30}بھیج/u },
  // Asks for bank / card / account details or a CNIC copy: "send me your bank details so I can pay"
  { id: "details_ask", weight: 0.3, re: /\b(send|share|give|provide|confirm|tell|bhej(o|ein|dein|do)?|bata(o|dein|do| do)?|de do)\b[^.!?\n]{0,30}\b(bank|account|card|atm|wallet|jazzcash|easypaisa)\s+(details?|number|info(rmation)?|tafseel)\b|\b(bank|account|card|atm|jazzcash|easypaisa) (details?|info|number)\b[^.!?\n]{0,25}\b(send|share|bhej(o|ein|dein|do)?|batao|bata do|de do)\b|\bcnic (copy|picture|photo|pic|front|back)\b|\b(picture|photo|copy) of (your )?(cnic|id card)\b/i, ur: /(بینک|اکاؤنٹ|کارڈ)[^۔.!?\n]{0,15}(تفصیل|نمبر)[^۔.!?\n]{0,20}(بھیج|بتائیں|دیں)|شناختی کارڈ کی (کاپی|تصویر)/u },
  { id: "money_need", weight: 0.2, re: /\b(need|chahiye|zaroorat)\b[^.!?\n]{0,25}(rs\.?\s?\d|pkr|rupees|\d{1,3}(,\d{3})+)|(rs\.?\s?\d[\d,]*|rupees)[^.!?\n]{0,15}\b(chahiye|chahiyen)\b/i },
  { id: "new_number", weight: 0.3, quote: /\b(?:mera )?(?:new|naya) number\b/i, re: /\b(new number|naya number|mera number|phone (fell|broke|lost|is broken)|mine is broken|friend'?s phone|phone kho|lost my phone|purana kho|phone is broken)\b/i, ur: /نیا نمبر/u },
  { id: "dont_call", weight: 0.25, re: /\b(don'?t call|can'?t talk|call mat|call nahi kar|baat nahi kar sakta)\b/i, ur: /کال مت|فون مت|کال نہ کریں/u },
  // Underline the payment ("Pay Rs 1,450", "Rs 350 delivery charges"), not "parcel is held" (QA4-P2-04).
  { id: "fee_to_release", weight: 0.25, quote: new RegExp(String.raw`\b${PAY_VERB}\s+(?:me\s+|us\s+|the\s+)?${AMOUNT}[\d,]*|${AMOUNT}[\d,]*\s+(?:(?:delivery|customs|redelivery|release)\s+)?(?:fee|charges)\b|\b(?:customs|delivery|redelivery|release)\s+(?:fee|charges)\b`, "i"), re: /\b(customs|parcel|package|courier|delivery|redelivery|deliver)\b[^.!?\n]{0,60}\b(fee|charges?|pay|held|ruka)\b|\b(redelivery|delivery) (fee|charges)\b/i },
  { id: "job_easy_money", weight: 0.25, re: /\b(work from home|earn rs|earn \d|daily earning|liking videos|videos like|part[- ]time job|online job|ghar baith(e)? kar|kamayein|kamaen|no experience needed)\b/i },
  { id: "upfront_fee", weight: 0.2, re: /\b(registration fee|joining fee|processing fee|file charges|sirf [^.!?\n]{0,15}fee|fee only|tax [^.!?\n]{0,20}bhej|pay advance|advance (payment|bhej\w*|jama\w*)|rs\.? ?[\d,]+ advance)\b/i, ur: /ایڈوانس/u },
  { id: "fake_payment", weight: 0.25, re: /\b(check the screenshot|payment screenshot|screenshot dekh|i have sent you rs|sent you rs|i have transferred|hand over|driver|zyada chale gaye|wapis bhej)\b/i, ur: /اسکرین شاٹ|غلطی سے[^۔]{0,30}زیادہ/u },
  // "Your loan is approved, pay a file/processing fee first"
  { id: "loan_offer", weight: 0.3, re: /\b(instant loan|loan (of [^.!?\n]{0,20})?(is |has been )?(approved|manzoor|sanctioned)|loan [^.!?\n]{0,25}manzoor)\b/i, ur: /قرض[^۔.!?\n]{0,30}منظور/u },
  // Strangers being friendly: the opener of romance / "wrong number" scams
  { id: "stranger_friendly", weight: 0.1, re: /\b(hi dear|hello dear|want to be (your )?friends?)\b/i },
  // Account alerts that push you to "contact" someone: suspicious, but common in genuine alerts too
  { id: "account_alert", weight: 0.1, re: /\b(unusual (sign[- ]?in|activity|transaction|login)|suspicious (activity|login))\b/i },
  // "I already paid you": the fake-payment / overpayment opener
  { id: "payment_claim", weight: 0.2, re: /\b(i have (sent|transferred|paid)|maine [^.!?\n]{0,30}bhej diye|payment will (show|reflect)|will (show|reflect) in your account|zyada (chale|bhej) (gaye|diye))\b/i },
  { id: "too_good", weight: 0.2, re: /\b(business opportunity|change your life|easy money|risk[- ]free|koi risk nahi)\b/i },
  { id: "investment", weight: 0.25, re: /\b(double your money|guaranteed (profit|return)|guaranteed|crypto|forex|investment plan|\d+% (daily|weekly) (profit|return)|\d+% profit|double pao|investment club)\b/i, ur: /منافع|سرمایہ کاری|ڈبل/u },
  { id: "scarcity", weight: 0.15, re: /\b(limited (seats|slots|offer|time)|only \d+ (slots|seats|spots) left|\d+ slots left|last chance|offer ends|seats (khatam|left)|seats are filling)\b/i, ur: /سیٹیں ختم/u },
  { id: "impersonate_official", weight: 0.15, re: /\b(bisp|ehsaas|fbr|nadra|pta|state bank|sbp|bank manager|customer care|helpline|bank se bol raha|bank ki taraf se|calling from (your |the )?bank|our officer)\b/i, ur: /بی آئی ایس پی|احساس|نادرا|ایف بی آر|جاز کیش|ایزی پیسہ/u },
  { id: "verify_update", weight: 0.15, quote: /\bupdate now\b|\bverification\b|\bverify\b(?![-.\w]*\.[a-z]{2,})/i, re: /\b(verify|verification|update (now|your)|kyc|biometric|unlock|reactivate|details confirm|confirm (your )?(details|account))\b/i, ur: /تصدیق|دوبارہ چالو/u },
  { id: "unknown_contact", weight: 0.15, re: /\b(got your number|saw your profile|wrong number|who is this)\b/i, ur: /رابطہ کریں/u },
];

/** Genuine bank/wallet notices say "never share". Lowers the score when nothing else is off. */
const SAFETY_NOTICE = /\b(never (share|ask|call)|do not share|don'?t share( it)? with anyone|kisi (ko|ke saath) (na|mat)|kabhi [^.!?\n]{0,20}nahi maang)|کسی کو (مت|نہ) بتائیں|کبھی[^۔]{0,25}نہیں مانگت/i;

/** Money that already moved, or nothing to pay (genuine receipts, delivery updates, card-used alerts, settled debts). */
const REASSURANCE = /\b(no payment (is )?(due|needed|required)|nothing to pay|paid you back|i paid|i'?ve paid|has been paid|(was|is) successful|received (rs|pkr|from|your)|was used for|bill (is |has been )?paid|cash on delivery|as per your order|koi (extra |izafi )?(charges|paise|raqam) nahi|jama karwa di|wapis kar dunga)\b/i;
const REASSURANCE_UR = /جمع ہو گئے|ادا نہیں کرنی|کوئی اضافی رقم|وصول ہو گئے/u;

const ORDINARY_HINTS =/^(ok|okay|k|thanks?|thank you|shukriya|jazakallah|haan|han|nahi|yes|no|sure|done|on my way|coming|see you|good (morning|night)|salam|assalam o alaikum|walaikum assalam|kahan ho|kya haal|khana kha liya)\b/i;

/** Common Roman Urdu function words; two or more -> roman_urdu. */
const ROMAN_URDU_WORDS = /\b(hai|hain|ho|hoon|ka|ke|ki|ko|mein|aap|ap|nahi|kar|karein|karo|dein|bhej|kya|ye|yeh|abhi|aur|liye|wala|gaya|gayi|raha|rahi|beta|bhai|ammi|abbu)\b/gi;

export function findLinks(text: string): string[] {
  const re = /\b((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?)/gi;
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const v = m[1];
    // skip things like "Rs.50" or decimals and plain emails
    // part of an email address ("claims.office0000@example.com")?
    const inEmail = text[m.index - 1] === "@" || /^[\w.%+-]*@/.test(text.slice(m.index + m[0].length));
    if (/^\d/.test(v) || inEmail || /^rs\.?$/i.test(v)) continue;
    out.push(v);
  }
  return out;
}

export function domainOf(link: string): string {
  return link.replace(/^https?:\/\//i, "").split(/[/?#]/)[0].toLowerCase();
}

/**
 * Stage-0 signals that show the message actually ASKS for something risky (money, a code, an ID, a fee, a link,
 * a fake payment, a new number...). A model "scam" without one of these is capped at "suspicious".
 * Every scam fixture has at least one; only suspicious fixtures lack them.
 */
export const HARD_EVIDENCE: readonly string[] = ["credential_ask", "cnic_ask", "details_ask", "money_request", "money_to_number", "money_need",
  "has_link", "short_link", "suspicious_domain", "lookalike_domain", "fee_to_release", "upfront_fee", "fake_payment",
  "payment_claim", "new_number", "dont_call", "investment", "job_easy_money", "loan_offer"];

/** Stage-0 signals that count as real evidence of a scam (money, codes, links, pressure, impersonation of family). */
export const STRONG_SIGNALS: readonly string[] = ["credential_ask", "cnic_ask", "details_ask", "money_request", "money_to_number", "money_need",
  "has_link", "short_link", "suspicious_domain", "lookalike_domain", "urgency", "new_number", "dont_call", "fake_payment",
  "payment_claim", "prize", "threat_block", "fee_to_release", "upfront_fee", "investment", "job_easy_money", "loan_offer"];

/** Signals that are not warning signs (never underlined, never "risky"). */
export const NOT_WARNING_SIGNALS: readonly string[] = ["safety_notice", "reassurance", "low_risk_link"];

const LINK_WEIGHT: Record<string, number> = { has_link: 0.1, short_link: 0.2, suspicious_domain: 0.25, lookalike_domain: 0.2 };
const weightOf = (signal: string): number =>
  signal.startsWith("keyword:") ? 0.15 : LINK_WEIGHT[signal] ?? RULES.find((r) => r.id === signal)?.weight ?? 0;
/** 0 hard evidence, 1 strong signal or Remote Config keyword, 2 a model's own flag (no signal), 3 the rest. */
const tierOf = (signal: string | undefined): number =>
  signal === undefined ? 2 : HARD_EVIDENCE.includes(signal) ? 0 : STRONG_SIGNALS.includes(signal) || signal.startsWith("keyword:") ? 1 : 3;

/**
 * Pick the (at most `max`) warning signs that matter most, not the first ones (QA3-P1-04): by priority (hard
 * evidence, strong signals, a model's own flags, the rest; heavier first, then earlier), skipping any whose
 * quote overlaps one already chosen; then ordered by position for numbering. `index` = start in the message.
 */
export function pickByPriority<T extends { signal?: string; quote: string; index: number }>(items: readonly T[], max = 4): T[] {
  const ranked = [...items].sort((a, b) =>
    tierOf(a.signal) - tierOf(b.signal) || (b.signal ? weightOf(b.signal) : 0) - (a.signal ? weightOf(a.signal) : 0) || a.index - b.index);
  const chosen: T[] = [];
  for (const f of ranked) {
    if (chosen.some((c) => f.index < c.index + c.quote.length && c.index < f.index + f.quote.length)) continue;
    chosen.push(f);
    if (chosen.length === max) break;
  }
  return chosen.sort((a, b) => a.index - b.index);
}

/** First match per signal, in message order. */
function firstPerSignal<T extends { signal: string; index: number }>(found: readonly T[]): T[] {
  const first = new Map<string, T>();
  for (const f of [...found].sort((a, b) => a.index - b.index)) if (!first.has(f.signal)) first.set(f.signal, f);
  return [...first.values()];
}

export function analyzeHeuristics(text: string, extraKeywords: string[] = []): HeuristicResult {
  const signals: string[] = [];
  let score = 0;

  const found: { signal: string; quote: string; index: number; span?: [number, number] }[] = [];
  const note = (signal: string, m: RegExpExecArray | null, whole?: RegExpExecArray) => {
    if (!m) return;
    const raw = m[0];
    const lead = raw.length - raw.trimStart().length;
    const quote = raw.trim();
    const span: [number, number] | undefined = whole && whole !== m ? [whole.index, whole.index + whole[0].length] : undefined;
    if (quote) found.push({ signal, quote, index: m.index + lead, ...(span ? { span } : {}) });
  };

  for (const r of RULES) {
    const m = r.re.exec(text) ?? (r.ur ? r.ur.exec(text) : null);
    if (m) {
      signals.push(r.id);
      score += r.weight;
      note(r.id, (r.quote && r.quote.exec(text)) || m, m);
    }
  }

  const links = findLinks(text);
  if (links.length) {
    score += 0.1;
    // One link is one warning sign (QA3-P2-05): "contains a link" and the other link signs are folded into the
    // first specific one (short link, then scam-site ending, then lookalike name). The score still counts them all.
    let shown: { signal: string; link: string } | undefined;
    for (const l of links) {
      const d = domainOf(l);
      const own: string[] = [];
      if (SHORTENERS.includes(d)) { own.push("short_link"); score += 0.2; }
      if (SUSPICIOUS_TLDS.some((t) => d.endsWith(t))) { own.push("suspicious_domain"); score += 0.25; }
      if (/\d{2,}|-(verify|secure|update|login|claim|pk|redelivery)|(verify|secure|update|login|claim)-/.test(d)) { own.push("lookalike_domain"); score += 0.2; }
      if (own.length) signals.push(own[0]); // one link, one sign: the most specific (the score counts them all)
      if (own.length && !shown) shown = { signal: own[0], link: l };
    }
    // Every link rated "low" by the link check (google.com/maps, a bank's own site): not a warning sign, no
    // underline (QA4-P1-03). Marked low_risk_link so calibration can tell "harmless link" from "no link".
    if (!shown && links.every((l) => analyzeLink(l, undefined, () => 0).risk === "low")) signals.push("low_risk_link");
    else {
      if (!shown) { signals.push("has_link"); shown = { signal: "has_link", link: links.find((l) => analyzeLink(l, undefined, () => 0).risk !== "low") ?? links[0] }; }
      const where = text.indexOf(shown.link);
      if (where >= 0) found.push({ signal: shown.signal, quote: shown.link, index: where });
    }
  }

  const lower = text.toLowerCase();
  for (const k of extraKeywords) {
    const at = k ? lower.indexOf(k.toLowerCase()) : -1;
    if (at >= 0) { signals.push(`keyword:${k}`); score += 0.15; found.push({ signal: `keyword:${k}`, quote: text.slice(at, at + k.length), index: at }); }
  }

  // "Never share this code" with no link and no money ask reads like a genuine notice.
  if (SAFETY_NOTICE.test(text) && !links.length && !signals.some((s) => s.startsWith("money_") || s === "fake_payment")) {
    signals.push("safety_notice");
    score -= 0.35;
  }

  // "Paid you back", "No payment is due", "card was used for Rs …", "جمع ہو گئے": the message reports money
  // that already moved, and asks for nothing. Only when there is no link, no ask and no code request.
  // Weight 0: it doesn't change the score; calibration uses it to stop a model calling such messages scams.
  const NO_REASSURE = ["details_ask", "money_request", "money_to_number", "money_need", "credential_ask", "cnic_ask", "fake_payment", "payment_claim", "upfront_fee", "fee_to_release"];
  if ((REASSURANCE.test(text) || REASSURANCE_UR.test(text)) && !links.length && !signals.some((s) => NO_REASSURE.includes(s))) {
    signals.push("reassurance");
  }

  const hasArabic = /[؀-ۿ]/.test(text);
  const hasLatin = /[a-z]/i.test(text);
  const script: HeuristicResult["script"] = hasArabic && hasLatin ? "mixed" : hasArabic ? "arabic" : "latin";
  const romanHits = (text.match(ROMAN_URDU_WORDS) ?? []).length;
  const language: Language = hasArabic && (!hasLatin || text.replace(/[^؀-ۿ]/g, "").length > text.replace(/[^a-z]/gi, "").length)
    ? "urdu" : romanHits >= 2 ? "roman_urdu" : "en";

  score = Math.max(0, Math.min(1, Number(score.toFixed(2))));
  const risky = signals.filter((s) => !NOT_WARNING_SIGNALS.includes(s));
  const short = text.trim().length < 40;
  const ordinary = risky.length === 0 && (short || ORDINARY_HINTS.test(text.trim()));
  // Longer Urdu-script text is always sent to a model: our Urdu rules are thinner than the English ones.
  const needsModel = script !== "latin" && !short ? true : !ordinary && (risky.length > 0 || text.trim().length >= 40);

  // "Send money" is one sign (QA4-P2-03): the generic money_request is folded into money_to_number, and into a
  // fee_to_release whose underline is the same payment phrase ("Pay Rs 1,450"). The score still counts it.
  const at = (id: string) => found.find((f) => f.signal === id);
  const money = at("money_request");
  const fee = at("fee_to_release");
  if (money && (signals.includes("money_to_number") ||
      (fee && fee.index < money.index + money.quote.length && money.index < fee.index + fee.quote.length))) {
    signals.splice(signals.indexOf("money_request"), 1);
    found.splice(found.indexOf(money), 1);
  }

  const candidates = firstPerSignal(found);
  const matches = pickByPriority(candidates).map(({ signal, quote }) => ({ signal, quote }));
  return { score, signals: [...new Set(signals)], needsModel, script, language, matches, candidates };
}

/** Score thresholds for the rules-only verdict (used when no model may run, and for stage-0 accuracy). */
export const RULE_THRESHOLDS = { scam: 0.6, suspicious: 0.2 } as const;

const CATEGORY_BY_SIGNAL: [string, ScamCategory][] = [
  ["fake_payment", "fake_payment"],
  ["new_number", "family_emergency"],
  ["dont_call", "family_emergency"],
  ["prize", "fake_prize"],
  ["job_easy_money", "fake_job"],
  ["investment", "investment"],
  ["fee_to_release", "courier_fee"],
  ["threat_block", "account_blocked"],
  ["loan_offer", "other"],
  ["suspicious_domain", "phishing_link"],
  ["short_link", "phishing_link"],
  ["lookalike_domain", "phishing_link"],
];

/** Best-guess scam category from stage-0 signals. */
export function guessCategory(signals: readonly string[]): ScamCategory {
  for (const [sig, cat] of CATEGORY_BY_SIGNAL) if (signals.includes(sig)) return cat;
  return "other";
}

/** Verdict from the rules alone. */
export function rulesVerdict(h: HeuristicResult): { verdict: Verdict; confidence: number; category: ScamCategory } {
  const verdict: Verdict = h.score >= RULE_THRESHOLDS.scam ? "scam" : h.score >= RULE_THRESHOLDS.suspicious ? "suspicious" : "safe";
  return {
    verdict,
    confidence: Math.min(0.85, 0.4 + h.score / 2),
    category: verdict === "safe" ? "none" : guessCategory(h.signals),
  };
}

/** What stage 0 alone would say: "safe" when the model is skipped, otherwise the rules verdict. */
export function stage0Verdict(text: string, extraKeywords: string[] = []): Verdict {
  const h = analyzeHeuristics(text, extraKeywords);
  return h.needsModel ? rulesVerdict(h).verdict : "safe";
}
