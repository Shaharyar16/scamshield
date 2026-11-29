// Writes the Kotlin parity golden for the community board, the report flow and the family circle
// (packages/core/src/{report,family,community}.ts + SITE_LABEL / COMMUNITY_LABEL). CommunityParityTest.kt
// replays the same inputs through the Kotlin port and compares the exact Firestore payloads.
//
//   node --experimental-strip-types apps/android/tools/community-golden.ts           (rewrite)
//   node --experimental-strip-types apps/android/tools/community-golden.ts --check   (exit 1 if stale)
//
// Payload markers: the TS apps write `uid`, `createdAt: serverTimestamp()` and `caughtAt: Timestamp.fromMillis(ms)`
// next to core's fields. Here they are the strings "<uid>", "<serverTimestamp>" and {"timestampMs": ms}, and the
// Kotlin side builds its documents with the same markers through core reportDoc / alertDoc.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildReport, toReportFields, reportProblem, REPORT_DOC_KEYS, buildFamilyAlert, ALERT_DOC_KEYS, isValidDeviceLabel, alertHeadline,
  alertTimePhrase, normalizeJoinCode, formatJoinCode, CATEGORY_PHRASE, trendFor, sitePercents, aggregateReports, reportLiteFrom,
  sparklinePoints, SITE_LABEL, COMMUNITY_LABEL, CATEGORIES,
} from "../../../packages/core/src/index.ts";
import type { ReportLite } from "../../../packages/core/src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const fixturesPath = resolve(repo, "packages/core/test/fixtures/messages.json");
const outPath = resolve(here, "../core/src/test/resources/parity/community-golden.json");

interface Fixture { id: string; label: "scam" | "suspicious" | "safe"; category?: string; lang?: string; text: string; pii?: string[] }
const fixtures: Fixture[] = JSON.parse(readFileSync(fixturesPath, "utf8"));
const piiNames = (f: Fixture) => (f.pii ?? []).filter((p) => !/\d|[۰-۹]|@/.test(p));
const hiddenWordOf = (text: string): string[] => { const w = text.match(/\p{L}{4,}/u); return w ? [w[0]] : []; };

const UID = "<uid>";
const SERVER_TS = "<serverTimestamp>";
const ts = (ms: number) => ({ timestampMs: ms });
const CAUGHT_AT = 1_764_400_000_000;
const LABEL = "Ammi’s phone";

/** Exactly what apps/extension/src/offscreen/reports.ts and apps/web/src/lib/reports.ts write. */
function reportDoc(f: { category: string; maskedText: string; site: string; language: string }) {
  return { category: f.category, maskedText: f.maskedText, site: f.site, language: f.language, uid: UID, createdAt: SERVER_TS };
}

/** Exactly what apps/extension/src/offscreen/family.ts writes (keys filtered to ALERT_DOC_KEYS). */
function alertDocOf(alert: Record<string, unknown>, caughtAt: number) {
  const d: Record<string, unknown> = { ...alert, uid: UID, caughtAt: ts(caughtAt), createdAt: SERVER_TS };
  for (const k of Object.keys(d)) if (!(ALERT_DOC_KEYS as readonly string[]).includes(k)) delete d[k];
  return d;
}

function attempt<T>(fn: () => T): { ok: T } | { error: string } {
  try { return { ok: fn() }; } catch (e) { return { error: (e as Error).constructor.name }; }
}

function draftView(text: string, names: string[], category: string, language: string, hidden: string[]) {
  const r = attempt(() => buildReport(text, names, { category: category as never, language: language as never }, hidden));
  if ("error" in r) return { error: r.error };
  const d = r.ok;
  const fields = toReportFields(d, "sms");
  return {
    maskedText: d.maskedText, truncated: d.truncated, hasLongNumber: d.hasLongNumber, residualNames: d.residualNames,
    map: Object.entries(d.map), category: d.category, language: d.language,
    doc: fields.ok ? reportDoc(fields.fields) : null, refusal: fields.ok ? null : fields.reason,
    badSite: (() => { const x = toReportFields(d, "notification"); return x.ok ? null : x.reason; })(),
  };
}

