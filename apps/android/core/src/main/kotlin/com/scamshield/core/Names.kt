package com.scamshield.core

// Port of packages/core/src/names.ts: lightweight, dependency-free person-name detector.
// When Gemini Nano is NOT available the text is masked before the hybrid model sees it, but the model is what
// normally finds the names. This catches the common shapes of names in chat messages so they can be masked anyway.
// It errs on the side of masking: a false positive only hides a word from the cloud model.

private fun wordSet(s: String): Set<String> = s.trim().split(Regex("\\s+")).toSet()

/** Words that look like names after a greeting/kinship word but are not people. Lower-case. */
private val STOPWORDS: Set<String> = setOf(
    // forms of address and family words
    "customer", "customers", "sir", "madam", "mam", "maam", "ma'am", "dear", "friend", "friends", "all", "everyone", "team",
    "user", "member", "members", "client", "valued", "brother", "sister", "bro", "sis", "bhai", "baji", "apa", "uncle",
    "aunty", "auntie", "mama", "mummy", "mum", "mom", "ammi", "ammy", "amma", "abbu", "abu", "abba", "papa", "dad", "baba",
    "beta", "beti", "nani", "nana", "dadi", "dada", "khala", "chacha", "mamu", "phuppo", "jaan", "janu", "jee", "ji",
    "sahab", "sahib", "saab", "bhabhi", "bhaijan", "bhaiya", "guys", "there", "winner", "applicant", "candidate", "student",
    "students", "parents", "manager", "officer", "agent", "admin", "support", "doctor", "teacher", "boss",
    "mr", "mrs", "ms", "miss", "dr", "prof", "engr", "sahiba", "begum", "janab", "mohtarma", "hazrat", "haji", "hafiz", "syed", "sayyed",
    // greetings / chat words that get capitalised
    "salam", "salaam", "assalam", "asslam", "asalam", "alaikum", "walaikum", "aoa", "hello", "hi", "hey", "good",
    "morning", "evening", "night", "afternoon", "congratulations", "congrats", "mubarak", "thanks", "thank", "regards",
    "best", "cheers", "sincerely", "shukriya", "jazakallah", "please", "plz", "pls", "sorry", "ok", "okay", "yes", "no",
    "haan", "han", "nahi", "theek", "acha", "achha", "accha", "bilkul", "main", "mein", "me", "mera", "meri", "mere", "aap", "ap", "tum",
    "hum", "wo", "woh", "ye", "yeh", "kya", "kahan", "kal", "aaj", "abhi", "sab", "bas", "jee",
    // common English words that start sentences
    "i", "im", "i'm", "we", "you", "your", "my", "our", "the", "this", "that", "it", "its", "it's", "is", "are", "was",
    "can", "will", "do", "dont", "don't", "send", "call", "pay", "check", "click", "reply", "here", "from", "for", "and",
    "not", "just", "now", "today", "tomorrow", "urgent", "important", "notice", "alert", "reminder", "update", "new",
    "rs", "pkr", "rupees", "usd", "otp", "pin", "cnic", "id", "code", "a", "an", "of", "on", "in", "at", "to", "with", "be", "fine", "ready", "back", "home", "sure", "done", "great",
    // brands, institutions and places that often follow "Dear"/"This is"
    "bisp", "ehsaas", "benazir", "jazzcash", "jazz", "easypaisa", "telenor", "zong", "ufone", "warid", "sadapay", "nayapay",
    "hbl", "ubl", "mcb", "abl", "meezan", "allied", "alfalah", "askari", "faysal", "habib", "bank", "nbp", "sbp",
    "nadra", "fbr", "pta", "fia", "wapda", "lesco", "iesco", "kelectric", "k-electric", "sngpl", "tcs", "leopards",
    "daraz", "foodpanda", "careem", "uber", "indrive", "netflix", "whatsapp", "google", "amazon", "facebook", "instagram",
    "youtube", "tiktok", "apple", "iphone", "samsung", "microsoft", "pakistan", "post", "courier", "karachi", "lahore",
    "islamabad", "rawalpindi", "peshawar", "quetta", "multan", "faisalabad", "dubai", "saudi", "eid", "ramadan",
    "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "january", "february", "march", "april",
    "may", "june", "july", "august", "september", "october", "november", "december", "jeeto", "program", "programme",
    "crypto", "club", "gold", "profit", "welcome", "principal", "vip", "management", "school", "city", "academy", "group",
    "office", "care", "desk", "center", "centre", "service", "services", "official", "government", "govt", "special", "olx",
)

