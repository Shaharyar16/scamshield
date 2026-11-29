import { buildReport, toReportFields, reportProblem, validateReportDoc, REPORT_DOC_KEYS } from "../src/report.ts";
import { aggregateReports, trendFor, sitePercents, sparklinePoints, reportLiteFrom, type ReportLite } from "../src/community.ts";
import type { CheckResult } from "../src/types.ts";
import { assert, eq, fixture, fixtures, leaks, test } from "./harness.ts";

const res = (o: Partial<CheckResult> = {}) => ({ category: "family_emergency" as const, language: "en" as const, ...o });
const textNames = (pii: string[] = []) => pii.filter((p) => !/\d|[۰-۹]|@/.test(p));

test("report privacy: every fixture with pii → masked, no pii, no long number", () => {
  for (const f of fixtures.filter((x) => x.pii?.length)) {
    const d = buildReport(f.text, textNames(f.pii), res({ category: f.category === "none" || !f.category ? "other" : f.category }));
    for (const p of f.pii!) assert(!leaks(d.maskedText, p), `${f.id}: "${p}" in ${d.maskedText}`);
    eq(d.hasLongNumber, false, `${f.id}: hasLongNumber`);
    const out = toReportFields(d, "whatsapp");
    assert(out.ok, `${f.id}: refused ${!out.ok ? out.reason : ""}`);
    if (out.ok) eq(JSON.stringify(Object.keys(out.fields).sort()), JSON.stringify(["category", "language", "maskedText", "site"]), "fields");
  }
});