const reports = fixtures.map((f) => {
  const category = f.category ?? "none";
  const language = f.lang ?? "en";
  return {
    id: f.id, text: f.text, names: piiNames(f), category, language, hidden: hiddenWordOf(f.text),
    plain: draftView(f.text, piiNames(f), category, language, []),
    withHidden: draftView(f.text, piiNames(f), category, language, hiddenWordOf(f.text)),
  };
});

const alerts = fixtures.map((f) => {
  const result = { verdict: f.label, category: (f.category ?? "none") as never, source: (["rules", "on-device", "cloud"] as const)[f.id.length % 3] };
  const one = (site: "whatsapp" | "web", action?: "flagged" | "blocked") => {
    const r = attempt(() => buildFamilyAlert(f.text, result, piiNames(f), { site, deviceLabel: `  ${LABEL} `, ...(action ? { action } : {}) }));
    if ("error" in r) return { error: r.error };
    return r.ok ? { fields: r.ok, doc: alertDocOf(r.ok as unknown as Record<string, unknown>, CAUGHT_AT) } : null;
  };
  return { id: f.id, text: f.text, verdict: f.label, category: f.category ?? "none", source: result.source, names: piiNames(f), web: one("web", "flagged"), whatsapp: one("whatsapp") };
});

const problems: Array<[unknown, unknown, unknown, unknown]> = [
  ["fake_prize", "Win Rs 50,000 now", "sms", "en"],
  ["fake_prize", "", "sms", "en"],
  ["fake_prize", "x".repeat(501), "sms", "en"],
  ["fake_prize", "x".repeat(500), "sms", "en"],
  ["fake_prize", "send to 03000000771", "sms", "en"],
  ["fake_prize", "call 0321 0000917", "sms", "en"],
  ["fake_prize", "call 0321-000.0917 now", "sms", "en"],
  ["fake_prize", "mail me at a@b.co", "sms", "en"],
  ["fake_prize", "mail me at a@b\n.co", "sms", "en"],
  ["none", "hello there", "sms", "en"],
  ["klingon", "hello there", "sms", "en"],
  ["other", "hello there", "notification", "en"],
  ["other", "hello there", "whatsapp", "klingon"],
  ["investment", "Rs 10,000 today, 5% daily [PHONE_1] [link: x.top/…]", "web", "roman_urdu"],
  [42, "hello", "sms", "en"],
  ["other", 7, "sms", "en"],
  ["other", "hello", null, "en"],
  ["other", "hello", "gmail", null],
  ["other", "۰۳۲۱۰۰۰۰۹۱۷", "other", "urdu"],
];

const labels = ["Ammi’s phone", "  Abbu  ", "", " ", "x".repeat(30), "x".repeat(31), "Phone 03210000917", "a@b.co phone", "Nani 0321", "Khan family tablet"];
const codes = ["K7Q-4MP", "k7q4mp", " k7q 4mp ", "K7Q4M", "K7Q4MPP", "K7Q4M0", "K7Q4MI", "ABC-DEF", "abc-def-", "", "23-45-67", "ÄBCDEF"];
const times: Array<[number, number, number]> = [
  [CAUGHT_AT, CAUGHT_AT + 60_000, 0],
  [CAUGHT_AT, CAUGHT_AT + 60_000, 300],
  [CAUGHT_AT, CAUGHT_AT + 86_400_000, 300],
  [CAUGHT_AT, CAUGHT_AT + 3 * 86_400_000, 300],
  [CAUGHT_AT, CAUGHT_AT + 40 * 86_400_000, -480],
  [Date.UTC(2026, 10, 28, 18, 59), Date.UTC(2026, 10, 28, 19, 1), 300],
  [Date.UTC(2026, 0, 1, 0, 5), Date.UTC(2026, 0, 1, 0, 6), 0],
  [Date.UTC(2025, 11, 31, 23, 55), Date.UTC(2026, 0, 2, 9, 0), 0],
];

const trends: Array<[number, number]> = [];
for (let a = 0; a <= 5; a++) for (let b = 0; b <= 5; b++) trends.push([a, b]);
trends.push([31, 21], [21, 31], [7, 3], [3, 7], [10, 4], [100, 3], [3, 200], [5, 8]);

