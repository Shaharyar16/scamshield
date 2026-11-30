package com.scamshield.core

// Port of packages/core/src/heuristics.ts. Stage 0: instant, rule-based look at a message. No AI.
// Regex sources are copied verbatim from the TS file and built with jsRegex() (see JsRegex.kt).

data class SignalMatch(val signal: String, val quote: String)

data class Candidate(
    val signal: String,
    val quote: String,
    /** start in the message */
    val index: Int,
    /** [start, end) of the rule's whole match when the quote is a narrower phrase */
    val span: Pair<Int, Int>? = null,
)

data class HeuristicResult(
    /** 0..1, rough risk score */
    val score: Double,
    val signals: List<String>,
    /** false = clearly ordinary chat, return "safe" without calling a model */
    val needsModel: Boolean,
    /**
     * At least one REAL risk signal (RISK_SIGNALS: a money / fee / payment ask, a code / CNIC / details ask, a prize
     * claim aimed at you, a blocking threat, a scam-looking link, a new number, a job fee, an investment) or a Remote
     * Config keyword. Weak signs alone (urgency, a bank or app word, a plain link, a bare "OTP" / "PIN" mention,
     * "contact us at <number>") never make "Check first" (real WhatsApp false alarm, 2026-11-30).
     */
    val risk: Boolean,
    /** "latin" | "arabic" | "mixed" */
    val script: String,
    val language: Language,
    /** Max 4 warning signs, chosen by priority, ordered by position. */
    val matches: List<SignalMatch>,
    /** Every quoted warning sign before the pick-4. */
    val candidates: List<Candidate>,
)

private class Rule(val id: String, val weight: Double, val re: Regex, val ur: Regex? = null, val quote: Regex? = null)

// An amount, typed the way people type it (RT1): "Rs 500", "Rs.10000", "rs10000", "10000rs", "10,000 rs", "PKR",
// "rupees", "10,000", "10k", "10 hazar" / "hazaar" / "hzr" / "lakh", "das hazar".
private const val AMOUNT = """(?:rs\.?\s?\d|pkr|rupees?|\d{1,3}(?:,\d{3})+|\d[\d,]*\s?(?:rs|rupay|rupaye|rupees?|pkr)\b|\d+(?:\.\d+)?\s?(?:k|hazar|hazaar|hzr|hajar|lakh|lac|lacs|thousand)\b|\b(?:ek|do|teen|char|chaar|panch|paanch|chay|chhe|saat|aath|nau|das|bees|tees|chalis|pachas|pachaas)\s(?:hazar|hazaar|hzr|lakh|lac)\b)"""

// "you won / u won / you've won / you just won ..." (RT1). Not "you won the match / the bet / it", not a bare
// "you won!" or "you won yaar" (a game with a friend): something must follow that isn't a determiner, filler or the end.
private const val YOU_WON = """\b(?:you|u)(?:'?ve|\s+have|\s+hav|\s+hv)?\s+(?:just\s+|already\s+|really\s+)?won\b(?!\s+(?:the|that|this|our|ur|your|it|again|both|all|yaar|yar|bro|lol|haha|man|dude|bhai|easily|fair|gg|\d+(?:st|nd|rd|th)|first|second|third|place|position|medal|trophy|gold|silver|bronze)\b)(?!\s*(?:[.!?,]|$))"""
/** The same claim with the word or amount after it, for the underline: "you just won 10000rs". */
private const val YOU_WON_QUOTE = """\b(?:you|u)(?:'?ve|\s+have|\s+hav|\s+hv)?\s+(?:just\s+|already\s+|really\s+)?won\s+(?:a\s+|an\s+)?(?:(?:rs\.?\s?)?\d[\d,]*(?:\.\d+)?(?:\s?(?:rs|rupees?|pkr|k|hazar|hazaar|hzr|lakh)\b)?|[a-z]+)"""
// "won Rs 50,000" / "won 10000rs" / "won 10k" / "won a cash prize of 5 lakh", except "I / we / he / she / they / maine won 5000".
private const val WON_AMOUNT = """(?<!\b(?:i|we|he|she|they|maine|hum|team)\s)\bwon\s+(?:(?:a|an|cash|prize|of|reward|amount)\s+){0,3}$AMOUNT"""
// Roman Urdu "aap ne 50 hazar jeete hain", "ap ne inaam jeeta hai", "tum jeete ho".
private const val AAP_JEETE = """\b(?:aap|ap|apne|aapne|tum|tumne)\b[^.!?\n]{0,30}\bjeet(?:e|a|i|ay|ey)\b"""
/**
 * A prize claim aimed at you, or with an amount (RT1). Without one, the prize words ("congratulations", "mubarak ho",
 * "lucky draw", "winner", "jeet gaye", "inaam") are a weak sign: weight PRIZE_WEAK_WEIGHT, not 0.3, so "Eid mubarak",
 * "hum match jeet gaye" or "office lucky draw tomorrow" alone stay safe.
 */
private val PRIZE_STRONG = jsRegex("""\b(?:you have won|has won|(?:lucky )?winner of|(?:you|u)(?:'re|\s+are|\s+r)?\s+(?:the\s+|a\s+|our\s+)?(?:lucky\s+)?winner|(?:payment|amount|rs\.? ?[\d,]+) (?:has been |is )?approved|approved for your family|jackpot|lottery|(?:inaam|inam) nikla|nikla hai)\b|$YOU_WON|$WON_AMOUNT|$AAP_JEETE|\b(?:qurandazi|qura andazi)\b[^.!?\n]{0,40}\b(?:jeet|nikla|nikal)|\b(?:inaam|inam|prize|reward|lottery)\b[^.!?\n]{0,25}$AMOUNT|$AMOUNT[\d,]*[^.!?\n]{0,25}\b(?:inaam|inam|prize|reward)\b|\b(?:your|ur|aap ka|ap ka|apka|aapka)\s+(?:number|sim|cnic)\b[^.!?\n]{0,30}\b(?:won|selected|jeet|nikla)\b""", "i")
private val PRIZE_STRONG_UR = jsRegex("""[\d۰-۹][^۔.!?\n]{0,25}منظور|آپ[^۔.!?\n]{0,30}جیت|انعام[^۔.!?\n]{0,25}[\d۰-۹]|[\d۰-۹][^۔.!?\n]{0,25}انعام|قرعہ اندازی[^۔.!?\n]{0,40}(?:جیت|منتخب|نکل)|نمبر[^۔.!?\n]{0,30}(?:جیت|منتخب)|منتخب""", "u")
/** Weight of a prize sign with no claim aimed at you and no amount (PRIZE_STRONG / PRIZE_STRONG_UR don't match). */
const val PRIZE_WEAK_WEIGHT = 0.15
private const val PAY_VERB = """(?:send|transfer|pay|deposit|bhej(?:o|ein|dein|en|do|dain|diye)?|jama kar(?:ao|wa|wayein|wa dein)|kar dein|(?:jazzcash|easypaisa) kar\s?(?:ein|o|dein|do|den|en))"""

