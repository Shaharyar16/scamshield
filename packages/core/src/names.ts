// Lightweight, dependency-free person-name detector.
//
// Why: when Gemini Nano is NOT available we must mask the text before the hybrid model sees it,
// but the model is what normally finds the names. This catches the common shapes of names in
// chat messages so they can be masked anyway:
//   greetings       "Dear Bilal", "Assalam o alaikum Ayesha", "Hi Sana"
//   sign-offs       "- Kamran", "Regards, Usman"
//   kinship         "Bilal bhai", "Ayesha baji", "Uncle Tariq", "Mr Ahmed"
//   self-intro      "I am Mariam", "this is Sara", "main Hamza bol raha hoon", "mera naam Ali hai"
//   Urdu script     "میں بلال بول رہا ہوں", "علی بھائی"
//   known names     a short list of common first names (capitalised), in Latin and Urdu script
// It errs on the side of masking: a false positive only hides a word from the cloud model.

const L = "\\p{L}";

/** Words that look like names after a greeting/kinship word but are not people. Lower-case. */
const STOPWORDS = new Set([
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
]);

/**
 * Capitalised words that are not people: SMS/chat Title Case, organisations, places, religious and calendar
 * words, Roman Urdu words that start sentences. Used by the capitalised-sequence rule and residualNameRisk.
 */
const COMMON_WORDS = new Set(`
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
`.trim().split(/\s+/));

/** Common first names (and a few surnames that follow them). Matched only when capitalised. */
const LATIN_NAMES = new Set(`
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
`.trim().split(/\s+/));

/** Surnames: only taken as part of a two-word name ("Bilal Khan"), never on their own. */
const SURNAMES = new Set(`khan malik hussain sheikh shaikh butt chaudhry chaudhary qureshi siddiqui raza iqbal akhtar shah
mirza abbasi javed ahmed ali baig awan rana bhatti cheema gill jutt dar lodhi niazi rehman rahman
ansari bukhari gilani gillani hashmi jafri jaffery kazmi naqvi rizvi zaidi shirazi farooqi usmani alvi
memon soomro junejo jatoi leghari mazari bugti marri magsi talpur abro khoso lashari chandio
afridi yousafzai khattak marwat bangash durrani orakzai mohmand wazir mehsud kakar achakzai
arain warraich bajwa sandhu virk gondal tarar ghuman sahi dogar bhutta khokhar janjua minhas kiani
abbasi satti dhanyal qazi saleem latif aslam anwar ashraf aziz bashir hanif nawaz rashid sharif
johnson smith williams jones miller davis wilson taylor anderson thomas jackson harris martin thompson
robinson clark lewis walker hall allen wright scott adams baker nelson carter mitchell roberts turner
phillips campbell parker evans edwards collins stewart morris murphy cook rogers morgan cooper peterson`.trim().split(/\s+/));
/** Surnames that are also common English words: only taken next to a first name, never alone. */
const SURNAME_WORDS = new Set(["hall", "cook", "turner", "baker", "carter", "parker", "martin", "scott", "allen", "thomas", "rashid", "aziz", "sharif"]);

/** Common Urdu-script first names. Excludes names that are also everyday words (e.g. عمر = age). */
const URDU_NAMES = new Set(`بلال علی احمد محمد حمزہ عثمان کامران عمران حسن حسین فاطمہ عائشہ زینب مریم سارہ ثنا زارا اسد فیصل
طارق خالد شاہد نادیہ رابعہ سعدیہ صائمہ یاسر دانش نعمان ارسلان سلمان فرحان عرفان آصف زبیر نوید جاوید`.trim().split(/\s+/));

/** Urdu words that can precede بھائی/باجی/صاحب but are not names. */
const URDU_STOPWORDS = new Set(["بڑے", "چھوٹے", "کے", "کی", "کا", "میرے", "میری", "میرا", "آپ", "اپنے", "پیارے", "ہمارے",
  "تمہارے", "وہ", "یہ", "اس", "ان", "سب", "جی", "اور", "بھی", "منیجر", "بینک", "ڈاکٹر"]);

const KIN_AFTER = "bhai|bhaijan|bhaiya|bhaya|baji|apa|appi|aapi|bhabhi|sahab|sahib|uncle|aunty|auntie|khala|phuppo|chacha|mamu|mamoo|beta|beti|ji|jee";
const KIN_BEFORE = "uncle|aunty|auntie|khala|chacha|mamu|phuppo|bhai|baji|apa|dr|mr|mrs|ms|miss|sir|madam|brother|sister|bro";
const GREETINGS = [
  "dear", "hi", "hello", "hey", "hiya", "salam", "salaam", "aoa", "congratulations", "congrats", "mubarak ho",
  "good morning", "good evening", "good afternoon", "good night",
  "as+ala+m[ -]?[ou]?[ -]?[ao]la[iy]kum", "as+ala+mu[ -]?[ao]la[iy]kum", "walaikum[ -]?(?:as+ala+m|salam)",
].join("|");
const SELF_INTRO = "i am|i'm|this is|it'?s me|it is me|it'?s|my name is|mera naam|naam";
// Roman Urdu "main/mein" also means "in", so require a tail: "main Hamza, ..." / "main Hamza bol raha hoon".
const SELF_INTRO_UR = "main|mein|mai";
const SIGN_OFF = "regards|kind regards|best regards|thanks|thank you|best|cheers|sincerely|shukriya|jazakallah|yours";