test("report: category none → other, language kept, hide-a-word, truncation", () => {
  eq(buildReport("hello there friend", [], res({ category: "none" })).category, "other", "none → other");
  eq(buildReport(fixture("s05").text, [], res({ language: "roman_urdu" })).language, "roman_urdu", "language");
  const hide = buildReport(fixture("s07").text, ["YES"], res({ category: "fake_job" }));
  assert(hide.maskedText.includes("[PERSON_1]") && !/\bYES\b/.test(hide.maskedText), `hide a word: ${hide.maskedText}`);
  const long = buildReport(`${"Send money to [x] ".repeat(10)} ${"word ".repeat(160)} call 0311 0000482 end`, [], res());
  assert(long.maskedText.length <= 500 && long.maskedText.endsWith("…") && long.truncated, `truncated ${long.maskedText.length}`);
  const ph = buildReport(`${"a".repeat(490)} [PHONE_1] more`.replace("[PHONE_1]", "0311 0000482"), [], res());
  assert(!/\[[A-Z]*_?\d*…$/.test(ph.maskedText), `never ends inside a placeholder: ${ph.maskedText.slice(-20)}`);
});

test("report: residualNames lists capitalised leftovers for the preview", () => {
  const d = buildReport("Send the money through Zoravar today, he is waiting.", [], res());
  eq(JSON.stringify(d.residualNames), '["Zoravar"]', "unknown name shown to the user");
  eq(buildReport(fixture("s04").text, ["Bilal"], res()).residualNames.length, 0, "nothing left in s04");
});

test("report: refusals mirror the rules", () => {
  const d = { maskedText: "send to [PHONE_1]", category: "fake_prize" as const, language: "en" as const };
  assert(toReportFields(d, "sms").ok, "valid");
  eq(reportProblem({ ...d, site: "sms", maskedText: "send to 03000000771" }), "has_long_number", "digits");
  eq(reportProblem({ ...d, site: "sms", maskedText: "call 0321 0000917" }), "has_long_number", "spaced digits");
  eq(reportProblem({ ...d, site: "sms", maskedText: "mail me at a@b.co" }), "has_long_number", "email");
  eq(reportProblem({ ...d, site: "sms", language: "klingon" }), "bad_language", "language");
  eq(reportProblem({ ...d, site: "fax" }), "bad_site", "site");
  eq(reportProblem({ ...d, site: "sms", category: "none" }), "bad_category", "none category");
  eq(reportProblem({ ...d, site: "sms", maskedText: "" }), "empty", "empty");
  eq(reportProblem({ ...d, site: "sms", maskedText: "x".repeat(501) }), "too_long", "long");
});

// community-board.md seeds (maskedText abbreviated where irrelevant)
const NOW = Date.UTC(2026, 10, 29, 10, 0);
const seeds: [number, ReportLite["category"], ReportLite["site"], string][] = [
  [0, "fake_prize", "whatsapp", "Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai. [link: bisp-inaam.site/…]"],
  [1, "fake_prize", "sms", "Congratulations! Send your CNIC and the code we just sent to [PHONE_1] before 6 PM."],
  [3, "fake_prize", "whatsapp", "Ehsaas program: Rs 25,000 has been approved. Send your CNIC to [PHONE_1] today."],
  [0, "account_blocked", "sms", "Your wallet account will be BLOCKED in 2 hours. Update now: [link: wallet-verify-pk.top/…]"],
  [2, "account_blocked", "whatsapp", "Aap ka wallet account band ho jayega. PIN aur CNIC is number par bhejein: [PHONE_1]"],
  [1, "family_emergency", "whatsapp", "Ammi, it's me [PERSON_1]. Please send Rs 35,000 to [ACCOUNT_1] urgently."],
  [4, "courier_fee", "sms", "Your parcel is held at customs. Pay Rs 1,450: [link: parcel-release-pk.online/…]"],
  [5, "fake_job", "whatsapp", "Part time job! Sirf joining fee Rs 700 jama karwa dein."],
  [9, "fake_prize", "whatsapp", "You are the lucky winner of a new phone. Pay delivery charges Rs 2,500."],
  [8, "family_emergency", "whatsapp", "Abbu main [PERSON_1], naya number hai. Foran Rs 40,000 bhej dein [PHONE_1]."],
  [11, "family_emergency", "gmail", "Hi Mama, this is [PERSON_1]. Can you transfer to [IBAN_1]?"],
  [12, "investment", "web", "Invest Rs 10,000 today and get guaranteed profit of 5% daily."],
];
const seedReports: ReportLite[] = seeds.map(([d, category, site, maskedText]) => ({ category, site, maskedText, language: "en", createdAtMs: NOW - d * 86_400_000 - 3_600_000, seed: true }));

test("community: the 12 seeds aggregate exactly as the spec says", () => {
  const s = aggregateReports(seedReports, NOW);
  const row = (c: string) => s.rows.find((r) => r.category === c)!;
  const check = (c: string, t: number, l: number, text: string) => { const r = row(c); assert(r.thisWeek === t && r.lastWeek === l && r.trendText === text, `${c}: ${JSON.stringify(r)}`); };
  check("fake_prize", 3, 1, "up from 1");
  check("account_blocked", 2, 0, "new this week");
  check("family_emergency", 1, 2, "down from 2");
  check("courier_fee", 1, 0, "new this week");
  check("fake_job", 1, 0, "new this week");
  check("investment", 0, 1, "down from 1");
  eq(s.rows.map((r) => r.category).join(","), "fake_prize,account_blocked,family_emergency,courier_fee,fake_job,investment", "row order");
  eq(s.sites.map((x) => `${x.site}:${x.count}:${x.percent}`).join(" "), "whatsapp:7:59 sms:3:25 gmail:1:8 web:1:8", "sites");
  eq(s.sites.reduce((a, b) => a + b.percent, 0), 100, "sums to 100");
  eq(s.total, 12, "total"); eq(s.seedCount, 12, "seeds");
  eq(JSON.stringify(row("fake_prize").daily), "[0,0,0,1,0,1,1]", "daily, today last");
  eq(row("fake_prize").example, seeds[0][3], "newest this-week example");
  eq(row("investment").example, seeds[11][3], "falls back to last week");
});

test("community: trend wording", () => {
  eq(trendFor(5, 4).trendText, "up 25%", "5 vs 4");
  eq(trendFor(2, 2).trendText, "same as last week", "2 vs 2");
  const d = trendFor(0, 3); assert(d.trendText === "down from 3" && d.trend === "down", "0 vs 3");
  eq(trendFor(4, 0).trendText, "new this week", "4 vs 0");
  eq(trendFor(10, 11).trendText, "down 9%", "both >= 3");
});

test("community: week boundary in local time (PKT +300)", () => {
  // now = 29 Nov 15:00 PKT. 7 days ago at 23:59 PKT = 22 Nov 23:59 PKT = 22 Nov 18:59 UTC → last week.
  const now = Date.UTC(2026, 10, 29, 10, 0);
  const r = (ms: number): ReportLite => ({ category: "other", site: "web", maskedText: "x", language: "en", createdAtMs: ms });
  const s = aggregateReports([r(Date.UTC(2026, 10, 22, 18, 59)), r(Date.UTC(2026, 10, 22, 19, 1))], now, 300);
  // 22 Nov 19:01 UTC = 23 Nov 00:01 PKT → 6 days ago → this week
  assert(s.rows[0].thisWeek === 1 && s.rows[0].lastWeek === 1, JSON.stringify(s.rows[0]));
  const utc = aggregateReports([r(Date.UTC(2026, 10, 22, 19, 1))], now, 0);
  eq(utc.rows[0].lastWeek, 1, "same instant is last week in UTC");
  eq(aggregateReports([r(now - 20 * 86_400_000), r(now + 86_400_000)], now).total, 0, "older than 14 days and future ignored");
});

test("community: site percents and sparkline", () => {
  const p = sitePercents([{ site: "whatsapp", count: 1 }, { site: "sms", count: 1 }, { site: "gmail", count: 1 }]);
  eq(p.map((x) => x.percent).join(","), "34,33,33", "ties go by site order");
  eq(sitePercents([]).length, 0, "empty");
  eq(sparklinePoints([0, 0, 0, 0, 0, 0, 1]).split(" ").length, 7, "7 points");
});

test("community: reportLiteFrom tolerates extra fields (seed, uid) and drops malformed docs", () => {
  const doc = { category: "fake_prize", maskedText: "x [PHONE_1]", site: "sms", language: "en", uid: "seed", seed: true, createdAt: {} };
  const r = reportLiteFrom(doc, NOW)!;
  assert(r && r.seed === true && r.category === "fake_prize" && r.createdAtMs === NOW, JSON.stringify(r));
  eq(reportLiteFrom({ ...doc, seed: undefined }, NOW)!.seed, undefined, "real reports have no seed flag");
  eq(reportLiteFrom({ ...doc, category: "none" }, NOW), null, "bad category");
  eq(reportLiteFrom({ ...doc, site: "fax" }, NOW), null, "bad site");
  eq(reportLiteFrom(doc, null), null, "pending server timestamp");
  eq(reportLiteFrom({ ...doc, language: "klingon" }, NOW)!.language, "other", "unknown language → other");
  eq(aggregateReports([r], NOW).seedCount, 1, "aggregation counts seeds");
});

test("seed validation mirrors the rules and catches fixture pii", () => {
  for (const r of seedReports) {
    const doc = { category: r.category, maskedText: r.maskedText, site: r.site, language: r.language, createdAt: "ts", uid: "seed", seed: true };
    eq(validateReportDoc(doc, { extraKeys: ["seed"], forbidden: fixtures.flatMap((f) => f.pii ?? []) }).length, 0, r.maskedText);
  }
  const base = { category: "fake_prize", site: "sms", language: "en", createdAt: "ts", uid: "seed" };
  assert(validateReportDoc({ ...base, maskedText: "call 0321 0000917" }, { forbidden: ["0321 0000917"] }).length >= 1, "pii caught");
  assert(validateReportDoc({ ...base, maskedText: "send 03000000771" }).includes("has_long_number"), "7 digits");
  assert(validateReportDoc({ ...base, maskedText: "send 0110 2233 4455" }).includes("has_long_number"), "spaced");
  assert(validateReportDoc({ ...base, maskedText: "ok", name: "x" }).includes("unexpected key name"), "extra key");
  assert(validateReportDoc({ category: "fake_prize", maskedText: "ok", site: "sms", language: "en" }).includes("missing key uid"), "missing key");
  eq(REPORT_DOC_KEYS.length, 6, "six rule keys");
});