/** A phone- or account-shaped number (not an amount), or "this number / is account". */
private const val NUMBER_TARGET = """(?<![\d,.])(?:\+92[\s-]?\d{2,3}[\s-]?\d{3}[\s-]?\d{4}|0\d{2,3}[\s-]?\d{6,8}|\d{4}[\s-]\d{4}[\s-]\d{4}(?:[\s-]\d{1,4})?|\d{10,})(?![\d,])|\b(?:this|is|yeh|ye) (?:number|account|wallet)\b"""

private val RULES: List<Rule> = listOf(
    Rule("credential_ask", 0.35,
        quote = jsRegex("""\b\d[- ]?digit (?:pin|code|otp|password)\b""", "i"),
        re = jsRegex("""\b(otp|(?<!\b(?:location|map|maps|drop a|drop the|google)\s)pin(?!\s*(?:location|loc|point|drop)\b)|(?<!\bwi-?fi\s(?:ka\s)?)password|passcode|verification code|6[- ]?digit code|4[- ]?digit|cvv|code (we )?(just )?sent|code you (receive|get)|login code)\b""", "i"),
        ur = jsRegex("""پن کوڈ|(?<!\p{L})پن(?!\p{L})|(?<!وائی فائی (?:کا )?)پاس ورڈ|او ٹی پی|(?<!وائی فائی (?:کا )?)(?<!\p{L})کوڈ(?!\p{L})""", "u")),
    Rule("cnic_ask", 0.3, re = jsRegex("""\b(cnic|id card|shanakhti)\b""", "i"), ur = jsRegex("""شناختی کارڈ""", "u")),
    // Underline the claim itself ("won Rs 50,000 in the BISP lucky draw"), not "Congratulations" (QA5).
    // RT1: also "you just won 10000rs", "u won 10k", "won Rs 5000", "aap ne 50 hazar jeete" (YOU_WON, WON_AMOUNT, AAP_JEETE).
    Rule("prize", 0.3,
        quote = jsRegex("""\bwon\b[^.!?\n]{0,50}?\b(?:lucky draw|draw|lottery|prize|jackpot)\b|\b(?:lucky )?winner of [^.!?,\n]{1,30}|\b(?:qurandazi|qura andazi)\b[^.!?\n]{0,30}?\bjeet ga(?:ya|ye|yi)\b|\b(?:rs\.? ?[\d,]+(?: lakh)?|[\d,]+ rupees?) ka (?:inaam|inam) nikla\b|قرعہ اندازی[^۔.!?\n]{0,40}?جیت گ[یئ][اے]?|$YOU_WON_QUOTE|$WON_AMOUNT[\d,]*""", "iu"),
        re = jsRegex("""\b(?:congratulations|you have won|has won|winner|lucky draw|jackpot|prize|lottery|inaam|inam|qurandazi|qura andazi|jeet gaya|jeet gaye|mubarak ho|(?:payment|amount|rs\.? ?[\d,]+) (?:has been |is )?approved|approved for your family)\b|$YOU_WON|$WON_AMOUNT|$AAP_JEETE""", "i"),
        ur = jsRegex("""[\d۰-۹][^۔.!?\n]{0,25}منظور|انعام|قرعہ اندازی|مبارک ہو|جیت گی|جیت گئ|منتخب|آپ[^۔.!?\n]{0,30}جیت""", "u")),
    Rule("threat_block", 0.3,
        re = jsRegex("""\b(?:account|acc|a\/c|sim|wallet|card|easypaisa|jazzcash|cnic|whatsapp|bank account)\b[^.!?\n]{0,40}\b(?:blocked|block|locked|suspended|deactivated|band|bandh|closed|disabled?)\b|\b(?:will be|has been|have been|is going to be|ho jayega|ho jaye ga|kar diya jayega|kar di jayegi)\s+(?:permanently\s+|temporarily\s+)?(?:blocked|locked|suspended|deactivated|closed|band)\b|\b(?:blocked|block|band|suspended)\b[^.!?\n]{0,15}\b(?:in|within)\s+\d+\s*(?:hours?|hrs?|minutes?|mins?|ghante)\b|\b(will be closed|legal action|fir will|police case|suspension)\b""", "i"),
        ur = jsRegex("""بند کر دیا|بند ہو جائے|بلاک|معطل""", "u")),
    Rule("urgency", 0.2,
        re = jsRegex("""\b(urgent(ly)?|immediately|right now|within \d+ ?(hours?|minutes?|hrs?)|in \d+ ?(hours?|minutes?)|today before|before \d+ ?(pm|am)|abhi|jaldi|foran|fori|aaj \d+ baje|warna)\b""", "i"),
        ur = jsRegex("""فوری|فوراً|فورا|ابھی|جلدی|گھنٹے میں|آج ہی""", "u")),
    // Underline just "pay Rs 500" when the verb is right before the amount (a long span would hide other signs).
    Rule("money_request", 0.25,
        quote = jsRegex("""\b$PAY_VERB\s+(?:me\s+|us\s+|the\s+)?$AMOUNT[\d,]*""", "i"),
        re = jsRegex("""\b$PAY_VERB\b[^.!?\n]{0,40}$AMOUNT|$AMOUNT[^.!?\n]{0,40}\b$PAY_VERB\b|(?<![\d,.])\b\d{3,6}\s+$PAY_VERB\b""", "i"),
        ur = jsRegex("""(بھیج|جمع کر|ٹرانسفر)[^۔.!?\n]{0,40}(روپے|\d)|روپے[^۔.!?\n]{0,40}(بھیج|جمع کر|ٹرانسفر)|[\d۰-۹]+\s*(?:ہزار|لاکھ)\s*(?:روپے\s*)?(?:بھیج|جمع کر|ٹرانسفر)""", "u")),
    // Bare money asks to a number or account: "send 5000 to this number", "JazzCash karein 0312 0000473".
    Rule("money_to_number", 0.3,
        re = jsRegex("""\b$PAY_VERB\b[^.!?\n]{0,30}(?:$NUMBER_TARGET)|(?:$NUMBER_TARGET)[^.!?\n]{0,30}\b$PAY_VERB\b""", "i"),
        ur = jsRegex("""اس (نمبر|اکاؤنٹ)[^۔.!?\n]{0,30}بھیج""", "u")),
    // Asks for bank / card / account details or a CNIC copy.
    Rule("details_ask", 0.3,
        re = jsRegex("""\b(send|share|give|provide|confirm|tell|bhej(o|ein|dein|do)?|bata(o|dein|do| do)?|de do)\b[^.!?\n]{0,30}\b(bank|account|card|atm|wallet|jazzcash|easypaisa)\s+(details?|number|info(rmation)?|tafseel)\b|\b(bank|account|card|atm|jazzcash|easypaisa) (details?|info|number)\b[^.!?\n]{0,25}\b(send|share|bhej(o|ein|dein|do)?|batao|bata do|de do)\b|\bcnic (copy|picture|photo|pic|front|back)\b|\b(picture|photo|copy) of (your )?(cnic|id card)\b""", "i"),
        ur = jsRegex("""(بینک|اکاؤنٹ|کارڈ)[^۔.!?\n]{0,15}(تفصیل|نمبر)[^۔.!?\n]{0,20}(بھیج|بتائیں|دیں)|شناختی کارڈ کی (کاپی|تصویر)[^۔.!?\n]{0,25}(بھیج|واٹس ?ایپ|شیئر)""", "u")),
    Rule("money_need", 0.2, re = jsRegex("""\b(need|chahiye|zaroorat)\b[^.!?\n]{0,25}(rs\.?\s?\d|pkr|rupees|\d{1,3}(,\d{3})+)|(rs\.?\s?\d[\d,]*|rupees|(?<![\d,.])\b\d{3,6}|\d+\s?(?:hazar|hazaar|k|lakh))[^.!?\n]{0,15}\b(chahiye|chahiyen|chahiyeh)\b""", "i")),
    Rule("new_number", 0.3,
        quote = jsRegex("""\b(?:mera )?(?:new|naya) number\b""", "i"),
        re = jsRegex("""\b(new number|naya number|dusra number|doosra number|another number|phone (fell|broke|lost|is broken)|mine is broken|friend'?s phone|phone kho|lost my phone|purana kho|phone is broken)\b""", "i"),
        ur = jsRegex("""نیا نمبر""", "u")),
    Rule("dont_call", 0.25,
        re = jsRegex("""\b(don'?t call|can'?t talk|call mat|call nahi kar|baat nahi kar sakta)\b""", "i"),
        ur = jsRegex("""کال مت|فون مت|کال نہ کریں""", "u")),
    // Underline the payment ("Pay Rs 1,450", "Rs 350 delivery charges"), not "parcel is held" (QA4-P2-04).
    Rule("fee_to_release", 0.25,
        quote = jsRegex("""\b$PAY_VERB\s+(?:me\s+|us\s+|the\s+)?$AMOUNT[\d,]*|$AMOUNT[\d,]*\s+(?:(?:delivery|customs|redelivery|release)\s+)?(?:fee|charges)\b|\b(?:customs|delivery|redelivery|release)\s+(?:fee|charges)\b""", "i"),
        re = jsRegex("""\b(customs|parcel|package|courier|delivery|redelivery|deliver)\b[^.!?\n]{0,60}\b(fee|charges?|pay|held|ruka)\b|\b(redelivery|delivery) (fee|charges)\b""", "i")),
    Rule("job_easy_money", 0.25, re = jsRegex("""\b(work from home|earn rs|earn \d|daily earning|liking videos|videos like|part[- ]time (job|kaam|work)|online job|ghar baith(e)? kar|kamayein|kamaen|no experience needed)\b""", "i")),
    // RT1: also "security deposit", "10 hazar advance", "2000 advance".
    Rule("upfront_fee", 0.2,
        re = jsRegex("""\b(?:registration fee|joining fee|processing fee|file charges|security deposit|sirf [^.!?\n]{0,15}fee|fee only|tax [^.!?\n]{0,20}bhej|pay advance|advance (?:payment|bhej\w*|jama\w*)|rs\.? ?[\d,]+ advance)\b|$AMOUNT[\d,]*\s+advance\b|\b\d[\d,]*\s+advance\b""", "i"),
        ur = jsRegex("""ایڈوانس""", "u")),
    Rule("fake_payment", 0.25,
        re = jsRegex("""\b(check the screenshot|payment screenshot|screenshot dekh|i have sent you rs|sent you rs|i have transferred|hand over|driver|zyada chale gaye|wapis bhej)\b""", "i"),
        ur = jsRegex("""اسکرین شاٹ|غلطی سے[^۔]{0,30}زیادہ""", "u")),
    // "Your loan is approved, pay a file/processing fee first"
    Rule("loan_offer", 0.3,
        re = jsRegex("""\b(instant loan|loan (of [^.!?\n]{0,20})?(is |has been )?(approved|manzoor|sanctioned)|loan [^.!?\n]{0,25}manzoor)\b""", "i"),
        ur = jsRegex("""قرض[^۔.!?\n]{0,30}منظور""", "u")),
    // Strangers being friendly: the opener of romance / "wrong number" scams
    Rule("stranger_friendly", 0.1, re = jsRegex("""\b(hi dear|hello dear|want to be (your )?friends?)\b""", "i")),
    // Account alerts that push you to "contact" someone
    Rule("account_alert", 0.1, re = jsRegex("""\b(unusual (sign[- ]?in|activity|transaction|login)|suspicious (activity|login))\b""", "i")),
    // "I already paid you": the fake-payment / overpayment opener
    Rule("payment_claim", 0.2, re = jsRegex("""\b(i have (sent|transferred|paid)|maine [^.!?\n]{0,30}bhej diye|payment will (show|reflect)|will (show|reflect) in your account|zyada (chale|bhej) (gaye|diye))\b""", "i")),
    Rule("too_good", 0.2, re = jsRegex("""\b(business opportunity|change your life|easy money|risk[- ]free|koi risk nahi)\b""", "i")),
    // RT1: also "bitcoin", "usdt", Roman Urdu "pakka munafa", "rozana 3 hazar munafa".
    Rule("investment", 0.25,
        re = jsRegex("""\b(double your money|guaranteed (profit|return)|guaranteed|crypto|bitcoin|usdt|forex|investment plan|\d+% (daily|weekly) (profit|return)|\d+% profit|double pao|investment club)\b|\b(?:paise|paisay|paisa|money|raqam)\s+double\b|\blagao\b[^.!?\n]{0,30}(?:\b(?:pao|paao|milenge|kamao)\b|\d+\s?(?:lakh|lac|hazar|k)\b)|\b\d[\d,.]*\s?(?:k|lakh|hazar)?\s+becomes\b|\b(?:pakka|guaranteed|rozana|daily|double|garanti)\b[^.!?\n]{0,15}\bmunaf[ae]\b|\bmunaf[ae]\b[^.!?\n]{0,10}\b(?:pakka|guaranteed|garanti)\b""", "i"),
        ur = jsRegex("""منافع|سرمایہ کاری|ڈبل""", "u")),
    Rule("scarcity", 0.15,
        re = jsRegex("""\b(limited (seats|slots|offer|time)|only \d+ (slots|seats|spots) left|\d+ slots left|last chance|offer ends|seats (khatam|left)|seats are filling)\b""", "i"),
        ur = jsRegex("""سیٹیں ختم""", "u")),
    Rule("impersonate_official", 0.15,
        re = jsRegex("""\b(bisp|ehsaas|fbr|nadra|pta|state bank|sbp|bank manager|customer care|helpline|bank se bol raha|bank ki taraf se|calling from (your |the )?bank|our officer)\b""", "i"),
        ur = jsRegex("""بی آئی ایس پی|احساس|نادرا|ایف بی آر|جاز کیش|ایزی پیسہ""", "u")),
    Rule("verify_update", 0.15,
        quote = jsRegex("""\bupdate now\b|\bverification\b|\bverify\b(?![-.\w]*\.[a-z]{2,})""", "i"),
        re = jsRegex("""\b(verify|verification|update (now|your)|kyc|biometric|unlock|reactivate|details confirm|confirm (your )?(details|account))\b""", "i"),
        ur = jsRegex("""تصدیق|دوبارہ چالو""", "u")),
    // "Whatsapp us at 0300 0000123", "call on 0311-0000482", "is number pe rabta karein": a weak sign alone (friends
    // share numbers), but with a prize claim it's the "BISP / lucky draw, contact our officer" scam (real phone, 2026-11-30).
    Rule("contact_number", 0.2,
        re = jsRegex("""\b(?:whatsapp|whats app|watsapp|call|contact|msg|message|text|sms|rabta)\b[^.!?\n]{0,25}?(?<![\d,.])(?:\+92[\s-]?\d{2,3}[\s-]?\d{3}[\s-]?\d{4}|0\d{2,3}[\s-]?\d{6,8})(?![\d,])""", "i"),
        ur = jsRegex("""(?:رابطہ|واٹس ?ایپ|کال)[^۔.!?\n]{0,25}(?:\+92|0)[\d\s-]{9,}""", "u")),
    Rule("unknown_contact", 0.15,
        re = jsRegex("""\b(got your number|saw your profile|wrong number|who is this)\b""", "i"),
        ur = jsRegex("""رابطہ کریں""", "u")),
)

