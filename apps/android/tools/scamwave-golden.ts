// Writes the Kotlin parity golden for scam-wave alerts (packages/core/src/scamWave.ts). ScamWaveParityTest.kt replays
// every case through the Kotlin port (core ScamWave.kt): Remote Config parsing (scamWaveConfigFrom), the pick over
// aggregated masked reports (aggregateReports -> pickScamWave), the banner text in English and Urdu (scamWaveText) and
// the "Hide this for a week" key (scamWaveDismissKey). Everything must be identical.
//
//   node --experimental-strip-types apps/android/tools/scamwave-golden.ts           (rewrite)
//   node --experimental-strip-types apps/android/tools/scamwave-golden.ts --check   (exit 1 if stale)

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CATEGORIES, SCAM_WAVE_DEFAULTS, SCAM_WAVE_STRINGS, SCAM_WAVE_UR_NOTES, aggregateReports, pickScamWave, scamWaveConfigFrom,
  scamWaveDismissKey, scamWaveText,
} from "../../../packages/core/src/index.ts";
import type { ReportLite, ScamWaveConfig, UiLang } from "../../../packages/core/src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const outPath = resolve(here, "../core/src/test/resources/parity/scamwave-golden.json");
const LANGS: UiLang[] = ["en", "ur"];
const reportCats = (CATEGORIES as readonly string[]).filter((c) => c !== "none");

// 1. Remote Config parsing. `null` in the golden = the key was not set (undefined in TS).
type Raw = { enabled?: string | boolean; minReports?: string | number; category?: string };
const raws: Raw[] = [
  {},
  { enabled: true, minReports: 3, category: "auto" },
  { enabled: false, minReports: "3", category: "auto" },
  { enabled: "true", minReports: "5", category: "courier_fee" },
  { enabled: "FALSE", minReports: "2.7", category: " fake_job " },
  { enabled: " On ", minReports: "0", category: "none" },
  { enabled: "yes", minReports: "-1", category: "bogus" },
  { enabled: "1", minReports: "abc", category: "" },
  { enabled: "0", minReports: "", category: "OTHER" },
  { enabled: "", minReports: " 4x", category: "other" },
  { enabled: "   ", minReports: "Infinity", category: "phishing_link" },
  { enabled: "nope", minReports: 1, category: "family_emergency\n" },
  { enabled: "TRUE", minReports: 0.5, category: "auto " },
  { minReports: "1e1" },
  { minReports: ".9e1" },
  { minReports: "+7.99" },
  { minReports: "12abc34" },
  { category: "fake_prize" },
];
const configCases = raws.map((raw) => ({
  raw: { enabled: raw.enabled ?? null, minReports: raw.minReports ?? null, category: raw.category ?? null },
  out: scamWaveConfigFrom(raw),
}));

