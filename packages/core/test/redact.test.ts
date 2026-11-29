import { redact, maskText, unmask, containsPii, asciiDigits, looksMaskedForUpload } from "../src/redact.ts";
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
  const r = redact("Write to ali.khan@example.com or bilal.0000@example.org today");
  assert(!r.masked.includes("ali.khan") && !r.masked.includes("example"), `email leaked: ${r.masked}`);
  assert(r.masked.includes("[EMAIL_1]") && r.masked.includes("[EMAIL_2]"), `placeholders: ${r.masked}`);
  eq(r.map["[EMAIL_1]"], "ali.khan@example.com", "map holds the email");
  eq(unmask(r.masked, r.map), "Write to ali.khan@example.com or bilal.0000@example.org today", "round-trip");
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

test("redact: amounts, slash dates, times and short codes are left alone", () => {
  const t = "Pay Rs 1,450 or Rs 25,000 or 5000 by 29/11/2026 at 10:42, code 000482, room 204";
  eq(redact(t).masked, t, "nothing to mask");
});

test("redact: any other 7+ digit run (spaces, dots, dashes, any script) is masked", () => {
  for (const t of ["order 0000123", "ref 000.0012.3", "date 29-11-2026", "id ID0000123", "num 5000 0123", "٧٧٠٠٠١٢٣", "ip 192.168.0.1"]) {
    const r = redact(t);
    assert(r.masked.includes("[ACCOUNT_1]"), `"${t}" -> "${r.masked}"`);
    assert(looksMaskedForUpload(r.masked), `"${t}" masked output must pass the upload rule: ${r.masked}`);
  }
});

test("redact: link domains with 7+ digits have their digits hidden; short ones stay", () => {
  eq(redact("go to bisp-0000123.site/claim").masked, "go to [link: bisp-xxxxxxx.site/…]", "long digits hidden");
  eq(redact("go to fbr-verify.click").masked, "go to [link: fbr-verify.click]", "plain domain kept");
  eq(redact("go to jazz2026.top").masked, "go to [link: jazz2026.top]", "short digits kept");
});

test("looksMaskedForUpload mirrors the Firestore rule", () => {
  const ok = ["[PHONE_1]", "Rs 25,000", "Send Rs 1,500 to [PHONE_1] now, [PERSON_1]", "[link: bisp-inaam.site/…]", "code 000482", "29/11/2026", "a"];
  const bad = ["29-11-2026", "5000 0123", "0321 000-0917", "0110.0000.4455", "۰۳۲۱۰۰۰۰۹۱۷", "mail ali.khan@example.com", "x@y.co", "", "a".repeat(501), "0000\n123"];
  for (const t of ok) assert(looksMaskedForUpload(t), `should pass: ${JSON.stringify(t)}`);
  for (const t of bad) assert(!looksMaskedForUpload(t), `should fail: ${JSON.stringify(t)}`);
  assert(!looksMaskedForUpload("a".repeat(121), 120), "alert snippet max 120");
  assert(looksMaskedForUpload("a".repeat(120), 120), "120 is fine");
});

test("looksMaskedForUpload: every fixture passes after maskText", () => {
  for (const f of fixtures) {
    const masked = maskText(f.text).masked;
    assert(looksMaskedForUpload(masked), `${f.id}: masked text would be rejected by Firestore: ${masked}`);
  }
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

test("redact: a hidden word inside a link domain is masked there too (containsPii passes)", () => {
  const r = redact("Leopards Courier: parcel ruka hua hai. Rs 350 jama karwayein: leopards-pk.live/track", [], ["Leopards"]);
  assert(!r.masked.toLowerCase().includes("leopards"), r.masked);
  assert(r.masked.includes("[link: [HIDDEN_1]-pk.live/…]"), r.masked);
  assert(!containsPii(r.masked, r.map), "containsPii should pass");
});

test("redact: a name inside a link domain is masked there too", () => {
  const r = redact("Bilal sent this: bilal-gifts.shop/claim", ["Bilal"]);
  assert(!r.masked.toLowerCase().includes("bilal"), r.masked);
  assert(!containsPii(r.masked, r.map), "containsPii should pass");
});
