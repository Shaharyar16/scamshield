import { aggregateReports, type ReportLite } from "../src/community.ts";
import { SCAM_WAVE_DEFAULTS, pickScamWave, scamWaveConfigFrom, scamWaveDismissKey, scamWaveText, scamWaveUrduReview } from "../src/scamWave.ts";
import { assert, eq, test } from "./harness.ts";

const is = <T,>(a: T, b: T) => eq(a, b, `expected ${String(b)}`);
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 30, 6, 0);
const rep = (category: ReportLite["category"], daysAgo: number): ReportLite => ({ category, maskedText: "x", site: "whatsapp", language: "en", createdAtMs: NOW - daysAgo * DAY });

test("scam wave: rising category with enough reports is picked", () => {
  const s = aggregateReports([rep("courier_fee", 0), rep("courier_fee", 1), rep("courier_fee", 2), rep("courier_fee", 9), rep("fake_prize", 1)], NOW, 300);
  const w = pickScamWave(s, SCAM_WAVE_DEFAULTS)!;
  is(w.category, "courier_fee");
  is(w.thisWeek, 3);
  is(w.reason, "computed");
});

test("scam wave: none when below the minimum, not rising, only 'other', or switched off", () => {
  is(pickScamWave(aggregateReports([rep("fake_job", 0), rep("fake_job", 1)], NOW), SCAM_WAVE_DEFAULTS), null);
  const flat = aggregateReports([0, 1, 2, 8, 9, 10].map((d) => rep("fake_job", d)), NOW);
  is(pickScamWave(flat, SCAM_WAVE_DEFAULTS), null);
  is(pickScamWave(aggregateReports([0, 1, 2, 3].map((d) => rep("other", d)), NOW), SCAM_WAVE_DEFAULTS), null);
  const up = aggregateReports([0, 1, 2].map((d) => rep("fake_job", d)), NOW);
  is(pickScamWave(up, { ...SCAM_WAVE_DEFAULTS, enabled: false }), null);
  is(pickScamWave(up, { ...SCAM_WAVE_DEFAULTS, minReports: 4 }), null);
});

test("scam wave: Remote Config category forces the banner, with or without reports", () => {
  const w = pickScamWave({ rows: [] }, { ...SCAM_WAVE_DEFAULTS, category: "account_blocked" })!;
  is(w.reason, "config");
  is(w.thisWeek, 0);
  is(scamWaveText(w, "en").body, "Many people are getting this kind of message right now.");
});

test("scam wave: config parsing is tolerant", () => {
  is(JSON.stringify(scamWaveConfigFrom({})), JSON.stringify(SCAM_WAVE_DEFAULTS));
  is(scamWaveConfigFrom({ enabled: "false" }).enabled, false);
  is(scamWaveConfigFrom({ enabled: "true", minReports: "5" }).minReports, 5);
  is(scamWaveConfigFrom({ minReports: "0" }).minReports, 3);
  is(scamWaveConfigFrom({ minReports: "abc" }).minReports, 3);
  is(scamWaveConfigFrom({ category: " courier_fee " }).category, "courier_fee");
  is(scamWaveConfigFrom({ category: "none" }).category, "");
  is(scamWaveConfigFrom({ category: "bogus" }).category, "");
  is(scamWaveConfigFrom({ category: "auto" }).category, "");
});

test("scam wave: exact text in English and Urdu", () => {
  const w = { category: "courier_fee" as const, thisWeek: 4, lastWeek: 1, reason: "computed" as const };
  const en = scamWaveText(w, "en");
  is(en.title, "Going around this week: Courier fee");
  is(en.body, "4 masked reports in the last 7 days.");
  assert(en.nextStep.length > 0, "next step");
  is(scamWaveText({ ...w, thisWeek: 1 }, "en").body, "1 masked report in the last 7 days.");
  const ur = scamWaveText(w, "ur");
  assert(/[؀-ۿ]/.test(ur.title) && ur.body.includes("4"), ur.title + ur.body);
});

test("scam wave: dismiss key changes on Monday (local week)", () => {
  // 2026-11-29 is a Sunday, 2026-11-30 a Monday (PKT, +300).
  const sun = Date.UTC(2026, 10, 29, 12, 0);
  const mon = Date.UTC(2026, 10, 30, 12, 0);
  assert(scamWaveDismissKey("fake_job", sun, 300) !== scamWaveDismissKey("fake_job", mon, 300), "new week on Monday");
  is(scamWaveDismissKey("fake_job", mon, 300), scamWaveDismissKey("fake_job", mon + 3 * DAY, 300));
});

test("scam wave: Urdu review keys match English", () => {
  const r = scamWaveUrduReview();
  is(JSON.stringify(Object.keys(r.ur)), JSON.stringify(Object.keys(r.en)));
});
