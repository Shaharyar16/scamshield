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
  // greetings / chat words that get capitalised
  "salam", "salaam", "assalam", "asslam", "asalam", "alaikum", "walaikum", "aoa", "hello", "hi", "hey", "good",
  "morning", "evening", "night", "afternoon", "congratulations", "congrats", "mubarak", "thanks", "thank", "regards",
  "best", "cheers", "sincerely", "shukriya", "jazakallah", "please", "plz", "pls", "sorry", "ok", "okay", "yes", "no",
  "haan", "han", "nahi", "theek", "acha", "achha", "main", "mein", "me", "mera", "meri", "mere", "aap", "ap", "tum",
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
]);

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
`.trim().split(/\s+/));

/** Surnames: only taken as part of a two-word name ("Bilal Khan"), never on their own. */
const SURNAMES = new Set(`khan malik hussain sheikh shaikh butt chaudhry chaudhary qureshi siddiqui raza iqbal akhtar shah
mirza abbasi javed ahmed ali baig awan rana bhatti cheema gill jutt dar lodhi niazi rehman rahman`.trim().split(/\s+/));

/** Common Urdu-script first names. Excludes names that are also everyday words (e.g. عمر = age). */
const URDU_NAMES = new Set(`بلال علی احمد محمد حمزہ عثمان کامران عمران حسن حسین فاطمہ عائشہ زینب مریم سارہ ثنا زارا اسد فیصل
طارق خالد شاہد نادیہ رابعہ سعدیہ صائمہ یاسر دانش نعمان ارسلان سلمان فرحان عرفان آصف زبیر نوید جاوید`.trim().split(/\s+/));

/** Urdu words that can precede بھائی/باجی/صاحب but are not names. */
const URDU_STOPWORDS = new Set(["بڑے", "چھوٹے", "کے", "کی", "کا", "میرے", "میری", "میرا", "آپ", "اپنے", "پیارے", "ہمارے",
  "تمہارے", "وہ", "یہ", "اس", "ان", "سب", "جی", "اور", "بھی", "منیجر", "بینک", "ڈاکٹر"]);

const KIN_AFTER = "bhai|bhaijan|bhaiya|bhaya|baji|apa|appi|aapi|bhabhi|sahab|sahib|uncle|aunty|auntie|khala|phuppo|chacha|mamu|mamoo";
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

const PATTERNS: { re: RegExp; needsCap: boolean }[] = [
  { re: new RegExp(`(?<![${L}])(?:${GREETINGS})[\\s,!.]+${CAP}`, "giu"), needsCap: true },
  { re: new RegExp(`(?<![${L}])(?:${SELF_INTRO})\\s+${CAP}`, "giu"), needsCap: true },
  { re: new RegExp(`(?<![${L}])(?:${SELF_INTRO_UR})\\s+([${L}]+)(?=\\s*(?:[,.!]|bol|hoon|hun|hu|here|$))`, "giu"), needsCap: true },
  { re: new RegExp(`(?<![${L}])(?:${KIN_BEFORE})\\.?\\s+${CAP}`, "giu"), needsCap: true },
  // "Bilal bhai" / "bilal bhai": lower-case allowed if it is a known name (checked in code)
  { re: new RegExp(`(?<![${L}])([${L}]+)\\s+(?:${KIN_AFTER})(?![${L}])`, "giu"), needsCap: false },
  // sign-offs at the end of a line: "Regards, Usman" / "- Kamran"
  { re: new RegExp(`(?<![${L}])(?:${SIGN_OFF})\\s*[,:\\-–—]?\\s*${CAP}\\s*[.!]?\\s*(?:$|\\n)`, "giu"), needsCap: true },
  { re: new RegExp(`(?:^|\\n|\\s)[-–—~]\\s*${CAP}\\s*[.!]?\\s*(?:$|\\n)`, "gu"), needsCap: true },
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

  // Known first names anywhere, when capitalised (Latin) or in Urdu script.
  for (const m of text.matchAll(/[\p{L}]+/gu)) {
    const w = m[0];
    if (isArabicScript(w)) { if (URDU_NAMES.has(w)) add(w); continue; }
    if (isCapitalised(w) && LATIN_NAMES.has(w.toLowerCase())) add(w);
  }

  return found;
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