// ---------------------------------------------------------------------------------------------
// whatsapp_code (RT1): asks you to hand over a code / OTP / PIN that came by WhatsApp, SMS or phone. The WhatsApp
// account-theft and "OTP bata dein" scams. Not a genuine notice ("your OTP is 0000, don't share it"), not "share the
// wifi code", not a delivery code for the rider, not a map pin, not programming code ("send me the code for lab 3").

/** A one-time code word that needs no context. "pin" is not a map pin ("location pin", "pin location", "drop a pin"). */
private const val STRONG_CODE = """(?:otp|o\.t\.p|passcode|pin\s?code|(?<!\b(?:location|map|maps|drop a|drop the|google)\s)pin(?!\s*(?:location|loc|point|drop)\b)|verification code|security code|login code|whatsapp code|confirmation code|\d[- ]?digit (?:code|pin|otp)|(?:four|six) digit code)"""
/** Any code word. A plain "code" / "kod" needs CODE_CONTEXT somewhere in the message (except with "bata ..."). */
private const val ANY_CODE = """(?:$STRONG_CODE|code|kod)"""
private const val CODE_DET = """(?:(?:the|that|this|ur|your|yr|my|wo|woh|ye|yeh|a|apna|apni|us)\s+)?"""
private const val TO_US = """(?:us|me|mujhe|muje|mjhe|hamein|humein|hame|hume)"""
/** What a plain "code" needs nearby to be a one-time code (not programming code, a dress code...). */
private val CODE_CONTEXT = jsRegex("""\b(?:whatsapp|whats app|watsapp|sms|text|phone|number|mobile|cell|sim|sent|received|recieved|got|came|aya|aaya|bheja|mistake|galti|digit|verify|verification|account)\b""", "i")
/** Qualifiers that make a "code" harmless: "wifi ka code bata do", "delivery code", "lab ka code bhej do". */
private const val CODE_QUALIFIER = """(?<!\b(?:wifi|wi-fi|wi fi|gate|door|locker|promo|discount|coupon|voucher|referral|qr|zip|postal|area|dress|course|room|lock|class|tracking|delivery|order|pickup|booking|lab|assignment|project|source|python|java|html|program|bar|colour|color)\s(?:ka\s|ki\s|ke\s|wala\s)?)"""
/** Gap words that cancel an ask ("kisi ko na batayein", "don't share") or move it to the rider. */
private const val CODE_GAP = """(?:(?!\b(?:na|mat|nahi|nahin|never|not|don'?t|dont|don’t|rider|driver|courier|cashier|guard)\b)[^.!?\n])"""
/** Hand-over verbs after the code word ("code aya hai wo bata do", "the otp, send it to me"). bata-forms are "tell". */
private const val CODE_TELL = """(?:bata(?:o|do|dein|den|dain|ein|en|na|yein|ein|dijiye|de)?|btao|bta|batana)"""
private const val CODE_SEND = """(?:bhej\s?(?:o|do|dein|den|dain|ein|en|na|de|dena)|send\s+(?:it|me|us|back|kar\w*|kr\w*)|share\s+(?:it\s+with\s+(?:me|us)|with\s+(?:me|us)|kar\w*|kr\w*)|forward\s+(?:it|kar\w*|kr\w*)|tell\s+(?:me|us)|de\s+do|dedo|de\s+dein|de\s+den|reply\s+kar\w*)"""

