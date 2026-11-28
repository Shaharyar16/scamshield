import { buildFamilyAlert, alertHeadline, alertTimePhrase, generateJoinCode, normalizeJoinCode, formatJoinCode, isValidDeviceLabel, JOIN_CODE_ALPHABET, ALERT_DOC_KEYS, CATEGORY_PHRASE } from "../src/family.ts";
import { looksMaskedForUpload } from "../src/redact.ts";
import { PrivacyViolation } from "../src/router.ts";
import { CATEGORIES } from "../src/schema.ts";
import type { CheckResult } from "../src/types.ts";
import { assert, eq, fixture, fixtures, leaks, test } from "./harness.ts";

const result = (o: Partial<CheckResult> = {}): CheckResult => ({ verdict: "scam", confidence: 0.9, category: "family_emergency", redFlags: [], advice: "", language: "en", source: "on-device", latencyMs: 1, signals: [], stage: 1, ...o });
const ctx = { site: "whatsapp" as const, deviceLabel: "Ammi's laptop" };
const textNames = (pii: string[] = []) => pii.filter((p) => !/\d|[۰-۹]|@/.test(p));

test("family: s04 alert is masked, short and categorised; safe gives null", () => {
  const f = fixture("s04");
  const a = buildFamilyAlert(f.text, result(), ["Bilal"], ctx)!;
  eq(a.category, "family_emergency", "category");
  for (const p of ["Bilal", "0321 0000917", "0110 0000 4455"]) assert(!leaks(a.maskedSnippet, p), `leaked ${p}: ${a.maskedSnippet}`);
  assert(a.maskedSnippet.length <= 120, `snippet ${a.maskedSnippet.length} chars`);
  assert(a.maskedSnippet.endsWith("…"), "cut with an ellipsis");
  assert(looksMaskedForUpload(a.maskedSnippet, 120), "passes the rule");
  eq(a.action, "blocked", "extension sites block"); eq(a.source, "on-device", "source");
  eq(buildFamilyAlert(fixture("n04").text, result({ verdict: "safe", category: "none" }), [], ctx), null, "safe → null");
  eq(buildFamilyAlert(f.text, result({ verdict: "suspicious" }), [], ctx), null, "suspicious → null");
  eq(buildFamilyAlert(f.text, result(), [], { site: "web", deviceLabel: "Office PC" })!.action, "flagged", "web flags");
  eq(buildFamilyAlert(f.text, result({ category: "none" }), [], ctx)!.category, "other", "none → other");
});

test("family privacy: every scam fixture with pii — no pii in the alert JSON, only allowed keys", () => {
  const allowed = new Set<string>(ALERT_DOC_KEYS);
  for (const f of fixtures.filter((x) => x.label === "scam" && x.pii?.length)) {
    for (const names of [textNames(f.pii), []]) {
      const a = buildFamilyAlert(f.text, result({ category: f.category ?? "other" }), names, ctx)!;
      const json = JSON.stringify(a);
      for (const p of f.pii!) assert(!leaks(a.maskedSnippet, p) && !json.includes(p), `${f.id}: "${p}" in alert ${json}`);
      for (const k of Object.keys(a)) assert(allowed.has(k), `${f.id}: unexpected key ${k}`);
      assert(looksMaskedForUpload(a.maskedSnippet, 120), `${f.id}: snippet fails the rule`);
    }
  }
});

test("family: refuses bad labels/sites and snippets that would leak", () => {
  let threw = false;
  try { buildFamilyAlert("hi", result(), [], { site: "whatsapp", deviceLabel: "x".repeat(31) }); } catch (e) { threw = e instanceof TypeError; }
  assert(threw, "label > 30");
  assert(!isValidDeviceLabel("Ammi 03210000917"), "label with a number"); assert(isValidDeviceLabel("Ammi's laptop"), "ok label");
  threw = false;
  try { buildFamilyAlert("hi", result(), [], { site: "sms" as "web", deviceLabel: "A" }); } catch (e) { threw = e instanceof TypeError; }
  assert(threw, "bad site");
  // A name the detector can't see, passed in by the caller, is masked; containsPii guards it.
  const a = buildFamilyAlert("send money to zubairkhanxyz now urgently", result(), ["zubairkhanxyz"], ctx)!;
  assert(!a.maskedSnippet.includes("zubairkhanxyz"), "caller names masked");
  assert(PrivacyViolation.prototype instanceof Error, "PrivacyViolation available for the guard");
});

test("family: headline and time phrases", () => {
  eq(alertHeadline("Ammi's laptop", "fake_prize", "blocked", "at 10:42"), "Ammi's laptop blocked a fake prize message at 10:42", "spec example");
  for (const c of CATEGORIES) assert(CATEGORY_PHRASE[c], `phrase for ${c}`);
  const now = Date.UTC(2026, 10, 29, 12, 0); // 29 Nov 2026 17:00 PKT
  eq(alertTimePhrase(Date.UTC(2026, 10, 29, 5, 42), now, 300), "at 10:42", "today PKT");
  eq(alertTimePhrase(Date.UTC(2026, 10, 28, 5, 42), now, 300), "yesterday at 10:42", "yesterday");
  eq(alertTimePhrase(Date.UTC(2026, 10, 27, 5, 42), now, 300), "on 27 Nov at 10:42", "older");
  eq(alertTimePhrase(Date.UTC(2026, 10, 28, 20, 0), now, 300), "at 01:00", "after local midnight is today");
});

test("family: join codes use the rules' alphabet, are uniform-ish, and normalise", () => {
  const re = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/; // same regex as firestore.rules isJoinCodeFormat
  eq(JOIN_CODE_ALPHABET.length, 31, "alphabet size");
  const seen = new Set<string>();
  for (let i = 0; i < 500; i++) { const c = generateJoinCode(); assert(re.test(c), c); seen.add(c); }
  assert(seen.size > 495, "codes are random");
  // biased bytes (>= 248) are rejected
  let n = 0;
  const code = generateJoinCode((k) => Uint8Array.from({ length: k }, () => (n++ % 2 ? 255 : 0)));
  eq(code, "AAAAAA", "byte 0 → A, byte 255 skipped");
  eq(normalizeJoinCode(" k7q-4mp "), "K7Q4MP", "normalise"); eq(normalizeJoinCode("K7Q4M0"), null, "0 not in alphabet");
  eq(normalizeJoinCode("K7Q4M"), null, "too short"); eq(formatJoinCode("K7Q4MP"), "K7Q-4MP", "display");
});
