// Seed reports for the "Scams this week" board (docs/features/community-board.md, section 4).
// All text is invented and already masked. Inserted with admin credentials (Firebase MCP), so the
// reports rules (which don't allow the extra `seed` key) don't apply; the board's reader
// (core reportLiteFrom) tolerates `seed` and `uid: "seed"`.
//
// Run from the repo root:
//   node --experimental-strip-types --no-warnings scripts/seed-reports.ts              → JSON array of docs (createdAt = ISO string)
//   node --experimental-strip-types --no-warnings scripts/seed-reports.ts --firestore  → MCP-ready [{ documentId, document: { fields } }]
//                                                                                          with createdAt as timestampValue (use this to insert)
//   node --experimental-strip-types --no-warnings scripts/seed-reports.ts --check      → validate only, print a summary, exit 1 on problems
// Options: --now=<ISO> to pin the clock (default: now).
//
// IMPORTANT: createdAt must be stored as a Firestore Timestamp (timestampValue), not a string, or the
// board's where("createdAt", ">=", Timestamp) query will never return the seeds.

import { readFileSync } from "node:fs";
import { validateReportDoc, looksMaskedForUpload, aggregateReports, reportLiteFrom } from "../packages/core/src/index.ts";
import type { ReportCategory, ReportSite, Language } from "../packages/core/src/index.ts";

const DAY = 86_400_000;
/** Fixed hour offset so seeds don't all land on the exact current minute. */
const HOUR_OFFSET = 2 * 3_600_000;

const SEEDS: { id: string; daysAgo: number; category: ReportCategory; site: ReportSite; language: Language; maskedText: string }[] = [
  { id: "seed-01", daysAgo: 0, category: "fake_prize", site: "whatsapp", language: "roman_urdu", maskedText: "Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai. Inaam lene ke liye CNIC number aur 6-digit code reply karein. [link: bisp-inaam.site/…]" },
  { id: "seed-02", daysAgo: 1, category: "fake_prize", site: "sms", language: "en", maskedText: "Congratulations! Your number has won Rs 50,000 in the BISP lucky draw. Send your CNIC and the code we just sent to [PHONE_1] before 6 PM." },
  { id: "seed-03", daysAgo: 3, category: "fake_prize", site: "whatsapp", language: "en", maskedText: "Ehsaas program: Rs 25,000 has been approved for your family. Send your CNIC and the code you receive to [PHONE_1] today." },
  { id: "seed-04", daysAgo: 0, category: "account_blocked", site: "sms", language: "en", maskedText: "Dear customer, your mobile wallet account will be BLOCKED in 2 hours. Update now: [link: wallet-verify-pk.top/…] and enter your 4-digit PIN." },
  { id: "seed-05", daysAgo: 2, category: "account_blocked", site: "whatsapp", language: "roman_urdu", maskedText: "Aap ka wallet account band ho jayega. Verification ke liye 4-digit PIN aur CNIC is number par bhejein: [PHONE_1]" },
  { id: "seed-06", daysAgo: 1, category: "family_emergency", site: "whatsapp", language: "en", maskedText: "Ammi, it's me [PERSON_1]. My phone fell in water, this is my new number [PHONE_1]. Please send Rs 35,000 to [ACCOUNT_1] urgently. Don't call." },
  { id: "seed-07", daysAgo: 4, category: "courier_fee", site: "sms", language: "en", maskedText: "Your parcel is held at customs. Pay Rs 1,450 within 24 hours to release it: [link: parcel-release-pk.online/…]" },
  { id: "seed-08", daysAgo: 5, category: "fake_job", site: "whatsapp", language: "roman_urdu", maskedText: "Part time job! Ghar baith kar Rs 2000 daily kamayein. Sirf joining fee Rs 700 jama karwa dein aur aaj hi shuru karein." },
  { id: "seed-09", daysAgo: 9, category: "fake_prize", site: "whatsapp", language: "en", maskedText: "Customer care: You are the lucky winner of a new phone. Pay delivery charges Rs 2,500 and share the OTP sent to your number." },
  { id: "seed-10", daysAgo: 8, category: "family_emergency", site: "whatsapp", language: "roman_urdu", maskedText: "Abbu main [PERSON_1], mera naya number hai ye. Accident ho gaya hai, foran Rs 40,000 bhej dein [PHONE_1]. Call mat karo." },
  { id: "seed-11", daysAgo: 11, category: "family_emergency", site: "gmail", language: "en", maskedText: "Hi Mama, this is [PERSON_1] from a friend's phone. I need Rs 15,000 urgently for my fees, can you transfer to [IBAN_1]? Will explain later." },
  { id: "seed-12", daysAgo: 12, category: "investment", site: "web", language: "en", maskedText: "Invest Rs 10,000 today and get guaranteed profit of 5% daily. Double your money in 20 days. Only 3 slots left." },
];