private class CodeAskForm(val re: Regex, val plainNeedsContext: Boolean, val descriptive: Boolean = false, val noHandover: Boolean = false, val quoteWord: Boolean = false)

/** Explicit asks, in priority order. Each is tried in turn; the first hit that passes the checks wins. */
private val CODE_ASKS: List<CodeAskForm> = listOf(
    // "tell us the code", "send me the otp", "give me ur 6 digit code", "forward me the code"
    CodeAskForm(jsRegex("""\b(?:tell|give|share|send|forward|fwd|text|msg|message|whatsapp)\s+(?:it\s+)?(?:to\s+)?$TO_US\s+(?:back\s+)?$CODE_DET($ANY_CODE)\b(?!\s+(?:snippet|file|files|repo|link|screenshot))""", "i"), plainNeedsContext = true),
    // "send the code to me", "share the otp back to us"
    CodeAskForm(jsRegex("""\b(?:tell|give|share|send|forward|fwd)\s+$CODE_DET($ANY_CODE)\s+(?:back\s+)?to\s+$TO_US\b""", "i"), plainNeedsContext = true),
    // "reply with the code", "reply me with the otp"
    CodeAskForm(jsRegex("""\breply\s+(?:(?:to\s+)?$TO_US\s+)?with\s+$CODE_DET($ANY_CODE)\b""", "i"), plainNeedsContext = true),
    // "share the otp", "forward your pin". Not "share the otp with the rider".
    CodeAskForm(jsRegex("""\b(?:tell|give|share|send|forward|fwd)\s+$CODE_DET($STRONG_CODE)\b(?!\s+(?:\d+\s+)?(?:with|to)\s+(?:the\s+|our\s+|your\s+)?(?:delivery\s+)?(?:rider|driver|courier|delivery|cashier|guard))""", "i"), plainNeedsContext = false),
    // Roman Urdu, code first: "jo code aya hai wo bata do", "otp bhej dein", "code bata dein"
    CodeAskForm(jsRegex("""$CODE_QUALIFIER\b($ANY_CODE)\b$CODE_GAP{0,40}?\b($CODE_TELL|$CODE_SEND)\b""", "i"), plainNeedsContext = true, quoteWord = true),
    // "the code that has been sent to your whatsapp" (needs a hand-over verb elsewhere, see CODE_HANDOVER)
    CodeAskForm(jsRegex("""\b($ANY_CODE)\b[^.!?\n]{0,40}?\b(?:sent|came|come|aya|aaya|gaya|gya|received|recieved|bheja|arrived|aa gaya|aagaya)\b[^.!?\n]{0,25}?\b(?:whatsapp|whats app|watsapp|phone|number|mobile|cell|sms|inbox|sim)\b""", "i"), plainNeedsContext = false, descriptive = true),
    // "i sent u a code by mistake", "galti se code chala gaya" (needs a hand-over verb elsewhere: "give it back")
    CodeAskForm(jsRegex("""\b(code|otp)\b[^.!?\n]{0,30}\b(?:by mistake|galti se|ghalti se|accidentally|mistakenly)\b|\b(?:by mistake|galti se|ghalti se|accidentally|mistakenly)\b[^.!?\n]{0,40}\b(code|otp)\b""", "i"), plainNeedsContext = false, descriptive = true),
    // "whatsapp pe code bheja hai", "the code on your whatsapp"
    // No hand-over verb needed: a genuine WhatsApp code SMS always says "don't share this code" (SAFETY_NOTICE).
    CodeAskForm(jsRegex("""\b(?:whatsapp|whats app|watsapp)\b[^.!?\n]{0,20}\b(code|otp|pin)\b(?!\s+(?:snippet|file|files|repo))|\b(code|otp)\b(?!\s+(?:snippet|file|files|repo))[^.!?\n]{0,30}\b(?:whatsapp|whats app|watsapp)\b""", "i"), plainNeedsContext = false, descriptive = true, noHandover = true),
)
/** Urdu script: "جو کوڈ آیا ہے وہ بتا دیں" (code then tell/send, no نہ/مت in between), "واٹس ایپ پر کوڈ" (descriptive). */
private val UR_CODE_ASK = jsRegex("""(?<!وائی فائی (?:کا )?)(?<!\p{L})(کوڈ|او ٹی پی)(?!\p{L})(?:(?!(?<!\p{L})(?:نہ|مت|نہیں|کبھی)(?!\p{L}))[^۔.!?\n]){0,40}?(?:بتا|بتائیں|بتاؤ|بھیج|شیئر|فارورڈ)""", "u")
private val UR_CODE_WHATSAPP = jsRegex("""واٹس ?ایپ[^۔.!?\n]{0,20}(?:کوڈ|او ٹی پی)|(?:کوڈ|او ٹی پی)[^۔.!?\n]{0,30}واٹس ?ایپ""", "u")
/** A hand-over verb anywhere (for the descriptive forms). */
private val CODE_HANDOVER = jsRegex("""\b(?:tell|give|share|send|forward|fwd|reply|bata(?:o|do|dein|den|dain|ein|en|na|yein|dijiye|de)?|btao|bta|bhej\s?(?:o|do|dein|den|dain|ein|en|na|de|dena)|de do|dedo|de dein)\b|بتا|بھیج""", "iu")
/** An OTP for the delivery rider, or a location pin: not a code ask. */
private val CODE_FOR_RIDER = jsRegex("""\b(?:rider|driver|delivery|courier|location|loc)\b|لوکیشن|ڈیلیوری|رائیڈر""", "iu")