type S = "whatsapp" | "gmail" | "sms" | "web" | "other";
const percentCases: Array<Array<[S, number]>> = [
  [["whatsapp", 7], ["sms", 3], ["gmail", 1], ["web", 1], ["other", 0]],
  [["whatsapp", 1], ["sms", 1], ["gmail", 1], ["web", 0], ["other", 0]],
  [["whatsapp", 0], ["sms", 0], ["gmail", 0], ["web", 0], ["other", 0]],
  [["whatsapp", 2], ["sms", 2], ["gmail", 2], ["web", 1], ["other", 1]],
  [["whatsapp", 1], ["sms", 1], ["gmail", 1], ["web", 1], ["other", 1]],
  [["whatsapp", 0], ["sms", 0], ["gmail", 0], ["web", 0], ["other", 9]],
  [["whatsapp", 33], ["sms", 33], ["gmail", 33], ["web", 1], ["other", 0]],
  [["whatsapp", 1], ["sms", 5], ["gmail", 2], ["web", 7], ["other", 3]],
];

// The seed table from docs/features/community-board.md (createdAt = now - daysAgo days - 3 h).
const NOW = Date.UTC(2026, 10, 29, 12, 0);
const seedRows: Array<[number, string, S, string, string]> = [
  [0, "fake_prize", "whatsapp", "roman_urdu", "Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai. [link: bisp-inaam.site/…]"],
  [1, "fake_prize", "sms", "en", "Congratulations! Your number has won Rs 50,000. Send your CNIC to [PHONE_1] before 6 PM."],
  [3, "fake_prize", "whatsapp", "en", "Ehsaas program: Rs 25,000 has been approved for your family."],
  [0, "account_blocked", "sms", "en", "Your mobile wallet account will be BLOCKED in 2 hours. [link: wallet-verify-pk.top/…]"],
  [2, "account_blocked", "whatsapp", "roman_urdu", "Aap ka wallet account band ho jayega. [PHONE_1]"],
  [1, "family_emergency", "whatsapp", "en", "Ammi, it's me [PERSON_1]. Please send Rs 35,000 to [ACCOUNT_1] urgently."],
  [4, "courier_fee", "sms", "en", "Your parcel is held at customs. Pay Rs 1,450 within 24 hours."],
  [5, "fake_job", "whatsapp", "roman_urdu", "Part time job! Ghar baith kar Rs 2000 daily kamayein."],
  [9, "fake_prize", "whatsapp", "en", "You are the lucky winner of a new phone."],
  [8, "family_emergency", "whatsapp", "roman_urdu", "Abbu main [PERSON_1], mera naya number hai ye."],
  [11, "family_emergency", "gmail", "en", "Hi Mama, this is [PERSON_1]. Transfer to [IBAN_1]?"],
  [12, "investment", "web", "en", "Invest Rs 10,000 today and get guaranteed profit of 5% daily."],
];
const seeds: ReportLite[] = seedRows.map(([days, category, site, language, maskedText]) => ({
  category: category as never, maskedText, site, language: language as never, createdAtMs: NOW - days * 86_400_000 - 3 * 3_600_000, seed: true,
}));

// Deterministic pseudo-random reports (LCG), including out-of-range days, same-ms ties and day edges.
let state = 12345;
const rnd = (n: number) => { state = (state * 1103515245 + 12345) % 2147483648; return state % n; };
const sites: S[] = ["whatsapp", "gmail", "sms", "web", "other"];
const langs = ["en", "roman_urdu", "urdu", "other"];
const cats = (CATEGORIES as readonly string[]).filter((c) => c !== "none");
const randomReports: ReportLite[] = Array.from({ length: 90 }, (_, i) => ({
  category: cats[rnd(cats.length)] as never, maskedText: `Example ${i} [PHONE_1]`, site: sites[rnd(sites.length)], language: langs[rnd(langs.length)] as never,
  createdAtMs: NOW - rnd(16 * 24) * 3_600_000 + rnd(3) * 1000 + (i % 7 === 0 ? 3_600_000 * 5 : 0), ...(rnd(4) === 0 ? { seed: true } : {}),
}));

