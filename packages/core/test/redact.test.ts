import { redact, maskText, unmask, containsPii, asciiDigits } from "../src/redact.ts";
import { assert, eq, fixtures, leaks, test } from "./harness.ts";

test("redact: removes all known PII (names supplied), keeps link domains, and unmask restores it", () => {
  for (const f of fixtures.filter((x) => x.pii?.length)) {
    const names = f.pii!.filter((p) => !/\d|@/.test(p));
    const r = redact(f.text, names);
    for (const p of f.pii!) assert(!leaks(r.masked, p), `${f.id}: "${p}" leaked in "${r.masked}"`);
    assert(!containsPii(r.masked, r.map), `${f.id}: containsPii true`);
    for (const p of f.pii!) assert(unmask(r.masked, r.map).includes(p), `${f.id}: unmask lost "${p}"`);
  }
  const link = redact("Update now: wallet-verify-pk.top/update?id=0000123456789 now");
  assert(link.masked.includes("wallet-verify-pk.top"), `domain should stay: ${link.masked}`);
  assert(!link.masked.includes("0000123456789"), `path should be dropped: ${link.masked}`);
});

test("maskText: masks every fixture's PII with no names from the model (local detector only)", () => {
  for (const f of fixtures.filter((x) => x.pii?.length)) {
    const r = maskText(f.text);
    for (const p of f.pii!) assert(!leaks(r.masked, p), `${f.id}: "${p}" leaked in "${r.masked}"`);
    assert(!containsPii(r.masked, r.map), `${f.id}: containsPii true`);
    eq(unmask(r.masked, r.map), f.text, `${f.id}: unmask round-trip`);
  }
});

test("redact: emails are masked before links (local part never leaks)", () => {
  const r = redact("Write to ali.khan@gmail.com or bilal.0000@yahoo.com today");
  assert(!r.masked.includes("ali.khan") && !r.masked.includes("gmail"), `email leaked: ${r.masked}`);
  assert(r.masked.includes("[EMAIL_1]") && r.masked.includes("[EMAIL_2]"), `placeholders: ${r.masked}`);
  eq(r.map["[EMAIL_1]"], "ali.khan@gmail.com", "map holds the email");
  eq(unmask(r.masked, r.map), "Write to ali.khan@gmail.com or bilal.0000@yahoo.com today", "round-trip");
});

test("redact: each number kind gets the right placeholder", () => {
  const cases: [string, string][] = [
    ["CNIC 00000-0000000-0 please", "[CNIC_1]"],
    ["CNIC 0000000000000 please", "[CNIC_1]"],
    ["call 0311 0000482", "[PHONE_1]"],
    ["call +92 300 0000917", "[PHONE_1]"],
    ["call 0300-0000123", "[PHONE_1]"],
    ["office 042 3500 0012", "[PHONE_1]"],
    ["call +971 50 000 0417", "[PHONE_1]"],
    ["send to 0110 0000 4455", "[ACCOUNT_1]"],
    ["account 0000 1234 5678 9012", "[ACCOUNT_1]"],
    ["card 4000 0000 0000 0002", "[CARD_1]"],
    ["iban PK36SCBL0000001123456702", "[IBAN_1]"],
    ["iban PK36 SCBL 0000 0011 2345 6702", "[IBAN_1]"],
    ["ref 000 000 123 45", "[ACCOUNT_1]"],
  ];
  for (const [t, ph] of cases) {
    const r = redact(t);
    assert(r.masked.endsWith(ph) || r.masked.includes(`${ph} `), `"${t}" -> "${r.masked}" (want ${ph})`);
    assert(!/\d{4}/.test(r.masked.replace(/\[[A-Z]+_\d+\]/g, "")), `"${t}" left digits: ${r.masked}`);
  }
});

test("redact: amounts, dates, times and short codes are left alone", () => {
  const t = "Pay Rs 1,450 by 2026-11-30 at 10:42, code 000482, order 7700123";
  eq(redact(t).masked, t, "nothing to mask");
});

test("redact: Urdu / Arabic-Indic digits are masked too", () => {
  const r = redact("یہ نمبر ۰۳۲۱۰۰۰۰۹۱۷ اور ٠٣٠٠٠٠٠٠١٢٣ ہے");
  assert(r.masked.includes("[PHONE_1]") && r.masked.includes("[PHONE_2]"), `got ${r.masked}`);
  eq(asciiDigits("۰۳۲۱"), "0321", "asciiDigits");
  assert(containsPii("number 03210000917", { "[PHONE_1]": "۰۳۲۱۰۰۰۰۹۱۷" }), "containsPii normalises digits");
});

test("redact: names are whole-word, case-insensitive, and never touch placeholders", () => {
  const r = redact("Ali and ALI met Alina; Ali's phone", ["Ali"]);
  eq(r.masked, "[PERSON_1] and [PERSON_1] met Alina; [PERSON_1]'s phone", "whole word only");
  assert(containsPii("ali was here", r.map), "containsPii checks short names as words");
  assert(!containsPii("Alina was here", r.map), "but not inside other words");
});