/** A CNIC is asked for (send / tell / share / enter it), not just mentioned ("bring your original CNIC tomorrow"). */
private val CNIC_ASK = jsRegex("""\b(?:send|share|bhej\w*|bata\w*|btao|provide|give|confirm|enter|type|likh\w*|verify)\b[^.!?\n]{0,30}\b(?:cnic|id card|shanakhti)\b|\b(?:cnic|id card|shanakhti)\b[^.!?\n]{0,30}\b(?:send|share|bhej\w*|bata\w*|btao|provide|confirm|enter|number|no\.?|verify)\b|شناختی کارڈ[^۔.!?\n]{0,30}(?:بھیج|بتا|نمبر|شیئر)|(?:بھیج|بتا|شیئر)[^۔.!?\n]{0,30}شناختی کارڈ""", "iu")

/** A negation earlier in the same clause cancels the ask: "never share your OTP", "kabhi bhi code na batayein". */
private val CLAUSE_NEGATION = jsRegex("""\b(?:not|never|don'?t|dont|don’t|na|mat|nahi|nahin|kabhi)\b|(?<!\p{L})(?:نہ|مت|نہیں|کبھی)(?!\p{L})""", "iu")
private val TELL_ONLY = jsRegex("""^$CODE_TELL$""", "i")
private val CLAUSE_STOPS = listOf(".", "!", "?", "\n", ",", ";", "۔", "،")