// 2. pickScamWave over aggregated reports (the board's window), several Remote Config settings.
const NOW = Date.UTC(2026, 10, 29, 12, 0);
const H = 3_600_000;
const D = 86_400_000;
let state = 98765;
const rnd = (n: number) => { state = (state * 1103515245 + 12345) % 2147483648; return state % n; };
const sites = ["whatsapp", "gmail", "sms", "web", "other"] as const;
const mk = (category: string, daysAgo: number, i = 0): ReportLite => ({
  category: category as never, maskedText: `Example ${category} ${i} [PHONE_1]`, site: sites[i % sites.length], language: "en",
  createdAtMs: NOW - daysAgo * D - 2 * H,
});
const many = (category: string, days: number[]) => days.map((d, i) => mk(category, d, i));
const reportSets: Record<string, ReportLite[]> = {
  empty: [],
  rising: [...many("courier_fee", [0, 1, 2, 3]), ...many("courier_fee", [8]), ...many("fake_prize", [0, 9, 10])],
  falling: [...many("courier_fee", [0, 1, 2]), ...many("courier_fee", [8, 9, 10, 11])],
  equal: [...many("fake_job", [0, 1, 2]), ...many("fake_job", [8, 9, 10])],
  otherOnly: many("other", [0, 0, 1, 2, 3, 4]),
  otherTop: [...many("other", [0, 0, 1, 2, 3, 4]), ...many("investment", [0, 1, 2])],
  newCategory: many("phishing_link", [0, 1, 6]),
  tie: [...many("account_blocked", [0, 1, 2]), ...many("fake_prize", [0, 1, 2]), ...many("fake_prize", [9])],
  edge: [...many("family_emergency", [6, 6, 6]), ...many("family_emergency", [7, 13, 14])],
  random: Array.from({ length: 120 }, (_, i) => ({
    category: reportCats[rnd(reportCats.length)] as never, maskedText: `Random ${i}`, site: sites[rnd(sites.length)], language: "en" as never,
    createdAtMs: NOW - rnd(15 * 24) * H + rnd(3) * 1000,
  })),
};
const pickConfigs: ScamWaveConfig[] = [
  SCAM_WAVE_DEFAULTS,
  { enabled: false, minReports: 3, category: "" },
  { enabled: true, minReports: 1, category: "" },
  { enabled: true, minReports: 4, category: "" },
  { enabled: true, minReports: 10, category: "" },
  { enabled: true, minReports: 3, category: "courier_fee" },
  { enabled: true, minReports: 3, category: "investment" },
  { enabled: false, minReports: 3, category: "courier_fee" },
  { enabled: true, minReports: 3, category: "none" },
];
const pickCases: { set: string; tz: number; cfg: ScamWaveConfig; out: unknown }[] = [];
for (const [set, reports] of Object.entries(reportSets)) {
  for (const tz of [0, 300, -480]) {
    const summary = aggregateReports(reports, NOW, tz);
    for (const cfg of pickConfigs) pickCases.push({ set, tz, cfg, out: pickScamWave(summary, cfg) });
  }
}

// 3. Banner text: every report category, several counts, both languages.
const textCases: { lang: UiLang; category: string; thisWeek: number; out: unknown }[] = [];
for (const lang of LANGS) for (const category of reportCats) for (const thisWeek of [0, 1, 2, 17]) {
  textCases.push({ lang, category, thisWeek, out: scamWaveText({ category: category as never, thisWeek, lastWeek: 0, reason: "computed" }, lang) });
}

// 4. Dismiss keys: week edges in UTC and Pakistan time, before 1970, other zones.
const MON_PK = Date.UTC(2026, 10, 29, 19, 0); // Monday 30 Nov 2026, 00:00 in Pakistan (UTC+5)
const instants = [0, -1, -D, -8 * D, NOW, MON_PK - 1, MON_PK, MON_PK + 1, Date.UTC(2026, 10, 30, 0, 0) - 1, Date.UTC(2026, 10, 30, 0, 0), Date.UTC(2027, 0, 4, 0, 0), 1_700_000_000_000];
const dismissCases: { category: string; now: number; tz: number; out: string }[] = [];
for (const now of instants) for (const tz of [0, 300, -480, 330, 840, -720]) {
  dismissCases.push({ category: "courier_fee", now, tz, out: scamWaveDismissKey("courier_fee", now, tz) });
}
for (const category of reportCats) dismissCases.push({ category, now: NOW, tz: 300, out: scamWaveDismissKey(category as never, NOW, 300) });

const golden = { strings: SCAM_WAVE_STRINGS, notes: SCAM_WAVE_UR_NOTES, defaults: SCAM_WAVE_DEFAULTS, now: NOW, reportSets, configCases, pickCases, textCases, dismissCases };
const json = `${JSON.stringify(golden, null, 1)}\n`;
const count = configCases.length + pickCases.length + textCases.length + dismissCases.length;
if (process.argv.includes("--check")) {
  const same = existsSync(outPath) && readFileSync(outPath, "utf8") === json;
  if (!same) {
    console.error("scamwave-golden.json is stale: node --experimental-strip-types apps/android/tools/scamwave-golden.ts");
    process.exit(1);
  }
  console.log(`scamwave-golden.json is up to date (${count} cases)`);
} else {
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, json);
  console.log(`wrote ${outPath} (${count} cases, ${(json.length / 1024).toFixed(0)} KB)`);
}