// Name capture: one or two letter-words (verified in code for case and stopwords).
const CAP = `([${L}'’]+)(?:\\s+([${L}]+))?`;

/** strict: the word must be Title Case (not an acronym) and not a known non-name word, even if unknown as a name. */
const PATTERNS: { re: RegExp; needsCap: boolean; strict?: boolean }[] = [
  { re: new RegExp(`(?<![${L}])(?:${GREETINGS})[\\s,!.]+${CAP}`, "giu"), needsCap: true },
  { re: new RegExp(`(?<![${L}])(?:${SELF_INTRO})\\s+${CAP}`, "giu"), needsCap: true },
  { re: new RegExp(`(?<![${L}])(?:${SELF_INTRO_UR})\\s+([${L}]+)(?=\\s*(?:[,.!]|bol|hoon|hun|hu|here|$))`, "giu"), needsCap: true },
  { re: new RegExp(`(?<![${L}])(?:${KIN_BEFORE})\\.?\\s+${CAP}`, "giu"), needsCap: true },
  // "Bilal bhai" / "bilal bhai": lower-case allowed if it is a known name (checked in code)
  { re: new RegExp(`(?<![${L}])([${L}]+)\\s+(?:${KIN_AFTER})(?![${L}])`, "giu"), needsCap: false },
  // sign-offs at the end of a line: "Regards, Usman" / "- Kamran"
  { re: new RegExp(`(?<![${L}])(?:${SIGN_OFF})\\s*[,:\\-–—]?\\s*${CAP}\\s*[.!]?\\s*(?:$|\\n)`, "giu"), needsCap: true },
  { re: new RegExp(`(?:^|\\n|\\s)[-–—~]\\s*${CAP}\\s*[.!]?\\s*(?:$|\\n)`, "gu"), needsCap: true },
  // "Zorawar here" at the start of a message or sentence
  { re: new RegExp(`(?:^|[.!?\\n]\\s*)([${L}]+)\\s+here\\b`, "giu"), needsCap: true, strict: true },
  // "from Zorawar", "to Zorawar", "with Zorawar": an unknown Title Case word right after these is likely a person
  { re: new RegExp(`(?<![${L}])(?:from|to|with)\\s+([${L}]+)`, "giu"), needsCap: true, strict: true },
];

const URDU_PATTERNS: RegExp[] = [
  /میں\s+(\p{L}+)(?:\s+(\p{L}+))?\s+بول\s+(?:رہا|رہی)/gu,
  /میرا\s+نام\s+(\p{L}+)(?:\s+(\p{L}+))?\s+ہے/gu,
  /(?<!\p{L})(\p{L}+)\s+(?:بھائی|باجی|آپا|صاحب|بھیا)(?!\p{L})/gu,
];