private fun negatedBefore(text: String, index: Int): Boolean {
    val before = text.substring(0, index)
    val start = CLAUSE_STOPS.maxOf { before.lastIndexOf(it) } + 1
    return CLAUSE_NEGATION.test(before.substring(start))
}

/** Where the code ask is: [quote] is what to underline, [span] the whole match. */
data class CodeAsk(val index: Int, val quote: String, val span: Pair<Int, Int>)

/**
 * The first ask for a WhatsApp / SMS / phone code, or null. Same order and skips as findCodeAsk in heuristics.ts:
 * CODE_ASKS in order (explicit asks first), then the Urdu-script forms; within a form every match in message order.
 */
fun findCodeAsk(text: String): CodeAsk? {
    val notice = SAFETY_NOTICE.test(text)
    fun hit(m: MatchResult, quoteWord: Boolean): CodeAsk =
        CodeAsk(m.start, if (quoteWord) (m.group(1) ?: m.value) else m.value, Pair(m.start, m.end))
    for (a in CODE_ASKS) {
        if (a.descriptive && (notice || (!a.noHandover && !CODE_HANDOVER.test(text)))) continue
        for (m in a.re.findAll(text)) {
            val word = (m.group(1) ?: m.group(2) ?: "").lowercase()
            val plain = word == "code" || word == "kod"
            val g2 = m.group(2)
            val tell = a.quoteWord && g2 != null && TELL_ONLY.test(g2)
            if (plain && a.plainNeedsContext && !tell && !CODE_CONTEXT.test(text)) continue
            if (negatedBefore(text, m.start)) continue
            return hit(m, a.quoteWord)
        }
    }
    for ((re, descriptive) in listOf(UR_CODE_ASK to false, UR_CODE_WHATSAPP to true)) {
        if (descriptive && notice) continue
        for (m in re.findAll(text)) {
            if (negatedBefore(text, m.start)) continue
            return hit(m, !descriptive)
        }
    }
    return null
}

/** Genuine bank/wallet notices say "never share". Lowers the score when nothing else is off. */
private val SAFETY_NOTICE = jsRegex("""\b(never (share|ask|call)|do not share|don['’]?t share( it)? with anyone|don['’]?t share (it|this|the code|(your|ur) (otp|pin|code|password))\b|kisi (ko|ke saath) (na|mat)|kabhi [^.!?\n]{0,20}nahi maang)|کسی کو (مت|نہ) بتائیں|کبھی[^۔]{0,25}نہیں مانگت""", "i")

/** Money that already moved, or nothing to pay. */
private val REASSURANCE = jsRegex("""\b(no payment (is )?(due|needed|required)|nothing to pay|paid you back|i paid|i'?ve paid|has been paid|(was|is) successful|received (rs|pkr|from|your)|was used for|bill (is |has been )?paid|cash on delivery|as per your order|koi (extra |izafi )?(charges|paise|raqam) nahi|jama karwa di|wapis kar dunga)\b""", "i")
private val REASSURANCE_UR = jsRegex("""جمع ہو گئے|ادا نہیں کرنی|کوئی اضافی رقم|وصول ہو گئے""", "u")

private val ORDINARY_HINTS = jsRegex("""^(ok|okay|k|thanks?|thank you|shukriya|jazakallah|haan|han|nahi|yes|no|sure|done|on my way|coming|see you|good (morning|night)|salam|assalam o alaikum|walaikum assalam|kahan ho|kya haal|khana kha liya)\b""", "i")

/** Common Roman Urdu function words; two or more -> roman_urdu. */
private val ROMAN_URDU_WORDS = jsRegex("""\b(hai|hain|ho|hoon|ka|ke|ki|ko|mein|aap|ap|nahi|kar|karein|karo|dein|bhej|kya|ye|yeh|abhi|aur|liye|wala|gaya|gayi|raha|rahi|beta|bhai|ammi|abbu)\b""", "gi")

private val LINK_FIND = jsRegex("""\b((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?)""", "gi")
private val EMAIL_TAIL = jsRegex("""^[\w.%+-]*@""")
private val STARTS_DIGIT = jsRegex("""^\d""")
private val RS_ONLY = jsRegex("""^rs\.?$""", "i")
private val SCHEME = jsRegex("""^https?:\/\/""", "i")
private val PATH_SPLIT = jsRegex("""[/?#]""")
private val LOOKALIKE = jsRegex("""\d{2,}|-(verify|secure|update|login|claim|pk|redelivery)|(verify|secure|update|login|claim)-""")
private val ARABIC = jsRegex("""[؀-ۿ]""")
private val NOT_ARABIC = jsRegex("""[^؀-ۿ]""", "g")
private val LATIN = jsRegex("""[a-z]""", "i")
private val NOT_LATIN = jsRegex("""[^a-z]""", "gi")

fun findLinks(text: String): List<String> {
    val out = mutableListOf<String>()
    for (m in LINK_FIND.findAll(text)) {
        val v = m.groupValues[1]
        // part of an email address ("claims.office0000@example.com")?
        val inEmail = (m.start > 0 && text[m.start - 1] == '@') || EMAIL_TAIL.test(text.substring(m.end))
        if (STARTS_DIGIT.test(v) || inEmail || RS_ONLY.test(v)) continue
        out.add(v)
    }
    return out
}

fun domainOf(link: String): String = link.jsReplaceFirst(SCHEME, "").split(PATH_SPLIT)[0].lowercase()

/** Stage-0 signals that show the message actually ASKS for something risky. */
val HARD_EVIDENCE: List<String> = listOf("credential_ask", "whatsapp_code", "cnic_ask", "details_ask", "money_request", "money_to_number", "money_need",
    "has_link", "short_link", "suspicious_domain", "lookalike_domain", "fee_to_release", "upfront_fee", "fake_payment",
    "payment_claim", "new_number", "dont_call", "investment", "job_easy_money", "loan_offer")

/** Stage-0 signals that count as real evidence of a scam. */
val STRONG_SIGNALS: List<String> = listOf("credential_ask", "whatsapp_code", "cnic_ask", "details_ask", "money_request", "money_to_number", "money_need",
    "has_link", "short_link", "suspicious_domain", "lookalike_domain", "urgency", "new_number", "dont_call", "fake_payment",
    "payment_claim", "prize", "threat_block", "fee_to_release", "upfront_fee", "investment", "job_easy_money", "loan_offer")