/** Capitalised words that are not people (SMS Title Case, organisations, places, religious and calendar words...). */
private val COMMON_WORDS: Set<String> = wordSet("""
account accounts alert alerts bank banking card cards code codes customer debit credit payment payments transaction
service team notice update verify verification urgent important final warning reminder offer offers free gift gifts prize
prizes winner winners lucky draw scheme package packages deal deals sale order orders delivery parcel parcels courier
express post online mobile wallet money cash loan loans job jobs work home data entry golden silver diamond royal star
super mega grand big best top international national global trading forex investment investments club company limited
ltd pvt private bureau department ministry authority commission council board court police hospital clinic medical store
shop mart market mall restaurant hotel hall masjid mosque college university institute annual lottery islamic halal hajj
umrah jumma happy birthday congratulations note kindly contact call send visit click reply pay transfer deposit apply join
register claim win get use open check confirm share enter download install track attention info help helpline hotline
director chairman president minister prime federal punjab sindh balochistan kpk kashmir gilgit hyderabad sialkot
gujranwala arabia uae qatar london america usa canada china visa passport embassy insurance tax income sales excise
customs electric electricity gas water bill bills internet statement app apps play message messages chat video videos
live stream news yesterday week month year time date day number link website site page form details name address phone
sim network bundle minutes sms ask tell let meet bring give take come go see look read write try keep make find buy sell
stay wait stop start dial text email inform report block unblock save protect never always don't do not also only dear
sir madam respected allah inshallah mashallah alhamdulillah subhanallah ameen namaz quran milad isha fajr zuhr asr maghrib
muharram rabi shaban shawwal eid ul adha fitr kamai paisa paise rupay rupaye inaam muhtaram walidain sahab bachon jeeto
receipt screenshot proof transfer transferred sent received approved blocked suspended expired limited exclusive
congratulation dearest respected valued welcome greetings regards thanks
invest earn double guaranteed win won rs pkr dollar dollars percent daily weekly monthly instant quick easy fast
selected eligible shortlisted hiring vacancy salary interview government govt quota seats booking advance
secure security login password reset unlock activate deactivated reactivate kyc biometric re verification
family emergency accident hospital fees school college class quiz exam result results meeting agenda sprint
review demo planning lecture lab manual slides room floor building road street town colony block sector phase
central north south east west new old first second third last next
chamber commerce revenue industry baltistan khyber pakhtunkhwa azad federal provincial district tehsil union
sirf pehle phir agar lekin bilkul zaroor mehrbani foran jaldi aaj abhi kal parso subah shaam raat din hafte mahine
emirates etihad flydubai airblue serene pia airline airlines airways airport railway railways metro bus daewoo faisal movers skyways
""")