const aggregateCases = [
  { name: "seeds-utc", reports: seeds, now: NOW, tz: 0 },
  { name: "seeds-pk", reports: seeds, now: NOW, tz: 300 },
  { name: "random-pk", reports: randomReports, now: NOW, tz: 300 },
  { name: "random-la", reports: randomReports, now: NOW, tz: -480 },
  { name: "random-sms-only", reports: randomReports.filter((r) => r.site === "sms"), now: NOW, tz: 300 },
  { name: "random-roman-urdu", reports: randomReports.filter((r) => r.language === "roman_urdu"), now: NOW, tz: 300 },
  { name: "empty", reports: [], now: NOW, tz: 300 },
];

const docs: Array<[Record<string, unknown>, number | null]> = [
  [{ category: "fake_prize", maskedText: "Win [PHONE_1]", site: "sms", language: "en", uid: "u1", createdAt: "x" }, NOW],
  [{ category: "fake_prize", maskedText: "Win", site: "sms", language: "en", seed: true, uid: "seed" }, NOW],
  [{ category: "fake_prize", maskedText: "Win", site: "sms", language: "klingon" }, NOW],
  [{ category: "none", maskedText: "Win", site: "sms", language: "en" }, NOW],
  [{ category: "bogus", maskedText: "Win", site: "sms", language: "en" }, NOW],
  [{ category: "other", maskedText: "", site: "sms", language: "en" }, NOW],
  [{ category: "other", maskedText: "Win", site: "notification", language: "en" }, NOW],
  [{ category: "other", maskedText: "Win", site: "web", language: "en" }, null],
  [{ category: "other", maskedText: "Win", site: "web", language: "en", seed: "true" }, NOW],
  [{ maskedText: "Win", site: "web", language: "en" }, NOW],
];

const sparks = [[0, 1, 0, 2, 0, 0, 1], [0, 0, 0, 0, 0, 0, 0], [5], [], [3, 3, 3, 3, 3, 3, 3], [1, 2, 3, 4, 5, 6, 7], [7, 0, 0, 0, 0, 0, 1], [1, 3]];

const golden = {
  reportDocKeys: REPORT_DOC_KEYS,
  alertDocKeys: ALERT_DOC_KEYS,
  caughtAt: CAUGHT_AT,
  deviceLabel: LABEL,
  reports,
  alerts,
  problems: problems.map(([category, maskedText, site, language]) => ({ category, maskedText, site, language, problem: reportProblem({ category, maskedText, site, language }) })),
  labels: labels.map((l) => ({ label: l, valid: isValidDeviceLabel(l) })),
  codes: codes.map((c) => { const n = normalizeJoinCode(c); return { input: c, normalized: n, formatted: n ? formatJoinCode(n) : formatJoinCode(c) }; }),
  headlines: (CATEGORIES as readonly string[]).flatMap((cat) => (["blocked", "flagged"] as const).map((action) => ({
    category: cat, action, headline: alertHeadline(" Ammi’s  phone", cat as never, action, "at 10:42"),
  }))),
  categoryPhrase: Object.entries(CATEGORY_PHRASE),
  times: times.map(([caughtAt, now, tz]) => ({ caughtAt, now, tz, phrase: alertTimePhrase(caughtAt, now, tz) })),
  trends: trends.map(([a, b]) => ({ thisWeek: a, lastWeek: b, ...trendFor(a, b) })),
  percents: percentCases.map((c) => ({ counts: c, out: sitePercents(c.map(([site, count]) => ({ site, count }))) })),
  aggregates: aggregateCases.map((c) => ({ name: c.name, now: c.now, tz: c.tz, reports: c.reports, out: aggregateReports(c.reports, c.now, c.tz) })),
  reportLite: docs.map(([data, ms]) => ({ data, createdAtMs: ms, out: reportLiteFrom(data, ms) })),
  sparks: sparks.map((d) => ({ daily: d, points: sparklinePoints(d) })),
  siteLabel: Object.entries(SITE_LABEL),
  communityLabel: Object.entries(COMMUNITY_LABEL),
};

const json = `${JSON.stringify(golden, null, 1)}\n`;
if (process.argv.includes("--check")) {
  const same = existsSync(outPath) && readFileSync(outPath, "utf8") === json;
  if (!same) {
    console.error("community-golden.json is stale: node --experimental-strip-types apps/android/tools/community-golden.ts");
    process.exit(1);
  }
  console.log("community-golden.json is up to date");
} else {
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, json);
  console.log(`wrote ${outPath}`);
}