/**
 * Real risk signals: the only ones that can make a "Check first" or "Scam" (with a Remote Config keyword). "prize"
 * counts only as a claim aimed at you or with an amount (PRIZE_STRONG), not a bare "congratulations" / "mubarak ho".
 * Everything else (urgency, impersonate_official, verify_update, credential_ask = a bare OTP / PIN mention, has_link,
 * dont_call, contact_number, scarcity, too_good, stranger_friendly, account_alert, unknown_contact) is weak: it can
 * only add to a message that already has one of these.
 */
val RISK_SIGNALS: List<String> = listOf("whatsapp_code", "cnic_ask", "details_ask", "money_request", "money_to_number", "money_need",
    "fee_to_release", "upfront_fee", "fake_payment", "payment_claim", "prize", "threat_block", "suspicious_domain", "short_link", "lookalike_domain",
    "new_number", "job_easy_money", "investment", "loan_offer", "too_good")

/** Signals that are not warning signs (never underlined, never "risky"). */
val NOT_WARNING_SIGNALS: List<String> = listOf("safety_notice", "reassurance", "low_risk_link")

/** Weight of the whatsapp_code signal (RT1). With credential_ask the pair counts 0.35, see analyzeHeuristics. */
const val WHATSAPP_CODE_WEIGHT = 0.3
private val LINK_WEIGHT = mapOf("has_link" to 0.1, "short_link" to 0.2, "suspicious_domain" to 0.25, "lookalike_domain" to 0.2, "whatsapp_code" to WHATSAPP_CODE_WEIGHT)
private fun weightOf(signal: String): Double =
    if (signal.startsWith("keyword:")) 0.15 else LINK_WEIGHT[signal] ?: RULES.firstOrNull { it.id == signal }?.weight ?: 0.0

/** 0 hard evidence, 1 strong signal or Remote Config keyword, 2 a model's own flag (no signal), 3 the rest. */
private fun tierOf(signal: String?): Int = when {
    signal == null -> 2
    signal in HARD_EVIDENCE -> 0
    signal in STRONG_SIGNALS || signal.startsWith("keyword:") -> 1
    else -> 3
}

/** Anything pickByPriority can rank: an optional signal, a quote and its start in the message. */
interface Pickable { val signal: String?; val quote: String; val index: Int }

/**
 * Pick the (at most [max]) warning signs that matter most: by priority (hard evidence, strong signals, a model's
 * own flags, the rest; heavier first, then earlier), skipping any whose quote overlaps one already chosen; then
 * ordered by position.
 */
fun <T> pickByPriority(items: List<T>, max: Int = 4, view: (T) -> Pickable): List<T> {
    val ranked = items.sortedWith { a, b ->
        val va = view(a); val vb = view(b)
        val t = tierOf(va.signal) - tierOf(vb.signal)
        if (t != 0) return@sortedWith t
        val w = (vb.signal?.let(::weightOf) ?: 0.0) - (va.signal?.let(::weightOf) ?: 0.0)
        if (w != 0.0) return@sortedWith if (w > 0) 1 else -1
        va.index - vb.index
    }
    val chosen = mutableListOf<T>()
    for (f in ranked) {
        val vf = view(f)
        if (chosen.any { c -> val vc = view(c); vf.index < vc.index + vc.quote.length && vc.index < vf.index + vf.quote.length }) continue
        chosen.add(f)
        if (chosen.size == max) break
    }
    return chosen.sortedBy { view(it).index }
}

private fun Candidate.pickable() = object : Pickable {
    override val signal: String? = this@pickable.signal
    override val quote: String = this@pickable.quote
    override val index: Int = this@pickable.index
}

/** First match per signal, in message order. */
private fun firstPerSignal(found: List<Candidate>): List<Candidate> {
    val first = LinkedHashMap<String, Candidate>()
    for (f in found.sortedBy { it.index }) if (!first.containsKey(f.signal)) first[f.signal] = f
    return first.values.toList()
}

private val NO_REASSURE = listOf("details_ask", "money_request", "money_to_number", "money_need", "credential_ask", "whatsapp_code", "cnic_ask", "fake_payment", "payment_claim", "upfront_fee", "fee_to_release")

