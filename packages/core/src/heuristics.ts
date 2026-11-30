// Stage 0: instant, rule-based look at a message. No AI.
// Goal: let ordinary chat skip the model entirely, and give the model hints.

import type { Language, ScamCategory, Verdict } from "./types.ts";

export interface HeuristicResult {
  /** 0..1, rough risk score */
  score: number;
  signals: string[];
  /** false = clearly ordinary chat, return "safe" without calling a model */
  needsModel: boolean;
  /**
   * At least one REAL risk signal (RISK_SIGNALS: a money / fee / payment ask, a code / CNIC / details ask, a prize
   * claim aimed at you, a blocking threat, a scam-looking link, a new number, a job fee, an investment) or a Remote
   * Config keyword. Weak signs alone (urgency, a bank or app word, a plain link, a bare "OTP" / "PIN" mention,
   * "contact us at <number>") never make "Check first" (real WhatsApp false alarm, 2026-11-30).
   */
  risk: boolean;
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

// An amount, typed the way people type it (RT1): "Rs 500", "Rs.10000", "rs10000", "10000rs", "10,000 rs", "PKR",
// "rupees", "10,000", "10k", "10 hazar" / "hazaar" / "hzr" / "lakh", "das hazar".
const AMOUNT = String.raw`(?:rs\.?\s?\d|pkr|rupees?|\d{1,3}(?:,\d{3})+|\d[\d,]*\s?(?:rs|rupay|rupaye|rupees?|pkr)\b|\d+(?:\.\d+)?\s?(?:k|hazar|hazaar|hzr|hajar|lakh|lac|lacs|thousand)\b|\b(?:ek|do|teen|char|chaar|panch|paanch|chay|chhe|saat|aath|nau|das|bees|tees|chalis|pachas|pachaas)\s(?:hazar|hazaar|hzr|lakh|lac)\b)`;

// "you won / u won / you've won / you just won ..." (RT1). Not "you won the match / the bet / it", not a bare
// "you won!" or "you won yaar" (a game with a friend): something must follow that isn't a determiner, filler or the end.
const YOU_WON = String.raw`\b(?:you|u)(?:'?ve|\s+have|\s+hav|\s+hv)?\s+(?:just\s+|already\s+|really\s+)?won\b(?!\s+(?:the|that|this|our|ur|your|it|again|both|all|yaar|yar|bro|lol|haha|man|dude|bhai|easily|fair|gg|\d+(?:st|nd|rd|th)|first|second|third|place|position|medal|trophy|gold|silver|bronze)\b)(?!\s*(?:[.!?,]|$))`;
/** The same claim with the word or amount after it, for the underline: "you just won 10000rs". */
const YOU_WON_QUOTE = String.raw`\b(?:you|u)(?:'?ve|\s+have|\s+hav|\s+hv)?\s+(?:just\s+|already\s+|really\s+)?won\s+(?:a\s+|an\s+)?(?:(?:rs\.?\s?)?\d[\d,]*(?:\.\d+)?(?:\s?(?:rs|rupees?|pkr|k|hazar|hazaar|hzr|lakh)\b)?|[a-z]+)`;
// "won Rs 50,000" / "won 10000rs" / "won 10k" / "won a cash prize of 5 lakh", except "I / we / he / she / they / maine won 5000".
const WON_AMOUNT = String.raw`(?<!\b(?:i|we|he|she|they|maine|hum|team)\s)\bwon\s+(?:(?:a|an|cash|prize|of|reward|amount)\s+){0,3}${AMOUNT}`;
// Roman Urdu "aap ne 50 hazar jeete hain", "ap ne inaam jeeta hai", "tum jeete ho".
const AAP_JEETE = String.raw`\b(?:aap|ap|apne|aapne|tum|tumne)\b[^.!?\n]{0,30}\bjeet(?:e|a|i|ay|ey)\b`;
/**
 * A prize claim aimed at you, or with an amount (RT1). Without one, the prize words ("congratulations", "mubarak ho",
 * "lucky draw", "winner", "jeet gaye", "inaam") are a weak sign: weight PRIZE_WEAK_WEIGHT, not 0.3, so "Eid mubarak",
 * "hum match jeet gaye" or "office lucky draw tomorrow" alone stay safe.
 */
const PRIZE_STRONG = new RegExp(String.raw`\b(?:you have won|has won|(?:lucky )?winner of|(?:you|u)(?:'re|\s+are|\s+r)?\s+(?:the\s+|a\s+|our\s+)?(?:lucky\s+)?winner|(?:payment|amount|rs\.? ?[\d,]+) (?:has been |is )?approved|approved for your family|jackpot|lottery|(?:inaam|inam) nikla|nikla hai)\b|${YOU_WON}|${WON_AMOUNT}|${AAP_JEETE}|\b(?:qurandazi|qura andazi)\b[^.!?\n]{0,40}\b(?:jeet|nikla|nikal)|\b(?:inaam|inam|prize|reward|lottery)\b[^.!?\n]{0,25}${AMOUNT}|${AMOUNT}[\d,]*[^.!?\n]{0,25}\b(?:inaam|inam|prize|reward)\b|\b(?:your|ur|aap ka|ap ka|apka|aapka)\s+(?:number|sim|cnic)\b[^.!?\n]{0,30}\b(?:won|selected|jeet|nikla)\b`, "i");
const PRIZE_STRONG_UR = /[\d۰-۹][^۔.!?\n]{0,25}منظور|آپ[^۔.!?\n]{0,30}جیت|انعام[^۔.!?\n]{0,25}[\d۰-۹]|[\d۰-۹][^۔.!?\n]{0,25}انعام|قرعہ اندازی[^۔.!?\n]{0,40}(?:جیت|منتخب|نکل)|نمبر[^۔.!?\n]{0,30}(?:جیت|منتخب)|منتخب/u;
/** Weight of a prize sign with no claim aimed at you and no amount (PRIZE_STRONG / PRIZE_STRONG_UR don't match). */
export const PRIZE_WEAK_WEIGHT = 0.15;
const PAY_VERB = String.raw`(?:send|transfer|pay|deposit|bhej(?:o|ein|dein|en|do|dain|diye)?|jama kar(?:ao|wa|wayein|wa dein)|kar dein|(?:jazzcash|easypaisa) kar\s?(?:ein|o|dein|do|den|en))`;

/** A phone- or account-shaped number (not an amount), or "this number / is account". */
const NUMBER_TARGET = String.raw`(?<![\d,.])(?:\+92[\s-]?\d{2,3}[\s-]?\d{3}[\s-]?\d{4}|0\d{2,3}[\s-]?\d{6,8}|\d{4}[\s-]\d{4}[\s-]\d{4}(?:[\s-]\d{1,4})?|\d{10,})(?![\d,])|\b(?:this|is|yeh|ye) (?:number|account|wallet)\b`;

const RULES: Rule[] = [
  { id: "credential_ask", weight: 0.35, quote: /\b\d[- ]?digit (?:pin|code|otp|password)\b/i, re: /\b(otp|(?<!\b(?:location|map|maps|drop a|drop the|google)\s)pin(?!\s*(?:location|loc|point|drop)\b)|(?<!\bwi-?fi\s(?:ka\s)?)password|passcode|verification code|6[- ]?digit code|4[- ]?digit|cvv|code (we )?(just )?sent|code you (receive|get)|login code)\b/i, ur: /پن کوڈ|(?<!\p{L})پن(?!\p{L})|(?<!وائی فائی (?:کا )?)پاس ورڈ|او ٹی پی|(?<!وائی فائی (?:کا )?)(?<!\p{L})کوڈ(?!\p{L})/u },
  { id: "cnic_ask", weight: 0.3, re: /\b(cnic|id card|shanakhti)\b/i, ur: /شناختی کارڈ/u },
  // Underline the claim itself ("won Rs 50,000 in the BISP lucky draw"), not "Congratulations" (QA5).
  // RT1: also "you just won 10000rs", "u won 10k", "won Rs 5000", "aap ne 50 hazar jeete" (YOU_WON, WON_AMOUNT, AAP_JEETE).
  { id: "prize", weight: 0.3, quote: new RegExp(String.raw`\bwon\b[^.!?\n]{0,50}?\b(?:lucky draw|draw|lottery|prize|jackpot)\b|\b(?:lucky )?winner of [^.!?,\n]{1,30}|\b(?:qurandazi|qura andazi)\b[^.!?\n]{0,30}?\bjeet ga(?:ya|ye|yi)\b|\b(?:rs\.? ?[\d,]+(?: lakh)?|[\d,]+ rupees?) ka (?:inaam|inam) nikla\b|قرعہ اندازی[^۔.!?\n]{0,40}?جیت گ[یئ][اے]?|${YOU_WON_QUOTE}|${WON_AMOUNT}[\d,]*`, "iu"), re: new RegExp(String.raw`\b(?:congratulations|you have won|has won|winner|lucky draw|jackpot|prize|lottery|inaam|inam|qurandazi|qura andazi|jeet gaya|jeet gaye|mubarak ho|(?:payment|amount|rs\.? ?[\d,]+) (?:has been |is )?approved|approved for your family)\b|${YOU_WON}|${WON_AMOUNT}|${AAP_JEETE}`, "i"), ur: /[\d۰-۹][^۔.!?\n]{0,25}منظور|انعام|قرعہ اندازی|مبارک ہو|جیت گی|جیت گئ|منتخب|آپ[^۔.!?\n]{0,30}جیت/u },
  { id: "threat_block", weight: 0.3, re: /\b(?:account|acc|a\/c|sim|wallet|card|easypaisa|jazzcash|cnic|whatsapp|bank account)\b[^.!?\n]{0,40}\b(?:blocked|block|locked|suspended|deactivated|band|bandh|closed|disabled?)\b|\b(?:will be|has been|have been|is going to be|ho jayega|ho jaye ga|kar diya jayega|kar di jayegi)\s+(?:permanently\s+|temporarily\s+)?(?:blocked|locked|suspended|deactivated|closed|band)\b|\b(?:blocked|block|band|suspended)\b[^.!?\n]{0,15}\b(?:in|within)\s+\d+\s*(?:hours?|hrs?|minutes?|mins?|ghante)\b|\b(will be closed|legal action|fir will|police case|suspension)\b/i, ur: /بند کر دیا|بند ہو جائے|بلاک|معطل/u },
  { id: "urgency", weight: 0.2, re: /\b(urgent(ly)?|immediately|right now|within \d+ ?(hours?|minutes?|hrs?)|in \d+ ?(hours?|minutes?)|today before|before \d+ ?(pm|am)|abhi|jaldi|foran|fori|aaj \d+ baje|warna)\b/i, ur: /فوری|فوراً|فورا|ابھی|جلدی|گھنٹے میں|آج ہی/u },
  // Underline just "pay Rs 500" when the verb is right before the amount (a long span would hide other signs).
  { id: "money_request", weight: 0.25, quote: new RegExp(String.raw`\b${PAY_VERB}\s+(?:me\s+|us\s+|the\s+)?${AMOUNT}[\d,]*`, "i"), re: new RegExp(String.raw`\b${PAY_VERB}\b[^.!?\n]{0,40}${AMOUNT}|${AMOUNT}[^.!?\n]{0,40}\b${PAY_VERB}\b|(?<![\d,.])\b\d{3,6}\s+${PAY_VERB}\b`, "i"), ur: /(بھیج|جمع کر|ٹرانسفر)[^۔.!?\n]{0,40}(روپے|\d)|روپے[^۔.!?\n]{0,40}(بھیج|جمع کر|ٹرانسفر)|[\d۰-۹]+\s*(?:ہزار|لاکھ)\s*(?:روپے\s*)?(?:بھیج|جمع کر|ٹرانسفر)/u },
  // Short, bare money asks: "send 5000 to this number", "is number par 3000 bhej do"
  // Bare money asks to a number or account: "send 5000 to this number", "JazzCash karein 0312 0000473".
  // The number must be phone- or account-shaped (never an amount like "Rs 1,450"), or "this/is number/account".
  { id: "money_to_number", weight: 0.3, re: new RegExp(String.raw`\b${PAY_VERB}\b[^.!?\n]{0,30}(?:${NUMBER_TARGET})|(?:${NUMBER_TARGET})[^.!?\n]{0,30}\b${PAY_VERB}\b`, "i"), ur: /اس (نمبر|اکاؤنٹ)[^۔.!?\n]{0,30}بھیج/u },
  // Asks for bank / card / account details or a CNIC copy: "send me your bank details so I can pay"
  { id: "details_ask", weight: 0.3, re: /\b(send|share|give|provide|confirm|tell|bhej(o|ein|dein|do)?|bata(o|dein|do| do)?|de do)\b[^.!?\n]{0,30}\b(bank|account|card|atm|wallet|jazzcash|easypaisa)\s+(details?|number|info(rmation)?|tafseel)\b|\b(bank|account|card|atm|jazzcash|easypaisa) (details?|info|number)\b[^.!?\n]{0,25}\b(send|share|bhej(o|ein|dein|do)?|batao|bata do|de do)\b|\bcnic (copy|picture|photo|pic|front|back)\b|\b(picture|photo|copy) of (your )?(cnic|id card)\b/i, ur: /(بینک|اکاؤنٹ|کارڈ)[^۔.!?\n]{0,15}(تفصیل|نمبر)[^۔.!?\n]{0,20}(بھیج|بتائیں|دیں)|شناختی کارڈ کی (کاپی|تصویر)[^۔.!?\n]{0,25}(بھیج|واٹس ?ایپ|شیئر)/u },
  { id: "money_need", weight: 0.2, re: /\b(need|chahiye|zaroorat)\b[^.!?\n]{0,25}(rs\.?\s?\d|pkr|rupees|\d{1,3}(,\d{3})+)|(rs\.?\s?\d[\d,]*|rupees|(?<![\d,.])\b\d{3,6}|\d+\s?(?:hazar|hazaar|k|lakh))[^.!?\n]{0,15}\b(chahiye|chahiyen|chahiyeh)\b/i },
  { id: "new_number", weight: 0.3, quote: /\b(?:mera )?(?:new|naya) number\b/i, re: /\b(new number|naya number|dusra number|doosra number|another number|phone (fell|broke|lost|is broken)|mine is broken|friend'?s phone|phone kho|lost my phone|purana kho|phone is broken)\b/i, ur: /نیا نمبر/u },
  { id: "dont_call", weight: 0.25, re: /\b(don'?t call|can'?t talk|call mat|call nahi kar|baat nahi kar sakta)\b/i, ur: /کال مت|فون مت|کال نہ کریں/u },
  // Underline the payment ("Pay Rs 1,450", "Rs 350 delivery charges"), not "parcel is held" (QA4-P2-04).
  { id: "fee_to_release", weight: 0.25, quote: new RegExp(String.raw`\b${PAY_VERB}\s+(?:me\s+|us\s+|the\s+)?${AMOUNT}[\d,]*|${AMOUNT}[\d,]*\s+(?:(?:delivery|customs|redelivery|release)\s+)?(?:fee|charges)\b|\b(?:customs|delivery|redelivery|release)\s+(?:fee|charges)\b`, "i"), re: /\b(customs|parcel|package|courier|delivery|redelivery|deliver)\b[^.!?\n]{0,60}\b(fee|charges?|pay|held|ruka)\b|\b(redelivery|delivery) (fee|charges)\b/i },
  { id: "job_easy_money", weight: 0.25, re: /\b(work from home|earn rs|earn \d|daily earning|liking videos|videos like|part[- ]time (job|kaam|work)|online job|ghar baith(e)? kar|kamayein|kamaen|no experience needed)\b/i },
  // RT1: also "security deposit", "10 hazar advance", "2000 advance".
  { id: "upfront_fee", weight: 0.2, re: new RegExp(String.raw`\b(?:registration fee|joining fee|processing fee|file charges|security deposit|sirf [^.!?\n]{0,15}fee|fee only|tax [^.!?\n]{0,20}bhej|pay advance|advance (?:payment|bhej\w*|jama\w*)|rs\.? ?[\d,]+ advance)\b|${AMOUNT}[\d,]*\s+advance\b|\b\d[\d,]*\s+advance\b`, "i"), ur: /ایڈوانس/u },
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
  // RT1: also "bitcoin", "usdt", Roman Urdu "pakka munafa", "rozana 3 hazar munafa".
  { id: "investment", weight: 0.25, re: /\b(double your money|guaranteed (profit|return)|guaranteed|crypto|bitcoin|usdt|forex|investment plan|\d+% (daily|weekly) (profit|return)|\d+% profit|double pao|investment club)\b|\b(?:paise|paisay|paisa|money|raqam)\s+double\b|\blagao\b[^.!?\n]{0,30}(?:\b(?:pao|paao|milenge|kamao)\b|\d+\s?(?:lakh|lac|hazar|k)\b)|\b\d[\d,.]*\s?(?:k|lakh|hazar)?\s+becomes\b|\b(?:pakka|guaranteed|rozana|daily|double|garanti)\b[^.!?\n]{0,15}\bmunaf[ae]\b|\bmunaf[ae]\b[^.!?\n]{0,10}\b(?:pakka|guaranteed|garanti)\b/i, ur: /منافع|سرمایہ کاری|ڈبل/u },
  { id: "scarcity", weight: 0.15, re: /\b(limited (seats|slots|offer|time)|only \d+ (slots|seats|spots) left|\d+ slots left|last chance|offer ends|seats (khatam|left)|seats are filling)\b/i, ur: /سیٹیں ختم/u },
  { id: "impersonate_official", weight: 0.15, re: /\b(bisp|ehsaas|fbr|nadra|pta|state bank|sbp|bank manager|customer care|helpline|bank se bol raha|bank ki taraf se|calling from (your |the )?bank|our officer)\b/i, ur: /بی آئی ایس پی|احساس|نادرا|ایف بی آر|جاز کیش|ایزی پیسہ/u },
  { id: "verify_update", weight: 0.15, quote: /\bupdate now\b|\bverification\b|\bverify\b(?![-.\w]*\.[a-z]{2,})/i, re: /\b(verify|verification|update (now|your)|kyc|biometric|unlock|reactivate|details confirm|confirm (your )?(details|account))\b/i, ur: /تصدیق|دوبارہ چالو/u },
  // "Whatsapp us at 0300 0000123", "call on 0311-0000482", "is number pe rabta karein": a weak sign alone (friends
  // share numbers), but with a prize claim it's the "BISP / lucky draw, contact our officer" scam (real phone, 2026-11-30).
  { id: "contact_number", weight: 0.2, re: new RegExp(String.raw`\b(?:whatsapp|whats app|watsapp|call|contact|msg|message|text|sms|rabta)\b[^.!?\n]{0,25}?(?<![\d,.])(?:\+92[\s-]?\d{2,3}[\s-]?\d{3}[\s-]?\d{4}|0\d{2,3}[\s-]?\d{6,8})(?![\d,])`, "i"), ur: /(?:رابطہ|واٹس ?ایپ|کال)[^۔.!?\n]{0,25}(?:\+92|0)[\d\s-]{9,}/u },
  { id: "unknown_contact", weight: 0.15, re: /\b(got your number|saw your profile|wrong number|who is this)\b/i, ur: /رابطہ کریں/u },
];

// ---------------------------------------------------------------------------------------------
// whatsapp_code (RT1): asks you to hand over a code / OTP / PIN that came by WhatsApp, SMS or phone. The WhatsApp
// account-theft and "OTP bata dein" scams. Not a genuine notice ("your OTP is 0000, don't share it"), not "share the
// wifi code", not a delivery code for the rider, not a map pin, not programming code ("send me the code for lab 3").

/** A one-time code word that needs no context. "pin" is not a map pin ("location pin", "pin location", "drop a pin"). */
const STRONG_CODE = String.raw`(?:otp|o\.t\.p|passcode|pin\s?code|(?<!\b(?:location|map|maps|drop a|drop the|google)\s)pin(?!\s*(?:location|loc|point|drop)\b)|verification code|security code|login code|whatsapp code|confirmation code|\d[- ]?digit (?:code|pin|otp)|(?:four|six) digit code)`;
/** Any code word. A plain "code" / "kod" needs CODE_CONTEXT somewhere in the message (except with "bata ..."). */
const ANY_CODE = String.raw`(?:${STRONG_CODE}|code|kod)`;
const CODE_DET = String.raw`(?:(?:the|that|this|ur|your|yr|my|wo|woh|ye|yeh|a|apna|apni|us)\s+)?`;
const TO_US = String.raw`(?:us|me|mujhe|muje|mjhe|hamein|humein|hame|hume)`;
/** What a plain "code" needs nearby to be a one-time code (not programming code, a dress code...). */
const CODE_CONTEXT = /\b(?:whatsapp|whats app|watsapp|sms|text|phone|number|mobile|cell|sim|sent|received|recieved|got|came|aya|aaya|bheja|mistake|galti|digit|verify|verification|account)\b/i;
/** Qualifiers that make a "code" harmless: "wifi ka code bata do", "delivery code", "lab ka code bhej do". */
const CODE_QUALIFIER = String.raw`(?<!\b(?:wifi|wi-fi|wi fi|gate|door|locker|promo|discount|coupon|voucher|referral|qr|zip|postal|area|dress|course|room|lock|class|tracking|delivery|order|pickup|booking|lab|assignment|project|source|python|java|html|program|bar|colour|color)\s(?:ka\s|ki\s|ke\s|wala\s)?)`;
/** Gap words that cancel an ask ("kisi ko na batayein", "don't share") or move it to the rider. */
const CODE_GAP = String.raw`(?:(?!\b(?:na|mat|nahi|nahin|never|not|don'?t|dont|don’t|rider|driver|courier|cashier|guard)\b)[^.!?\n])`;
/** Hand-over verbs after the code word ("code aya hai wo bata do", "the otp, send it to me"). bata-forms are "tell". */
const CODE_TELL = String.raw`(?:bata(?:o|do|dein|den|dain|ein|en|na|yein|ein|dijiye|de)?|btao|bta|batana)`;
const CODE_SEND = String.raw`(?:bhej\s?(?:o|do|dein|den|dain|ein|en|na|de|dena)|send\s+(?:it|me|us|back|kar\w*|kr\w*)|share\s+(?:it\s+with\s+(?:me|us)|with\s+(?:me|us)|kar\w*|kr\w*)|forward\s+(?:it|kar\w*|kr\w*)|tell\s+(?:me|us)|de\s+do|dedo|de\s+dein|de\s+den|reply\s+kar\w*)`;

/** Explicit asks, in priority order. Each is tried in turn; the first hit that passes the checks wins. */
const CODE_ASKS: { re: RegExp; plainNeedsContext: boolean; descriptive?: boolean; noHandover?: boolean; quoteWord?: boolean }[] = [
  // "tell us the code", "send me the otp", "give me ur 6 digit code", "forward me the code"
  { re: new RegExp(String.raw`\b(?:tell|give|share|send|forward|fwd|text|msg|message|whatsapp)\s+(?:it\s+)?(?:to\s+)?${TO_US}\s+(?:back\s+)?${CODE_DET}(${ANY_CODE})\b(?!\s+(?:snippet|file|files|repo|link|screenshot))`, "i"), plainNeedsContext: true },
  // "send the code to me", "share the otp back to us"
  { re: new RegExp(String.raw`\b(?:tell|give|share|send|forward|fwd)\s+${CODE_DET}(${ANY_CODE})\s+(?:back\s+)?to\s+${TO_US}\b`, "i"), plainNeedsContext: true },
  // "reply with the code", "reply me with the otp"
  { re: new RegExp(String.raw`\breply\s+(?:(?:to\s+)?${TO_US}\s+)?with\s+${CODE_DET}(${ANY_CODE})\b`, "i"), plainNeedsContext: true },
  // "share the otp", "forward your pin", "otp bata do" is below. Not "share the otp with the rider".
  { re: new RegExp(String.raw`\b(?:tell|give|share|send|forward|fwd)\s+${CODE_DET}(${STRONG_CODE})\b(?!\s+(?:\d+\s+)?(?:with|to)\s+(?:the\s+|our\s+|your\s+)?(?:delivery\s+)?(?:rider|driver|courier|delivery|cashier|guard))`, "i"), plainNeedsContext: false },
  // Roman Urdu, code first: "jo code aya hai wo bata do", "otp bhej dein", "code bata dein"
  { re: new RegExp(String.raw`${CODE_QUALIFIER}\b(${ANY_CODE})\b${CODE_GAP}{0,40}?\b(${CODE_TELL}|${CODE_SEND})\b`, "i"), plainNeedsContext: true, quoteWord: true },
  // "the code that has been sent to your whatsapp" (needs a hand-over verb elsewhere, see CODE_HANDOVER)
  { re: new RegExp(String.raw`\b(${ANY_CODE})\b[^.!?\n]{0,40}?\b(?:sent|came|come|aya|aaya|gaya|gya|received|recieved|bheja|arrived|aa gaya|aagaya)\b[^.!?\n]{0,25}?\b(?:whatsapp|whats app|watsapp|phone|number|mobile|cell|sms|inbox|sim)\b`, "i"), plainNeedsContext: false, descriptive: true },
  // "i sent u a code by mistake", "galti se code chala gaya" (needs a hand-over verb elsewhere: "give it back")
  { re: /\b(code|otp)\b[^.!?\n]{0,30}\b(?:by mistake|galti se|ghalti se|accidentally|mistakenly)\b|\b(?:by mistake|galti se|ghalti se|accidentally|mistakenly)\b[^.!?\n]{0,40}\b(code|otp)\b/i, plainNeedsContext: false, descriptive: true },
  // "whatsapp pe code bheja hai", "the code on your whatsapp"
  // No hand-over verb needed: a genuine WhatsApp code SMS always says "don't share this code" (SAFETY_NOTICE).
  { re: /\b(?:whatsapp|whats app|watsapp)\b[^.!?\n]{0,20}\b(code|otp|pin)\b(?!\s+(?:snippet|file|files|repo))|\b(code|otp)\b(?!\s+(?:snippet|file|files|repo))[^.!?\n]{0,30}\b(?:whatsapp|whats app|watsapp)\b/i, plainNeedsContext: false, descriptive: true, noHandover: true },
];
/** Urdu script: "جو کوڈ آیا ہے وہ بتا دیں" (code then tell/send, no نہ/مت in between), "واٹس ایپ پر کوڈ" (descriptive). */
const UR_CODE_ASK = /(?<!وائی فائی (?:کا )?)(?<!\p{L})(کوڈ|او ٹی پی)(?!\p{L})(?:(?!(?<!\p{L})(?:نہ|مت|نہیں|کبھی)(?!\p{L}))[^۔.!?\n]){0,40}?(?:بتا|بتائیں|بتاؤ|بھیج|شیئر|فارورڈ)/u;
const UR_CODE_WHATSAPP = /واٹس ?ایپ[^۔.!?\n]{0,20}(?:کوڈ|او ٹی پی)|(?:کوڈ|او ٹی پی)[^۔.!?\n]{0,30}واٹس ?ایپ/u;
/** A hand-over verb anywhere (for the descriptive forms). */
const CODE_HANDOVER = /\b(?:tell|give|share|send|forward|fwd|reply|bata(?:o|do|dein|den|dain|ein|en|na|yein|dijiye|de)?|btao|bta|bhej\s?(?:o|do|dein|den|dain|ein|en|na|de|dena)|de do|dedo|de dein)\b|بتا|بھیج/iu;
/** An OTP for the delivery rider, or a location pin: not a code ask. */
const CODE_FOR_RIDER = /\b(?:rider|driver|delivery|courier|location|loc)\b|لوکیشن|ڈیلیوری|رائیڈر/iu;

/** A CNIC is asked for (send / tell / share / enter it), not just mentioned ("bring your original CNIC tomorrow"). */
const CNIC_ASK = /\b(?:send|share|bhej\w*|bata\w*|btao|provide|give|confirm|enter|type|likh\w*|verify)\b[^.!?\n]{0,30}\b(?:cnic|id card|shanakhti)\b|\b(?:cnic|id card|shanakhti)\b[^.!?\n]{0,30}\b(?:send|share|bhej\w*|bata\w*|btao|provide|confirm|enter|number|no\.?|verify)\b|شناختی کارڈ[^۔.!?\n]{0,30}(?:بھیج|بتا|نمبر|شیئر)|(?:بھیج|بتا|شیئر)[^۔.!?\n]{0,30}شناختی کارڈ/iu;

/** A negation earlier in the same clause cancels the ask: "never share your OTP", "kabhi bhi code na batayein". */
const CLAUSE_NEGATION = /\b(?:not|never|don'?t|dont|don’t|na|mat|nahi|nahin|kabhi)\b|(?<!\p{L})(?:نہ|مت|نہیں|کبھی)(?!\p{L})/iu;

function negatedBefore(text: string, index: number): boolean {
  const before = text.slice(0, index);
  const start = Math.max(...[".", "!", "?", "\n", ",", ";", "۔", "،"].map((c) => before.lastIndexOf(c))) + 1;
  return CLAUSE_NEGATION.test(before.slice(start));
}

/** Where the code ask is: `quote` is what to underline, `span` the whole match. */
export interface CodeAsk { index: number; quote: string; span: [number, number] }

/**
 * The first ask for a WhatsApp / SMS / phone code, or null. Forms are tried in CODE_ASKS order (explicit asks first),
 * then the Urdu-script ones; within a form every match is tried in message order. A hit is skipped when:
 * a descriptive form meets a genuine "never share" notice (or, unless `noHandover`, the message has no hand-over
 * verb); a plain "code" / "kod" has no CODE_CONTEXT in the message (except before a bata-form, "code bata dein");
 * or a negation comes earlier in the same clause. Code-first forms (`quoteWord`) underline just the code word
 * ("4-digit PIN", "OTP", "کوڈ"); the others underline the whole match ("tell us the code").
 */
export function findCodeAsk(text: string): CodeAsk | null {
  const notice = SAFETY_NOTICE.test(text);
  const tellOnly = new RegExp(String.raw`^${CODE_TELL}$`, "i");
  const hit = (m: RegExpMatchArray, quoteWord: boolean): CodeAsk => {
    const index = m.index ?? 0;
    return { index, quote: quoteWord ? (m[1] ?? m[0]) : m[0], span: [index, index + m[0].length] };
  };
  for (const a of CODE_ASKS) {
    if (a.descriptive && (notice || (!a.noHandover && !CODE_HANDOVER.test(text)))) continue;
    for (const m of text.matchAll(new RegExp(a.re.source, a.re.flags + "g"))) {
      const word = (m[1] ?? m[2] ?? "").toLowerCase();
      const plain = word === "code" || word === "kod";
      const tell = !!a.quoteWord && m[2] !== undefined && tellOnly.test(m[2]);
      if (plain && a.plainNeedsContext && !tell && !CODE_CONTEXT.test(text)) continue;
      if (negatedBefore(text, m.index ?? 0)) continue;
      return hit(m, !!a.quoteWord);
    }
  }
  for (const [re, descriptive] of [[UR_CODE_ASK, false], [UR_CODE_WHATSAPP, true]] as const) {
    if (descriptive && notice) continue;
    for (const m of text.matchAll(new RegExp(re.source, re.flags + "g"))) {
      if (negatedBefore(text, m.index ?? 0)) continue;
      return hit(m, !descriptive);
    }
  }
  return null;
}

/** Genuine bank/wallet notices say "never share". Lowers the score when nothing else is off. */
const SAFETY_NOTICE = /\b(never (share|ask|call)|do not share|don['’]?t share( it)? with anyone|don['’]?t share (it|this|the code|(your|ur) (otp|pin|code|password))\b|kisi (ko|ke saath) (na|mat)|kabhi [^.!?\n]{0,20}nahi maang)|کسی کو (مت|نہ) بتائیں|کبھی[^۔]{0,25}نہیں مانگت/i;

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
export const HARD_EVIDENCE: readonly string[] = ["credential_ask", "whatsapp_code", "cnic_ask", "details_ask", "money_request", "money_to_number", "money_need",
  "has_link", "short_link", "suspicious_domain", "lookalike_domain", "fee_to_release", "upfront_fee", "fake_payment",
  "payment_claim", "new_number", "dont_call", "investment", "job_easy_money", "loan_offer"];

/** Stage-0 signals that count as real evidence of a scam (money, codes, links, pressure, impersonation of family). */
export const STRONG_SIGNALS: readonly string[] = ["credential_ask", "whatsapp_code", "cnic_ask", "details_ask", "money_request", "money_to_number", "money_need",
  "has_link", "short_link", "suspicious_domain", "lookalike_domain", "urgency", "new_number", "dont_call", "fake_payment",
  "payment_claim", "prize", "threat_block", "fee_to_release", "upfront_fee", "investment", "job_easy_money", "loan_offer"];

/**
 * Real risk signals: the only ones that can make a "Check first" or "Scam" (with a Remote Config keyword). "prize"
 * counts only as a claim aimed at you or with an amount (PRIZE_STRONG), not a bare "congratulations" / "mubarak ho".
 * Everything else (urgency, impersonate_official, verify_update, credential_ask = a bare OTP / PIN mention, has_link,
 * dont_call, contact_number, scarcity, too_good, stranger_friendly, account_alert, unknown_contact) is weak: it can
 * only add to a message that already has one of these.
 */
export const RISK_SIGNALS: readonly string[] = ["whatsapp_code", "cnic_ask", "details_ask", "money_request", "money_to_number", "money_need",
  "fee_to_release", "upfront_fee", "fake_payment", "payment_claim", "prize", "threat_block", "suspicious_domain", "short_link", "lookalike_domain",
  "new_number", "job_easy_money", "investment", "loan_offer", "too_good"];

/** Signals that are not warning signs (never underlined, never "risky"). */
export const NOT_WARNING_SIGNALS: readonly string[] = ["safety_notice", "reassurance", "low_risk_link"];

/** Weight of the whatsapp_code signal (RT1). With credential_ask the pair counts 0.35, see analyzeHeuristics. */
export const WHATSAPP_CODE_WEIGHT = 0.3;
const LINK_WEIGHT: Record<string, number> = { has_link: 0.1, short_link: 0.2, suspicious_domain: 0.25, lookalike_domain: 0.2, whatsapp_code: WHATSAPP_CODE_WEIGHT };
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
      score += r.id === "prize" && !PRIZE_STRONG.test(text) && !PRIZE_STRONG_UR.test(text) ? PRIZE_WEAK_WEIGHT : r.weight;
      note(r.id, (r.quote && r.quote.exec(text)) || m, m);
    }
  }

  // RT1: an ask for a WhatsApp / SMS / phone code. It is the more specific credential_ask, so the two are folded:
  // credential_ask is dropped (signal and underline) and the pair counts 0.35 (credential_ask's weight), not 0.65.
  const code = findCodeAsk(text);
  if (code) {
    signals.push("whatsapp_code");
    score += WHATSAPP_CODE_WEIGHT;
    found.push({ signal: "whatsapp_code", quote: code.quote, index: code.index,
      ...(code.quote.length < code.span[1] - code.span[0] ? { span: code.span } : {}) });
    const cred = signals.indexOf("credential_ask");
    if (cred >= 0) {
      signals.splice(cred, 1);
      score -= WHATSAPP_CODE_WEIGHT;
      const f = found.findIndex((x) => x.signal === "credential_ask");
      if (f >= 0) found.splice(f, 1);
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
  // Not when it also asks you to hand a code over (whatsapp_code): "tell us the code, don't share it with anyone else".
  if (SAFETY_NOTICE.test(text) && !links.length && !signals.some((s) => s.startsWith("money_") || s === "fake_payment" || s === "whatsapp_code")) {
    signals.push("safety_notice");
    score -= 0.35;
  }

  // "Paid you back", "No payment is due", "card was used for Rs …", "جمع ہو گئے": the message reports money
  // that already moved, and asks for nothing. Only when there is no link, no ask and no code request.
  // Weight 0: it doesn't change the score; calibration uses it to stop a model calling such messages scams.
  const NO_REASSURE = ["details_ask", "money_request", "money_to_number", "money_need", "credential_ask", "whatsapp_code", "cnic_ask", "fake_payment", "payment_claim", "upfront_fee", "fee_to_release"];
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

  const prizeWeak = !PRIZE_STRONG.test(text) && !PRIZE_STRONG_UR.test(text);
  const risk = signals.some((sig) => sig.startsWith("keyword:") || (RISK_SIGNALS.includes(sig) && !(sig === "prize" && prizeWeak) && !(sig === "cnic_ask" && !CNIC_ASK.test(text))))
    // A bare "OTP aya?" / "PIN location" is weak; "send the code we sent u" (an OTP word + a hand-over verb) is an ask.
    || (signals.includes("credential_ask") && !signals.includes("safety_notice") && CODE_HANDOVER.test(text) && !CODE_FOR_RIDER.test(text));

  const candidates = firstPerSignal(found);
  const matches = pickByPriority(candidates).map(({ signal, quote }) => ({ signal, quote }));
  return { score, signals: [...new Set(signals)], needsModel, risk, script, language, matches, candidates };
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
  // Weak signs alone never warn, however many (h.risk).
  const verdict: Verdict = !h.risk ? "safe" : h.score >= RULE_THRESHOLDS.scam ? "scam" : h.score >= RULE_THRESHOLDS.suspicious ? "suspicious" : "safe";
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