/** Common first names (and a few surnames that follow them). Matched only when capitalised. */
private val LATIN_NAMES: Set<String> = wordSet("""
ali ahmed ahmad muhammad mohammad muhammed bilal hamza usman umar omar kamran imran hassan hasan hussain husain asad
faisal tariq khalid shahid saad saim zain zaid fahad danish nouman noman arslan yasir waqar waqas adnan junaid haris
talha abdullah ibrahim ismail yousuf yusuf rizwan salman farhan irfan arif asif atif aamir amir shoaib sohail zubair
naveed javed jawad saqib raheel adeel nabeel owais uzair hammad rehan rayyan ayaan ahsan mohsin kashif sajid majid
rashid hamid zahid nasir akbar babar shahzad fawad sami sameer zeeshan ehsan faraz farooq umair mudassir mubashir
fatima ayesha aisha zainab maryam mariam sara sarah sana zara hira iqra amna aamna mahnoor noor laiba areeba alishba
hafsa khadija rabia sadia saima nadia sobia bushra asma uzma huma saba farah mehwish sidra kiran rida maham anum
mehreen nimra aqsa fiza hina shazia nasreen shabana parveen rubina samina tahira yasmin zubaida kulsoom sumaira fariha
javeria ammara eman anaya hania minahil zoya alina komal sundas
jibran shamim shahzaib shayan danyal daniyal haider hyder ammar anas aun azan aliyan arham ayan fahim fawaz hamdan
hasnain huzaifa imtiaz ishaq jahangir jamil jawed kaleem karim khurram mansoor masood moin muneeb murtaza naeem nadeem
najam nauman obaid qasim qaiser rafiq rahim rauf saeed sajjad sarfraz shafiq shakeel shakir shamoon sharjeel shehzad
shoaib sikandar sufyan sultan tahir tanveer taimur taimoor umer usama wahab wajid waleed yaqoob zafar zahoor zubair
afshan aliya amina anam asifa ayeza azra bisma darakhshan erum farzana fozia ghazala hajra iram ishrat kanwal lubna
madiha maira mehak misbah nabila naila nazia neelam nighat nosheen rafia rehana robina rukhsana sadaf saira salma
samreen sana shaista shamsa shehla sumbal tabassum tayyaba uzma yasmeen zainab zakia zeenat zubia
john james david michael robert william thomas richard daniel joseph peter paul andrew george edward charles henry
oliver jacob ethan noah liam lucas mason logan aiden adam ryan kevin brian steven jason justin eric scott tony
sarah emily emma olivia sophia ava isabella mia charlotte amelia harper evelyn abigail elizabeth jennifer jessica
ashley amanda stephanie nicole rachel rebecca laura linda susan karen nancy lisa helen maria anna julia lucy kate
""")

/** Surnames: only taken as part of a two-word name ("Bilal Khan"), never on their own. */
private val SURNAMES: Set<String> = wordSet("""khan malik hussain sheikh shaikh butt chaudhry chaudhary qureshi siddiqui raza iqbal akhtar shah
mirza abbasi javed ahmed ali baig awan rana bhatti cheema gill jutt dar lodhi niazi rehman rahman
ansari bukhari gilani gillani hashmi jafri jaffery kazmi naqvi rizvi zaidi shirazi farooqi usmani alvi
memon soomro junejo jatoi leghari mazari bugti marri magsi talpur abro khoso lashari chandio
afridi yousafzai khattak marwat bangash durrani orakzai mohmand wazir mehsud kakar achakzai
arain warraich bajwa sandhu virk gondal tarar ghuman sahi dogar bhutta khokhar janjua minhas kiani
abbasi satti dhanyal qazi saleem latif aslam anwar ashraf aziz bashir hanif nawaz rashid sharif
johnson smith williams jones miller davis wilson taylor anderson thomas jackson harris martin thompson
robinson clark lewis walker hall allen wright scott adams baker nelson carter mitchell roberts turner
phillips campbell parker evans edwards collins stewart morris murphy cook rogers morgan cooper peterson""")

/** Surnames that are also common English words: only taken next to a first name, never alone. */
private val SURNAME_WORDS = setOf("hall", "cook", "turner", "baker", "carter", "parker", "martin", "scott", "allen", "thomas", "rashid", "aziz", "sharif")

/** Common Urdu-script first names. Excludes names that are also everyday words. */
private val URDU_NAMES: Set<String> = wordSet("""بلال علی احمد محمد حمزہ عثمان کامران عمران حسن حسین فاطمہ عائشہ زینب مریم سارہ ثنا زارا اسد فیصل
طارق خالد شاہد نادیہ رابعہ سعدیہ صائمہ یاسر دانش نعمان ارسلان سلمان فرحان عرفان آصف زبیر نوید جاوید""")

/** Urdu words that can precede بھائی/باجی/صاحب but are not names. */
private val URDU_STOPWORDS = setOf("بڑے", "چھوٹے", "کے", "کی", "کا", "میرے", "میری", "میرا", "آپ", "اپنے", "پیارے", "ہمارے",
    "تمہارے", "وہ", "یہ", "اس", "ان", "سب", "جی", "اور", "بھی", "منیجر", "بینک", "ڈاکٹر")