const isArabicScript = (w: string) => /[؀-ۿ]/.test(w);
const isCapitalised = (w: string) => /^\p{Lu}/u.test(w);
const stripPossessive = (w: string) => w.replace(/['’]s?$/u, "");

function acceptLatin(word: string, needsCap: boolean): boolean {
  const w = stripPossessive(word);
  if (w.length < 2 || w.length > 20 || isArabicScript(w)) return false;
  const lower = w.toLowerCase();
  if (STOPWORDS.has(lower)) return false;
  if (needsCap) return isCapitalised(w);
  // lower-case only for known names ("bilal bhai")
  return isCapitalised(w) || LATIN_NAMES.has(lower);
}

function acceptSecond(word: string | undefined): boolean {
  if (!word) return false;
  const lower = word.toLowerCase();
  return isCapitalised(word) && (SURNAMES.has(lower) || LATIN_NAMES.has(lower));
}

/** Person names that appear in the text, in the casing they appear. Never contains stopwords or brands. */
export function detectNames(text: string): string[] {
  const found: string[] = [];
  const add = (n: string) => { if (!found.some((f) => f.toLowerCase() === n.toLowerCase())) found.push(n); };

  for (const p of PATTERNS) {
    p.re.lastIndex = 0;
    for (const m of text.matchAll(p.re)) {
      const first = m[1];
      if (!first || !acceptLatin(first, p.needsCap)) continue;
      if (p.strict && (!isCapWord(stripPossessive(first)) || isAllowed(stripPossessive(first)))) continue;
      const name = stripPossessive(first);
      add(name);
      if (acceptSecond(m[2])) add(`${name} ${m[2]}`);
    }
  }

  for (const re of URDU_PATTERNS) {
    for (const m of text.matchAll(re)) {
      const first = m[1];
      if (!first || !isArabicScript(first) || URDU_STOPWORDS.has(first)) continue;
      add(first);
      if (m[2] && URDU_NAMES.has(m[2])) add(`${first} ${m[2]}`);
    }
  }

  // Known first names and surnames anywhere, when capitalised (Latin) or in Urdu script.
  for (const m of text.matchAll(/[\p{L}]+/gu)) {
    const w = m[0];
    if (isArabicScript(w)) { if (URDU_NAMES.has(w)) add(w); continue; }
    if (!isCapitalised(w)) continue;
    const lw = w.toLowerCase();
    if (LATIN_NAMES.has(lw) || (SURNAMES.has(lw) && !SURNAME_WORDS.has(lw))) add(w);
  }

  // Runs of 2+ Capitalised words ("Jibran Malik", "Sarah Johnson", "Contact Shamim Akhtar"): trim words we know
  // are not names from both ends and mask the rest. Biased to over-mask: a hidden company name costs little.
  for (const run of capitalisedRuns(text)) {
    let a = 0;
    let b = run.length;
    while (a < b && isAllowed(run[a].word)) a++;
    while (b > a && isAllowed(run[b - 1].word)) b--;
    const core = run.slice(a, b);
    if (!core.length) continue;
    // A lone unknown word at the start of a sentence ("Sirf Rs 500", "Aur Abbu") is Title Case, unless it's a known name.
    if (core.length === 1 && isSentenceStart(text, core[0].start) && !isKnownName(core[0].word)) continue;
    for (const t of core) if (!isAllowed(t.word)) add(t.word);
    if (core.length >= 2) add(text.slice(core[0].start, core[core.length - 1].start + core[core.length - 1].raw.length).replace(/['’]s$/u, ""));
  }

  return found;
}

const isKnownName = (w: string) => { const l = w.toLowerCase(); return LATIN_NAMES.has(l) || SURNAMES.has(l); };
function isSentenceStart(text: string, index: number): boolean {
  const before = text.slice(0, index).replace(/[\s"'“”‘’(]+$/u, "");
  return before === "" || /[.!?:\n]$/.test(before) || /(^|\s)[-–—]$/.test(before);
}
const isAllowed = (w: string) => { const l = w.toLowerCase(); return STOPWORDS.has(l) || COMMON_WORDS.has(l); };
/** "Jibran" yes; "JazzCash", "BISP", "jibran" no. */
const isCapWord = (w: string) => /^\p{Lu}\p{Ll}+$/u.test(w);

interface Tok { word: string; raw: string; start: number }

/** Consecutive Capitalised words separated only by spaces/tabs. Possessive "'s" ends a run. */
function capitalisedRuns(text: string): Tok[][] {
  const runs: Tok[][] = [];
  let cur: Tok[] = [];
  let lastEnd = -1;
  for (const m of text.matchAll(/\p{L}[\p{L}'’]*/gu)) {
    const raw = m[0];
    const word = raw.replace(/['’]s$/u, "");
    const start = m.index ?? 0;
    const joined = cur.length > 0 && /^[ \t]{1,2}$/.test(text.slice(lastEnd, start));
    if (isCapWord(word) && !isArabicScript(word)) {
      if (!joined && cur.length) { if (cur.length >= 2) runs.push(cur); cur = []; }
      cur.push({ word, raw, start });
      if (raw !== word) { if (cur.length >= 2) runs.push(cur); cur = []; }
    } else {
      if (cur.length >= 2) runs.push(cur);
      cur = [];
    }
    lastEnd = start + raw.length;
  }
  if (cur.length >= 2) runs.push(cur);
  return runs;
}

/**
 * Last check before anything goes to the cloud: Capitalised words left in MASKED text that are not at the
 * start of a sentence and not words we know (brands, places, Title Case SMS words). They may be names the
 * detector missed; apps show them in the preview so the user can hide them. Rules can't find every name.
 */
export function residualNameRisk(masked: string): string[] {
  const text = masked.replace(/\[[^\]]*\]/g, (m) => " ".repeat(m.length)); // ignore placeholders and [link: …]
  const out: string[] = [];
  for (const m of text.matchAll(/\p{L}[\p{L}'’]*/gu)) {
    const word = m[0].replace(/['’]s$/u, "");
    if (!isCapWord(word) || isArabicScript(word) || isAllowed(word)) continue;
    if (isSentenceStart(text, m.index ?? 0)) continue;
    if (!out.includes(word)) out.push(word);
  }
  return out;
}

/** Merge name lists (model names + detected names), case-insensitively, dropping placeholders and junk. */
export function mergeNames(...lists: (readonly string[] | undefined)[]): string[] {
  const out: string[] = [];
  for (const list of lists) {
    for (const raw of list ?? []) {
      if (typeof raw !== "string") continue;
      const n = raw.trim();
      if (n.length < 2 || /^\[[A-Z]+_\d+\]$/.test(n) || STOPWORDS.has(n.toLowerCase())) continue;
      if (!out.some((o) => o.toLowerCase() === n.toLowerCase())) out.push(n);
    }
  }
  return out;
}
