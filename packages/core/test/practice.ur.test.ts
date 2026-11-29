// Urdu copies of the practice set (QA8-P1-01): every bank item has a complete Urdu entry that teaches the same lesson.
import { PRACTICE_BANK, validatePracticeItem, type PracticeItem } from "../src/practice.ts";
import { PRACTICE_BANK_UR, practiceItemFor, practiceUrduReview } from "../src/practice.ur.ts";
import { analyzeHeuristics, findLinks, rulesVerdict } from "../src/heuristics.ts";
import { assert, eq, test } from "./harness.ts";

const URDU = /[؀-ۿ]/;
const PHONE_SENDER = /^\+92 \d{3} 0000\d{3}$/;

/** Signal families: [name, English (incl. Roman Urdu) pattern, Urdu-script pattern]. Present in one ⇔ present in the other. */
const FAMILIES: [string, RegExp, RegExp][] = [
  ["money amount", /\bRs\b/, /روپے/],
  ["fee", /\bfee\b|charges/i, /فیس|چارجز/],
  ["code or PIN", /\bcode\b|\bPIN\b/i, /کوڈ|PIN/],
  ["CNIC", /CNIC/, /CNIC/],
  ["new number", /new number|naya number/i, /نیا نمبر/],
  ["don't call", /don’t call|call mat/i, /(فون|کال) مت/],
  ["screenshot", /screenshot/i, /اسکرین شاٹ/],
  ["profit", /profit/i, /منافع/],
  ["prize or approval", /\bwon\b|prize|approved/i, /جیت|انعام|منظور/],
  ["block threat", /block|band ho|lock|stop working/i, /بلاک|بند|لاک/],
];

const numbers = (s: string) => (s.match(/\d[\d,]*/g) ?? []).sort();

test("practice Urdu: every bank id has a complete Urdu entry, and no extra ids", () => {
  const ids = new Set(PRACTICE_BANK.map((i) => i.id));
  for (const id of Object.keys(PRACTICE_BANK_UR)) assert(ids.has(id), `Urdu entry ${id} has no English bank item`);
  for (const item of PRACTICE_BANK) {
    const ur = PRACTICE_BANK_UR[item.id];
    assert(ur, `${item.id} has no Urdu entry`);
    assert(URDU.test(ur.text), `${item.id}: text is not in Urdu script`);
    assert(URDU.test(ur.tip), `${item.id}: tip is not in Urdu script`);
    eq(ur.redFlags.length, item.redFlags.length, `${item.id}: same number of warning signs`);
    eq(ur.whySafe.length, item.whySafe.length, `${item.id}: same number of "why it's fine" lines`);
    for (const f of ur.redFlags) assert(f.quote.trim() && URDU.test(f.reason), `${item.id}: sign "${f.quote}" needs an Urdu reason`);
    for (const s of ur.whySafe) assert(URDU.test(s), `${item.id}: why-fine line not in Urdu: ${s}`);
    if (PHONE_SENDER.test(item.sender)) eq(ur.sender, item.sender, `${item.id}: phone-number sender stays the same`);
    else assert(URDU.test(ur.sender), `${item.id}: sender name "${ur.sender}" should be in Urdu`);
  }
});

test("practice Urdu: each Urdu item passes the practice validator with every quote in the text", () => {
  for (const item of PRACTICE_BANK) {
    const u = practiceItemFor(item, "ur");
    const v = validatePracticeItem(u, u.kind, u.category, u.id, "bank");
    assert(v !== null, `${item.id} (Urdu) fails validatePracticeItem`);
    eq(v!.redFlags.length, u.redFlags.length, `${item.id} (Urdu): every warning-sign quote appears word for word`);
    for (const f of u.redFlags) assert(u.text.includes(f.quote), `${item.id}: "${f.quote}" not in the Urdu text`);
  }
});

test("practice Urdu: same scam/safe signals as the English (amounts, numbers, links, fee/code/CNIC asks, threats)", () => {
  for (const item of PRACTICE_BANK) {
    const ur = PRACTICE_BANK_UR[item.id];
    for (const [name, en, urRe] of FAMILIES)
      eq(urRe.test(ur.text), en.test(item.text), `${item.id}: "${name}" ${en.test(item.text) ? "missing from" : "added to"} the Urdu text`);
    eq(numbers(ur.text).join(" "), numbers(item.text).join(" "), `${item.id}: same numbers`);
    eq(findLinks(ur.text).join(" "), findLinks(item.text).join(" "), `${item.id}: same links`);
    // The quick rules agree on the lesson: an Urdu scam still raises warning signs, an Urdu normal message doesn't.
    const verdict = rulesVerdict(analyzeHeuristics(ur.text)).verdict;
    if (item.kind === "scam") assert(verdict !== "safe", `${item.id}: Urdu scam looks safe to the quick rules`);
    else eq(verdict, "safe", `${item.id}: Urdu normal message flagged by the quick rules`);
  }
});

test("practiceItemFor: Urdu swaps only the words; English, generated items and unknown ids are unchanged", () => {
  const bank = PRACTICE_BANK.find((i) => i.kind === "scam")!;
  const ur = practiceItemFor(bank, "ur");
  eq(ur.id, bank.id, "id");
  eq(ur.kind, bank.kind, "kind");
  eq(ur.category, bank.category, "category");
  eq(ur.origin, "bank", "origin");
  eq(ur.text, PRACTICE_BANK_UR[bank.id].text, "Urdu text");
  assert(ur.redFlags !== PRACTICE_BANK_UR[bank.id].redFlags, "flags are copied, not shared");
  eq(practiceItemFor(bank, "en"), bank, "English: same object");
  const gen: PracticeItem = { ...bank, id: "gen-1-0", origin: "on-device" };
  eq(practiceItemFor(gen, "ur"), gen, "Gemini Nano item stays as written");
  const unknown: PracticeItem = { ...bank, id: "bank-99" };
  eq(practiceItemFor(unknown, "ur"), unknown, "unknown id");
});

test("practiceUrduReview: same keys in English and Urdu", () => {
  const { en, ur } = practiceUrduReview();
  eq(Object.keys(ur).sort().join("|"), Object.keys(en).sort().join("|"), "keys");
  assert(Object.keys(en).length >= PRACTICE_BANK.length * 3, "rows");
});