private const val KIN_AFTER = "bhai|bhaijan|bhaiya|bhaya|baji|apa|appi|aapi|bhabhi|sahab|sahib|uncle|aunty|auntie|khala|phuppo|chacha|mamu|mamoo|beta|beti|ji|jee"
private const val KIN_BEFORE = "uncle|aunty|auntie|khala|chacha|mamu|phuppo|bhai|baji|apa|dr|mr|mrs|ms|miss|sir|madam|brother|sister|bro"
private val GREETINGS = listOf(
    "dear", "hi", "hello", "hey", "hiya", "salam", "salaam", "aoa", "congratulations", "congrats", "mubarak ho",
    "good morning", "good evening", "good afternoon", "good night",
    "as+ala+m[ -]?[ou]?[ -]?[ao]la[iy]kum", "as+ala+mu[ -]?[ao]la[iy]kum", "walaikum[ -]?(?:as+ala+m|salam)",
).joinToString("|")
private const val SELF_INTRO = "i am|i'm|this is|it'?s me|it is me|it'?s|my name is|mera naam|naam"
// Roman Urdu "main/mein" also means "in", so require a tail: "main Hamza, ..." / "main Hamza bol raha hoon".
private const val SELF_INTRO_UR = "main|mein|mai"
private const val SIGN_OFF = "regards|kind regards|best regards|thanks|thank you|best|cheers|sincerely|shukriya|jazakallah|yours"

private const val L = """\p{L}"""
// Name capture: one or two letter-words (verified in code for case and stopwords).
private const val CAP = """([$L'’]+)(?:\s+([$L]+))?"""

private class NamePattern(val re: Regex, val needsCap: Boolean, val strict: Boolean = false)

/** strict: the word must be Title Case (not an acronym) and not a known non-name word, even if unknown as a name. */
private val PATTERNS: List<NamePattern> = listOf(
    NamePattern(jsRegex("""(?<![$L])(?:$GREETINGS)[\s,!.]+$CAP""", "giu"), needsCap = true),
    NamePattern(jsRegex("""(?<![$L])(?:$SELF_INTRO)\s+$CAP""", "giu"), needsCap = true),
    NamePattern(jsRegex("""(?<![$L])(?:$SELF_INTRO_UR)\s+([$L]+)(?=\s*(?:[,.!]|bol|hoon|hun|hu|here|$))""", "giu"), needsCap = true),
    NamePattern(jsRegex("""(?<![$L])(?:$KIN_BEFORE)\.?\s+$CAP""", "giu"), needsCap = true),
    // "Bilal bhai" / "bilal bhai": lower-case allowed if it is a known name (checked in code)
    NamePattern(jsRegex("""(?<![$L])([$L]+)\s+(?:$KIN_AFTER)(?![$L])""", "giu"), needsCap = false),
    // sign-offs at the end of a line: "Regards, Usman" / "- Kamran"
    NamePattern(jsRegex("""(?<![$L])(?:$SIGN_OFF)\s*[,:\-–—]?\s*$CAP\s*[.!]?\s*(?:$|\n)""", "giu"), needsCap = true),
    NamePattern(jsRegex("""(?:^|\n|\s)[-–—~]\s*$CAP\s*[.!]?\s*(?:$|\n)""", "gu"), needsCap = true),
    // "Zorawar here" at the start of a message or sentence
    NamePattern(jsRegex("""(?:^|[.!?\n]\s*)([$L]+)\s+here\b""", "giu"), needsCap = true, strict = true),
    // "from Zorawar", "to Zorawar", "with Zorawar"
    NamePattern(jsRegex("""(?<![$L])(?:from|to|with)\s+([$L]+)""", "giu"), needsCap = true, strict = true),
)

private val URDU_PATTERNS: List<Regex> = listOf(
    jsRegex("""میں\s+(\p{L}+)(?:\s+(\p{L}+))?\s+بول\s+(?:رہا|رہی)""", "gu"),
    jsRegex("""میرا\s+نام\s+(\p{L}+)(?:\s+(\p{L}+))?\s+ہے""", "gu"),
    jsRegex("""(?<!\p{L})(\p{L}+)\s+(?:بھائی|باجی|آپا|صاحب|بھیا)(?!\p{L})""", "gu"),
)

