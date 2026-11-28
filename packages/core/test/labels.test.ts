import { CATEGORY_LABEL, COMMUNITY_LABEL, SIGNAL_LABEL, stampFor, confidenceLabel, formatLatency, placeholderLabel, splitMasked, orderFlags, signalLabel, screenshotStamp, DEFAULT_NEXT_STEP } from "../src/labels.ts";
import { CATEGORIES } from "../src/schema.ts";
import { analyzeHeuristics } from "../src/heuristics.ts";
import { assert, eq, fixture, fixtures, test } from "./harness.ts";

test("labels: every category has a label and a community title", () => {
  for (const c of CATEGORIES) assert(CATEGORY_LABEL[c], `no label for ${c}`);
  for (const c of CATEGORIES.filter((x) => x !== "none")) assert(COMMUNITY_LABEL[c as Exclude<typeof c, "none">]?.title, `no community label for ${c}`);
  eq(CATEGORY_LABEL.fake_prize, "Fake prize message", "copy mirrors the web app");
});

test("labels: stampFor, confidenceLabel, formatLatency (same as apps/web verdictLabels.ts)", () => {
  const s = stampFor("scam", 0.9);
  assert(s.tone === "red" && s.big === "Scam" && s.small === "Very likely", JSON.stringify(s));
  eq(stampFor("scam", 0.7).small, "Likely", "scam < 0.85");
  eq(stampFor("suspicious", 0.5).big, "Check first", "suspicious");
  eq(stampFor("safe", 0.9).tone, "green", "safe");
  eq(confidenceLabel(0.9), "Very sure", "0.9"); eq(confidenceLabel(0.6), "Fairly sure", "0.6"); eq(confidenceLabel(0.3), "Not sure", "0.3");
  eq(formatLatency(40), "under 0.1 s", "40ms"); eq(formatLatency(1234), "1.2 s", "1.2s"); eq(formatLatency(17000), "17.0 s", "17s"); eq(formatLatency(123000), "123 s", "123s"); eq(formatLatency(-1), "", "neg");
  eq(DEFAULT_NEXT_STEP.safe, undefined, "safe has no next step");
});

test("labels: placeholderLabel and splitMasked", () => {
  eq(placeholderLabel("[ACCOUNT_2]"), "Account 2", "account");
  eq(placeholderLabel("[PERSON_1]"), "Person 1", "person");
  eq(placeholderLabel("[link: x.top/…]"), "Link: x.top", "link");
  eq(placeholderLabel("hello"), "hello", "plain");
  const parts = splitMasked("Hi [PERSON_1], send to [PHONE_2] at [link: a-b.top/…] now");
  eq(parts.filter((p) => p.placeholder).length, 3, "three chips");
  eq(parts.map((p) => p.text).join(""), "Hi [PERSON_1], send to [PHONE_2] at [link: a-b.top/…] now", "round-trip");
  eq(parts[1].placeholder?.aria, "hidden name", "aria");
  eq(parts[5].placeholder?.kind, "LINK", "link kind");
});

test("labels: orderFlags orders by position, drops missing quotes and overlaps", () => {
  const f = fixture("s03").text;
  const out = orderFlags(f, [
    { quote: "4-digit PIN", reason: "b" }, { quote: "BLOCKED in 2 hours", reason: "a" }, { quote: "not here", reason: "x" }, { quote: "blocked", reason: "overlap" },
  ]);
  eq(out.map((x) => x.reason).join(","), "a,b", "ordered, missing and overlapping dropped");
  eq(f.slice(out[0].start, out[0].end), "BLOCKED in 2 hours", "positions");
});

test("labels: every stage-0 signal used by any fixture has a plain label", () => {
  for (const x of fixtures) for (const s of analyzeHeuristics(x.text).signals) assert(SIGNAL_LABEL[s], `no SIGNAL_LABEL for ${s}`);
  eq(signalLabel("keyword:lucky"), "Contains “lucky”, a word seen in recent scams.", "keyword");
});

test("labels: screenshots always get the amber Check first stamp", () => {
  for (const editSignal of ["looks_edited", "cant_confirm", "no_edits_found"] as const) {
    const s = screenshotStamp({ editSignal });
    assert(s.tone === "amber" && s.big === "Check first", editSignal);
  }
  eq(screenshotStamp({ editSignal: "no_edits_found" }).small, "No edits found", "safe screenshot");
});