const args = process.argv.slice(2);
const nowArg = args.find((a) => a.startsWith("--now="));
const now = nowArg ? Date.parse(nowArg.slice(6)) : Date.now();
if (!Number.isFinite(now)) { console.error(`Bad --now value: ${nowArg}`); process.exit(2); }

const docs = SEEDS.map((s) => ({
  category: s.category,
  maskedText: s.maskedText,
  site: s.site,
  language: s.language,
  createdAt: new Date(now - s.daysAgo * DAY - HOUR_OFFSET).toISOString(),
  uid: "seed",
  seed: true,
}));

// ---- validation (always runs) ----
interface Fixture { pii?: string[] }
const fixtures: Fixture[] = JSON.parse(readFileSync(new URL("../packages/core/test/fixtures/messages.json", import.meta.url), "utf8"));
const forbidden = fixtures.flatMap((f) => f.pii ?? []);
const problems: string[] = [];
docs.forEach((d, i) => {
  const id = SEEDS[i].id;
  for (const p of validateReportDoc(d, { extraKeys: ["seed"], forbidden })) problems.push(`${id}: ${p}`);
  if (!looksMaskedForUpload(d.maskedText, 500)) problems.push(`${id}: fails looksMaskedForUpload`);
  const t = Date.parse(d.createdAt);
  if (!(t <= now && t > now - 14 * DAY)) problems.push(`${id}: createdAt outside the last 14 days`);
  if (d.uid !== "seed" || d.seed !== true) problems.push(`${id}: must have uid "seed" and seed: true`);
});
if (new Set(SEEDS.map((s) => s.id)).size !== SEEDS.length) problems.push("duplicate seed ids");

if (problems.length) {
  console.error(`Seed validation failed:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}

if (args.includes("--check")) {
  const lite = docs.map((d) => reportLiteFrom(d, Date.parse(d.createdAt))).filter((x) => x !== null);
  const s = aggregateReports(lite, now, -new Date(now).getTimezoneOffset());
  console.log(`OK: ${docs.length} seed docs valid (keys, enums, 1..500 chars, no 7+ digit run, no email, no fixture pii, createdAt within 14 days).`);
  console.log(`Board preview (local time): ${s.rows.map((r) => `${r.category} ${r.thisWeek}/${r.lastWeek} "${r.trendText}"`).join("; ")}`);
  console.log(`Sites (14 days): ${s.sites.map((x) => `${x.site} ${x.count} (${x.percent}%)`).join(", ")}; total ${s.total}, seeds ${s.seedCount}`);
} else if (args.includes("--firestore")) {
  const value = (v: string | boolean) => (typeof v === "boolean" ? { booleanValue: v } : { stringValue: v });
  const out = docs.map((d, i) => ({
    documentId: SEEDS[i].id,
    document: {
      fields: {
        category: value(d.category), maskedText: value(d.maskedText), site: value(d.site), language: value(d.language),
        createdAt: { timestampValue: d.createdAt }, uid: value(d.uid), seed: value(d.seed),
      },
    },
  }));
  console.log(JSON.stringify(out, null, 2));
} else {
  console.log(JSON.stringify(docs, null, 2));
}