fun analyzeHeuristics(text: String, extraKeywords: List<String> = emptyList()): HeuristicResult {
    val signals = mutableListOf<String>()
    var score = 0.0

    val found = mutableListOf<Candidate>()
    fun note(signal: String, m: MatchResult?, whole: MatchResult?) {
        if (m == null) return
        val raw = m.value
        val lead = raw.length - raw.jsTrimStart().length
        val quote = raw.jsTrim()
        val span = if (whole != null && whole !== m) Pair(whole.start, whole.end) else null
        if (quote.isNotEmpty()) found.add(Candidate(signal, quote, m.start + lead, span))
    }

    for (r in RULES) {
        val m = r.re.find(text) ?: r.ur?.find(text)
        if (m != null) {
            signals.add(r.id)
            score += if (r.id == "prize" && !PRIZE_STRONG.test(text) && !PRIZE_STRONG_UR.test(text)) PRIZE_WEAK_WEIGHT else r.weight
            note(r.id, r.quote?.find(text) ?: m, m)
        }
    }

    // RT1: an ask for a WhatsApp / SMS / phone code. It is the more specific credential_ask, so the two are folded:
    // credential_ask is dropped (signal and underline) and the pair counts 0.35 (credential_ask's weight), not 0.65.
    val code = findCodeAsk(text)
    if (code != null) {
        signals.add("whatsapp_code")
        score += WHATSAPP_CODE_WEIGHT
        found.add(Candidate("whatsapp_code", code.quote, code.index,
            if (code.quote.length < code.span.second - code.span.first) code.span else null))
        val cred = signals.indexOf("credential_ask")
        if (cred >= 0) {
            signals.removeAt(cred)
            score -= WHATSAPP_CODE_WEIGHT
            val f = found.indexOfFirst { it.signal == "credential_ask" }
            if (f >= 0) found.removeAt(f)
        }
    }

    val links = findLinks(text)
    if (links.isNotEmpty()) {
        score += 0.1
        // One link is one warning sign (QA3-P2-05): folded into the first specific one. The score counts them all.
        var shown: Pair<String, String>? = null // signal, link
        for (l in links) {
            val d = domainOf(l)
            val own = mutableListOf<String>()
            if (d in SHORTENERS) { own.add("short_link"); score += 0.2 }
            if (SUSPICIOUS_TLDS.any { d.endsWith(it) }) { own.add("suspicious_domain"); score += 0.25 }
            if (LOOKALIKE.test(d)) { own.add("lookalike_domain"); score += 0.2 }
            if (own.isNotEmpty()) signals.add(own[0])
            if (own.isNotEmpty() && shown == null) shown = Pair(own[0], l)
        }
        // Every link rated "low" by the link check: not a warning sign, no underline (QA4-P1-03).
        if (shown == null && links.all { analyzeLink(it, null) { 0.0 }.risk == LinkRisk.LOW }) {
            signals.add("low_risk_link")
        } else {
            if (shown == null) {
                signals.add("has_link")
                shown = Pair("has_link", links.firstOrNull { analyzeLink(it, null) { 0.0 }.risk != LinkRisk.LOW } ?: links[0])
            }
            val where = text.indexOf(shown.second)
            if (where >= 0) found.add(Candidate(shown.first, shown.second, where))
        }
    }

    val lower = text.lowercase()
    for (k in extraKeywords) {
        val at = if (k.isNotEmpty()) lower.indexOf(k.lowercase()) else -1
        if (at >= 0) {
            signals.add("keyword:$k"); score += 0.15
            found.add(Candidate("keyword:$k", text.substring(at, minOf(text.length, at + k.length)), at))
        }
    }

    // "Never share this code" with no link and no money ask reads like a genuine notice.
    // Not when it also asks you to hand a code over (whatsapp_code): "tell us the code, don't share it with anyone else".
    if (SAFETY_NOTICE.test(text) && links.isEmpty() && signals.none { it.startsWith("money_") || it == "fake_payment" || it == "whatsapp_code" }) {
        signals.add("safety_notice")
        score -= 0.35
    }

    // Money that already moved, nothing asked. Weight 0; calibration uses it.
    if ((REASSURANCE.test(text) || REASSURANCE_UR.test(text)) && links.isEmpty() && signals.none { it in NO_REASSURE }) {
        signals.add("reassurance")
    }

    val hasArabic = ARABIC.test(text)
    val hasLatin = LATIN.test(text)
    val script = if (hasArabic && hasLatin) "mixed" else if (hasArabic) "arabic" else "latin"
    val romanHits = ROMAN_URDU_WORDS.findAll(text).count()
    val language = if (hasArabic && (!hasLatin || text.jsReplaceAll(NOT_ARABIC, "").length > text.jsReplaceAll(NOT_LATIN, "").length))
        Language.URDU else if (romanHits >= 2) Language.ROMAN_URDU else Language.EN

    score = maxOf(0.0, minOf(1.0, toFixed2(score)))
    val risky = signals.filter { it !in NOT_WARNING_SIGNALS }
    val trimmed = text.jsTrim()
    val short = trimmed.length < 40
    val ordinary = risky.isEmpty() && (short || ORDINARY_HINTS.test(trimmed))
    // Longer Urdu-script text is always sent to a model.
    val needsModel = if (script != "latin" && !short) true else !ordinary && (risky.isNotEmpty() || trimmed.length >= 40)

    // "Send money" is one sign (QA4-P2-03): fold money_request into money_to_number or an overlapping fee_to_release.
    val money = found.firstOrNull { it.signal == "money_request" }
    val fee = found.firstOrNull { it.signal == "fee_to_release" }
    if (money != null && ("money_to_number" in signals ||
            (fee != null && fee.index < money.index + money.quote.length && money.index < fee.index + fee.quote.length))) {
        signals.removeAt(signals.indexOf("money_request"))
        found.remove(money)
    }

    val prizeWeak = !PRIZE_STRONG.test(text) && !PRIZE_STRONG_UR.test(text)
    val risk = signals.any { sig -> sig.startsWith("keyword:") || (sig in RISK_SIGNALS && !(sig == "prize" && prizeWeak) && !(sig == "cnic_ask" && !CNIC_ASK.test(text))) }
        // A bare "OTP aya?" / "PIN location" is weak; "send the code we sent u" (an OTP word + a hand-over verb) is an ask.
        || ("credential_ask" in signals && "safety_notice" !in signals && CODE_HANDOVER.test(text) && !CODE_FOR_RIDER.test(text))

    val candidates = firstPerSignal(found)
    val matches = pickByPriority(candidates) { it.pickable() }.map { SignalMatch(it.signal, it.quote) }
    return HeuristicResult(score, signals.distinct(), needsModel, risk, script, language, matches, candidates)
}

/** Score thresholds for the rules-only verdict. */
object RuleThresholds { const val SCAM = 0.6; const val SUSPICIOUS = 0.2 }

private val CATEGORY_BY_SIGNAL: List<Pair<String, ScamCategory>> = listOf(
    "fake_payment" to ScamCategory.FAKE_PAYMENT,
    "new_number" to ScamCategory.FAMILY_EMERGENCY,
    "dont_call" to ScamCategory.FAMILY_EMERGENCY,
    "prize" to ScamCategory.FAKE_PRIZE,
    "job_easy_money" to ScamCategory.FAKE_JOB,
    "investment" to ScamCategory.INVESTMENT,
    "fee_to_release" to ScamCategory.COURIER_FEE,
    "threat_block" to ScamCategory.ACCOUNT_BLOCKED,
    "loan_offer" to ScamCategory.OTHER,
    "suspicious_domain" to ScamCategory.PHISHING_LINK,
    "short_link" to ScamCategory.PHISHING_LINK,
    "lookalike_domain" to ScamCategory.PHISHING_LINK,
)

/** Best-guess scam category from stage-0 signals. */
fun guessCategory(signals: List<String>): ScamCategory {
    for ((sig, cat) in CATEGORY_BY_SIGNAL) if (sig in signals) return cat
    return ScamCategory.OTHER
}

data class RulesVerdict(val verdict: Verdict, val confidence: Double, val category: ScamCategory)

/** Verdict from the rules alone. */
fun rulesVerdict(h: HeuristicResult): RulesVerdict {
    // Weak signs alone never warn, however many (h.risk).
    val verdict = if (!h.risk) Verdict.SAFE else if (h.score >= RuleThresholds.SCAM) Verdict.SCAM else if (h.score >= RuleThresholds.SUSPICIOUS) Verdict.SUSPICIOUS else Verdict.SAFE
    return RulesVerdict(verdict, minOf(0.85, 0.4 + h.score / 2), if (verdict == Verdict.SAFE) ScamCategory.NONE else guessCategory(h.signals))
}

/** What stage 0 alone would say: "safe" when the model is skipped, otherwise the rules verdict. */
fun stage0Verdict(text: String, extraKeywords: List<String> = emptyList()): Verdict {
    val h = analyzeHeuristics(text, extraKeywords)
    return if (h.needsModel) rulesVerdict(h).verdict else Verdict.SAFE
}
