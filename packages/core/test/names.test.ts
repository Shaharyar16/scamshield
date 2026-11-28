import { detectNames, mergeNames } from "../src/names.ts";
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
