import { detectNames, mergeNames, residualNameRisk } from "../src/names.ts";
import { maskText } from "../src/redact.ts";
import { assert, fixtures, test } from "./harness.ts";

const has = (text: string, name: string) => detectNames(text).some((n) => n.toLowerCase() === name.toLowerCase());

test("names: greetings, sign-offs, kinship and self-intros", () => {
  const cases: [string, string][] = [
    ["Dear Bilal, your parcel is here", "Bilal"],
    ["Assalam o alaikum Ayesha, kaisi ho?", "Ayesha"],
    ["Asslam o alaikum Ayesha baji", "Ayesha"],
    ["Hi Sana, are we still on?", "Sana"],
    ["Hello Danyal how are you", "Danyal"], // not in the name list: found by the greeting pattern
    ["Payment received.\n- Kamran", "Kamran"],
    ["See you then. Regards, Usman", "Usman"],
    ["bilal bhai kahan ho", "bilal"],
    ["Ali bhai main Hassan, mere account mein masla hai", "Hassan"],
    ["Ayesha baji please call", "Ayesha"],
    ["Uncle Tariq called", "Tariq"],
    ["Mr Ahmed will visit", "Ahmed"],
    ["I am Mariam from Dubai", "Mariam"],
    ["Hi, this is Zainab from Golden Forex", "Zainab"],
    ["Ammi it's me Bilal", "Bilal"],
    ["Abbu main Hamza, mera naya number hai", "Hamza"],
    ["Main Shayan bol raha hoon", "Shayan"],
    ["mera naam Faraz hai", "Faraz"],
    ["امی میں بلال بول رہا ہوں", "بلال"],
    ["علی بھائی کہاں ہو", "علی"],
  ];
  for (const [text, name] of cases) assert(has(text, name), `"${text}" should find ${name}, got [${detectNames(text).join(", ")}]`);
});

test("names: two-word names keep the surname", () => {
  assert(has("Dear Bilal Khan, your account", "Bilal Khan"), "Bilal Khan");
});

test("names: brands, institutions and forms of address are not names", () => {
  const none = [
    "Dear Customer, your BISP payment is ready", "Dear Valued Customer", "Hi Mama", "Hello Sir, JazzCash here",
    "Salam Bhai kaise ho", "This is Jazz", "Regards, Team Daraz", "send me Rs 500", "I am Fine thanks",
    "Thanks Sir!", "- TCS", "Main Karachi mein hoon", "it's Monday", "Dear Easypaisa user", "Hello Leopards Courier",
    "Assalam o alaikum bhai", "Good morning everyone", "this is my new number", "Ammi main theek hoon",
    "آپ کے بڑے بھائی نے کہا", "Dear Madam, NADRA notice",
  ];
  for (const t of none) assert(detectNames(t).length === 0, `"${t}" should have no names, got [${detectNames(t).join(", ")}]`);
});

test("names: no false positives on any fixture (only names listed in pii are detected)", () => {
  for (const f of fixtures) {
    const extra = detectNames(f.text).filter((n) => !(f.pii ?? []).some((p) => p.toLowerCase() === n.toLowerCase() || n.toLowerCase().startsWith(p.toLowerCase() + " ")));
    assert(extra.length === 0, `${f.id}: unexpected names [${extra.join(", ")}]`);
  }
});

test("mergeNames: dedupes case-insensitively, drops placeholders and stopwords", () => {
  const m = mergeNames(["Bilal", "[PERSON_1]", "customer"], ["bilal", "Sana", " "]);
  assert(m.length === 2 && m[0] === "Bilal" && m[1] === "Sana", `got ${JSON.stringify(m)}`);
});

// ---- QA1-P0-01: names the detector missed reached the cloud when Nano was unavailable ----

test("QA1-P0-01 repros: full names, surnames and titles are masked (title kept visible)", () => {
  const cases: [string, string][] = [
    ["Contact Jibran Malik for the refund.", "Contact [PERSON_1] for the refund."],
    ["Shamim Akhtar sent you money.", "[PERSON_1] sent you money."],
    ["Hello, I am Sarah Johnson from the bank.", "Hello, I am [PERSON_1] from the bank."],
    ["Dear Mr. Qureshi, your parcel is ready.", "Dear Mr. [PERSON_1], your parcel is ready."],
    ["Please call Dr. Farooqi tomorrow", "Please call Dr. [PERSON_1] tomorrow"],
    ["Transfer to Mukhtiar Hussain Soomro today", "Transfer to [PERSON_1] today"],
    ["Ask Khan sahib about it", "Ask [PERSON_1] sahib about it"],
    ["The account is in the name of Robert Smith.", "The account is in the name of [PERSON_1]."],
  ];
  for (const [t, want] of cases) assert(maskText(t).masked === want, `"${t}" → "${maskText(t).masked}" (want "${want}")`);
});

test("names: standalone surnames are masked when capitalised, not as lower-case words", () => {
  assert(maskText("Send it to Butt today").masked === "Send it to [PERSON_1] today", "Butt");
  assert(maskText("the butt of the joke").masked === "the butt of the joke", "lower-case word stays");
  assert(maskText("Please see Hall 3 at the venue").masked === "Please see Hall 3 at the venue", "surname-words need a first name");
});

test("names: no over-masking of brands, places, institutions and Title Case SMS words", () => {
  const phrases = ["Dear Customer, your BISP payment is ready.", "Meezan Bank and HBL Alert.", "Jeeto Pakistan ki taraf se inaam",
    "Leopards Courier: Your parcel", "Pakistan Post: We could not deliver", "Call Customer Care now", "Eid Mubarak to all!",
    "Google Annual Lottery winner", "Welcome to Gold Profit Club!", "Special Umrah package only Rs 95,000",
    "Your Daraz order from Karachi to Lahore", "JazzCash and Easypaisa users in Islamabad", "City School fee reminder",
    "Golden Forex Trading members", "Data Entry job at an International Company", "Customs Department notice",
    "Federal Board of Revenue", "Gilgit Baltistan trip next Monday", "Sialkot Chamber of Commerce", "Sirf Rs 5,000 lagayein",
    "Allah Hafiz, see you at Isha", "Invest Rs 10,000 today", "PTA ki taraf se: aap ki SIM band ho jayegi"];
  let clean = 0;
  for (const p of phrases) { const m = maskText(p).masked; assert(!m.includes("[PERSON_"), `over-masked "${p}" → "${m}"`); clean++; }
  assert(clean === phrases.length, "all clean");
});

test("residualNameRisk: flags capitalised unknown words mid-sentence, ignores placeholders, sentence starts and known words", () => {
  assert(JSON.stringify(residualNameRisk("Send Rs 500 to [PERSON_1] through Zoravar now")) === '["Zoravar"]', "unknown mid-sentence word");
  assert(residualNameRisk("Zoravar sent it. Thanks").length === 0, "sentence start ignored");
  assert(residualNameRisk("Open [link: Zoravar-shop.site/…] and pay at Meezan Bank in Karachi").length === 0, "links, brands, places");
  assert(residualNameRisk("hello BISP JazzCash").length === 0, "all-caps and camel-case brands");
});