private val ARABIC_SCRIPT = jsRegex("""[؀-ۿ]""")
private val CAPITALISED = jsRegex("""^\p{Lu}""", "u")
private val POSSESSIVE = jsRegex("""['’]s?$""", "u")
private val POSSESSIVE_S = jsRegex("""['’]s$""", "u")
private val LETTERS = jsRegex("""[\p{L}]+""", "gu")
private val WORD_TOKENS = jsRegex("""\p{L}[\p{L}'’]*""", "gu")
private val CAP_WORD = jsRegex("""^\p{Lu}\p{Ll}+$""", "u")
private val TRAILING_OPENERS = jsRegex("""[\s"'“”‘’(]+$""", "u")
private val ENDS_SENTENCE = jsRegex("""[.!?:\n]$""")
private val ENDS_DASH = jsRegex("""(^|\s)[-–—]$""")
private val RUN_GAP = jsRegex("""^[ \t]{1,2}$""")
private val PLACEHOLDER_OR_LINK = jsRegex("""\[[^\]]*\]""", "g")
private val PLACEHOLDER = jsRegex("""^\[[A-Z]+_\d+\]$""")

private fun isArabicScript(w: String) = ARABIC_SCRIPT.test(w)
private fun isCapitalised(w: String) = CAPITALISED.test(w)
private fun stripPossessive(w: String) = w.jsReplaceFirst(POSSESSIVE, "")

private fun acceptLatin(word: String, needsCap: Boolean): Boolean {
    val w = stripPossessive(word)
    if (w.length < 2 || w.length > 20 || isArabicScript(w)) return false
    val lower = w.lowercase()
    if (lower in STOPWORDS) return false
    if (needsCap) return isCapitalised(w)
    // lower-case only for known names ("bilal bhai")
    return isCapitalised(w) || lower in LATIN_NAMES
}

private fun acceptSecond(word: String?): Boolean {
    if (word.isNullOrEmpty()) return false
    val lower = word.lowercase()
    return isCapitalised(word) && (lower in SURNAMES || lower in LATIN_NAMES)
}

/** Person names that appear in the text, in the casing they appear. Never contains stopwords or brands. */
fun detectNames(text: String): List<String> {
    val found = mutableListOf<String>()
    fun add(n: String) { if (found.none { it.lowercase() == n.lowercase() }) found.add(n) }

    for (p in PATTERNS) {
        for (m in p.re.findAll(text)) {
            val first = m.group(1)
            if (first.isNullOrEmpty() || !acceptLatin(first, p.needsCap)) continue
            if (p.strict && (!isCapWord(stripPossessive(first)) || isAllowed(stripPossessive(first)))) continue
            val name = stripPossessive(first)
            add(name)
            val second = m.group(2)
            if (acceptSecond(second)) add("$name $second")
        }
    }

    for (re in URDU_PATTERNS) {
        for (m in re.findAll(text)) {
            val first = m.group(1)
            if (first.isNullOrEmpty() || !isArabicScript(first) || first in URDU_STOPWORDS) continue
            add(first)
            val second = m.group(2)
            if (!second.isNullOrEmpty() && second in URDU_NAMES) add("$first $second")
        }
    }

    // Known first names and surnames anywhere, when capitalised (Latin) or in Urdu script.
    for (m in LETTERS.findAll(text)) {
        val w = m.value
        if (isArabicScript(w)) { if (w in URDU_NAMES) add(w); continue }
        if (!isCapitalised(w)) continue
        val lw = w.lowercase()
        if (lw in LATIN_NAMES || (lw in SURNAMES && lw !in SURNAME_WORDS)) add(w)
    }

    // Runs of 2+ Capitalised words: trim known non-name words from both ends and mask the rest.
    for (run in capitalisedRuns(text)) {
        var a = 0
        var b = run.size
        while (a < b && isAllowed(run[a].word)) a++
        while (b > a && isAllowed(run[b - 1].word)) b--
        val core = run.subList(a, b)
        if (core.isEmpty()) continue
        // A lone unknown word at the start of a sentence is Title Case, unless it's a known name.
        if (core.size == 1 && isSentenceStart(text, core[0].start) && !isKnownName(core[0].word)) continue
        for (t in core) if (!isAllowed(t.word)) add(t.word)
        if (core.size >= 2) {
            val last = core[core.size - 1]
            add(text.substring(core[0].start, last.start + last.raw.length).jsReplaceFirst(POSSESSIVE_S, ""))
        }
    }

    return found
}

private fun isKnownName(w: String): Boolean { val l = w.lowercase(); return l in LATIN_NAMES || l in SURNAMES }

private fun isSentenceStart(text: String, index: Int): Boolean {
    val before = text.substring(0, index).jsReplaceFirst(TRAILING_OPENERS, "")
    return before.isEmpty() || ENDS_SENTENCE.test(before) || ENDS_DASH.test(before)
}

private fun isAllowed(w: String): Boolean { val l = w.lowercase(); return l in STOPWORDS || l in COMMON_WORDS }

/** "Jibran" yes; "JazzCash", "BISP", "jibran" no. */
private fun isCapWord(w: String) = CAP_WORD.test(w)

private class Tok(val word: String, val raw: String, val start: Int)

/** Consecutive Capitalised words separated only by spaces/tabs. Possessive "'s" ends a run. */
private fun capitalisedRuns(text: String): List<List<Tok>> {
    val runs = mutableListOf<List<Tok>>()
    var cur = mutableListOf<Tok>()
    var lastEnd = -1
    for (m in WORD_TOKENS.findAll(text)) {
        val raw = m.value
        val word = raw.jsReplaceFirst(POSSESSIVE_S, "")
        val start = m.start
        // JS text.slice(-1, start) when lastEnd is -1: a negative start counts from the end of the string.
        val joined = cur.isNotEmpty() && RUN_GAP.test(jsSlice(text, lastEnd, start))
        if (isCapWord(word) && !isArabicScript(word)) {
            if (!joined && cur.isNotEmpty()) { if (cur.size >= 2) runs.add(cur); cur = mutableListOf() }
            cur.add(Tok(word, raw, start))
            if (raw != word) { if (cur.size >= 2) runs.add(cur); cur = mutableListOf() }
        } else {
            if (cur.size >= 2) runs.add(cur)
            cur = mutableListOf()
        }
        lastEnd = start + raw.length
    }
    if (cur.size >= 2) runs.add(cur)
    return runs
}

/** JS String.prototype.slice semantics (negative indices count from the end, empty when start >= end). */
internal fun jsSlice(s: String, start: Int, end: Int = s.length): String {
    val a = if (start < 0) maxOf(0, s.length + start) else minOf(start, s.length)
    val b = if (end < 0) maxOf(0, s.length + end) else minOf(end, s.length)
    return if (a >= b) "" else s.substring(a, b)
}

/**
 * Capitalised words left in MASKED text that are not at the start of a sentence and not words we know.
 * They may be names the detector missed; apps show them in the preview so the user can hide them.
 */
fun residualNameRisk(masked: String): List<String> {
    val text = masked.jsReplaceAll(PLACEHOLDER_OR_LINK) { " ".repeat(it.value.length) }
    val out = mutableListOf<String>()
    for (m in WORD_TOKENS.findAll(text)) {
        val word = m.value.jsReplaceFirst(POSSESSIVE_S, "")
        if (!isCapWord(word) || isArabicScript(word) || isAllowed(word)) continue
        if (isSentenceStart(text, m.start)) continue
        if (word !in out) out.add(word)
    }
    return out
}

/** Merge name lists (model names + detected names), case-insensitively, dropping placeholders and junk. */
fun mergeNames(vararg lists: List<String>?): List<String> {
    val out = mutableListOf<String>()
    for (list in lists) {
        for (raw in list ?: emptyList()) {
            val n = raw.jsTrim()
            if (n.length < 2 || PLACEHOLDER.test(n) || n.lowercase() in STOPWORDS) continue
            if (out.none { it.lowercase() == n.lowercase() }) out.add(n)
        }
    }
    return out
}
