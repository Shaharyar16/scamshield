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
//   add --from=13 to --firestore to emit only seed-13 and later (insert new seeds without rewriting old ones)
// Options: --now=<ISO> to pin the clock (default: now).
//
// IMPORTANT: createdAt must be stored as a Firestore Timestamp (timestampValue), not a string, or the
// board's where("createdAt", ">=", Timestamp) query will never return the seeds.

import { readFileSync } from "node:fs";
import { validateReportDoc, looksMaskedForUpload, aggregateReports, reportLiteFrom, residualNameRisk } from "../packages/core/src/index.ts";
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
  // ---- seed-13..seed-52 (added for QA1-P2-17: a fuller, more realistic board). Invented, already masked,
  // no names (only [PERSON_n]), every number a placeholder or under 7 digits, invented link domains.
  { id: "seed-13", daysAgo: 0, category: "fake_prize", site: "sms", language: "en", maskedText: "Dear customer, your SIM has been selected in the annual lucky draw. Claim your Rs 75,000 prize: send your CNIC and the 6-digit code to [PHONE_1]." },
  { id: "seed-14", daysAgo: 0, category: "phishing_link", site: "whatsapp", language: "en", maskedText: "Your chat app will stop working today. Verify your account at [link: chat-verify-now.site/…] and enter the code you receive." },
  { id: "seed-15", daysAgo: 0, category: "account_blocked", site: "whatsapp", language: "urdu", maskedText: "آپ کا موبائل والیٹ اکاؤنٹ دو گھنٹے میں بند ہو جائے گا۔ فوراً اس لنک پر تصدیق کریں: [link: wallet-tasdeeq.top/…]" },
  { id: "seed-16", daysAgo: 1, category: "fake_prize", site: "whatsapp", language: "urdu", maskedText: "مبارک ہو! آپ کا نمبر انعامی قرعہ اندازی میں منتخب ہوا ہے۔ انعام کے لیے اپنا شناختی کارڈ نمبر اور کوڈ اس نمبر پر بھیجیں: [PHONE_1]" },
  { id: "seed-17", daysAgo: 1, category: "courier_fee", site: "sms", language: "roman_urdu", maskedText: "Aap ka parcel address ki wajah se ruka hua hai. Rs 350 delivery charges jama karwayein warna parcel wapas chala jayega: [link: parcel-pk-track.online/…]" },
  { id: "seed-18", daysAgo: 1, category: "fake_payment", site: "whatsapp", language: "en", maskedText: "I have sent Rs 18,500 to your account by mistake, please check the screenshot and return it to [ACCOUNT_1] quickly. I am in trouble." },
  { id: "seed-19", daysAgo: 2, category: "fake_prize", site: "web", language: "en", maskedText: "Congratulations, you are our lucky visitor of the day! Spin the wheel to win a new phone. Only pay delivery of Rs 999 at [link: lucky-spin-pk.xyz/…]" },
  { id: "seed-20", daysAgo: 2, category: "account_blocked", site: "sms", language: "en", maskedText: "Alert: your bank card has been suspended due to unusual activity. To unblock, reply with your card PIN and the OTP sent to you." },
  { id: "seed-21", daysAgo: 2, category: "phishing_link", site: "gmail", language: "en", maskedText: "Your email storage is full and new messages will be deleted. Sign in here to keep your account: [link: mail-storage-renew.top/…]" },
  { id: "seed-22", daysAgo: 2, category: "fake_job", site: "whatsapp", language: "en", maskedText: "Hello, we are hiring part time staff. Earn Rs 3,000 daily by liking videos. Pay a one-time registration fee of Rs 500 to start today." },
  { id: "seed-23", daysAgo: 3, category: "fake_prize", site: "sms", language: "roman_urdu", maskedText: "Mubarak ho, aap ka naam inami scheme mein aa gaya hai. Rs 30,000 lene ke liye apna CNIC aur verification code is number par bhejein: [PHONE_1]" },
  { id: "seed-24", daysAgo: 3, category: "family_emergency", site: "whatsapp", language: "en", maskedText: "Mama it's me [PERSON_1], I lost my phone. This is a friend's number. I need Rs 20,000 for the hospital right now, please send to [ACCOUNT_1]." },
  { id: "seed-25", daysAgo: 3, category: "investment", site: "web", language: "en", maskedText: "Join our crypto trading group and earn 10% profit every day, guaranteed. Minimum deposit Rs 25,000. Only a few seats left: [link: smart-profit-club.online/…]" },
  { id: "seed-26", daysAgo: 4, category: "account_blocked", site: "whatsapp", language: "roman_urdu", maskedText: "Aap ki sim 24 ghante mein band kar di jayegi. Biometric dobara karwane ke liye apna CNIC aur PIN code is number par bhejein: [PHONE_1]" },
  { id: "seed-27", daysAgo: 4, category: "fake_payment", site: "sms", language: "en", maskedText: "You have received Rs 12,000 from [PERSON_1]. Your account will show the balance after you send back the extra Rs 2,000 to [PHONE_1]." },
  { id: "seed-28", daysAgo: 4, category: "fake_prize", site: "whatsapp", language: "en", maskedText: "Lucky winner! Your number won a motorbike in the national lucky draw. Pay Rs 4,500 tax first to [ACCOUNT_1] to receive it." },
  { id: "seed-29", daysAgo: 5, category: "courier_fee", site: "gmail", language: "en", maskedText: "We tried to deliver your package. A customs fee of Rs 1,200 is unpaid. Pay within 12 hours to avoid return: [link: post-customs-fee.site/…]" },
  { id: "seed-30", daysAgo: 5, category: "phishing_link", site: "sms", language: "en", maskedText: "Your tax refund of Rs 8,400 is ready. Enter your bank details here to receive it today: [link: refund-claim-portal.top/…]" },
  { id: "seed-31", daysAgo: 5, category: "fake_job", site: "other", language: "roman_urdu", maskedText: "Online job, ghar se kaam karein aur rozana Rs 2500 kamayein. Pehle Rs 600 security fee jama karwayein, phir kaam shuru." },
  { id: "seed-32", daysAgo: 6, category: "fake_prize", site: "sms", language: "en", maskedText: "You have won Rs 100,000 in the government relief program. To claim, send your CNIC photo and the code sent to your phone to [PHONE_1]." },
  { id: "seed-33", daysAgo: 6, category: "family_emergency", site: "whatsapp", language: "urdu", maskedText: "امی، میرا فون خراب ہو گیا ہے، یہ میرا نیا نمبر ہے۔ فوری طور پر پچیس ہزار روپے اس اکاؤنٹ میں بھیج دیں: [ACCOUNT_1]۔ ابھی فون نہ کریں۔" },
  { id: "seed-34", daysAgo: 6, category: "account_blocked", site: "gmail", language: "en", maskedText: "Security notice: we detected a login from a new device. If this was not you, confirm your account and password at [link: secure-login-check.site/…]" },
  { id: "seed-35", daysAgo: 6, category: "other", site: "whatsapp", language: "en", maskedText: "Hello, I am calling from your network. Your number will be closed today unless you share the code we just sent. Please reply fast." },
  // last week (7..13 days ago)
  { id: "seed-36", daysAgo: 7, category: "fake_prize", site: "whatsapp", language: "roman_urdu", maskedText: "Aap ne Rs 50,000 ka inaam jeeta hai. Inaam lene ke liye processing fee Rs 1,500 is account mein jama karwayein: [ACCOUNT_1]" },
  { id: "seed-37", daysAgo: 7, category: "family_emergency", site: "sms", language: "en", maskedText: "Abu, I am in trouble and can't talk. Please send Rs 30,000 to this account right now: [ACCOUNT_1]. Don't tell anyone, I'll explain." },
  { id: "seed-38", daysAgo: 8, category: "account_blocked", site: "sms", language: "en", maskedText: "Your mobile account is under review and will be blocked tonight. Call [PHONE_1] and share your PIN to keep it active." },
  { id: "seed-39", daysAgo: 8, category: "fake_job", site: "gmail", language: "en", maskedText: "Congratulations, you are selected for a remote data entry job. Salary Rs 80,000 per month. Pay a training fee of Rs 3,000 to confirm your seat." },
  { id: "seed-40", daysAgo: 8, category: "courier_fee", site: "whatsapp", language: "en", maskedText: "Courier update: your parcel is waiting at the warehouse. Pay Rs 250 to confirm your address or it will be destroyed: [link: parcel-confirm-pk.xyz/…]" },
  { id: "seed-41", daysAgo: 9, category: "fake_prize", site: "sms", language: "en", maskedText: "Your number has been selected for a free laptop scheme. Send your CNIC and the OTP to [PHONE_1] to register before tonight." },
  { id: "seed-42", daysAgo: 9, category: "investment", site: "whatsapp", language: "roman_urdu", maskedText: "Sirf Rs 20,000 lagayein aur ek mahine mein double payein. Guaranteed munafa, koi risk nahi. Aaj hi join karein, sirf 5 seats baqi." },
  { id: "seed-43", daysAgo: 10, category: "account_blocked", site: "whatsapp", language: "urdu", maskedText: "آپ کا بینک اکاؤنٹ عارضی طور پر بند کر دیا گیا ہے۔ اسے کھولنے کے لیے اپنا پن کوڈ اور شناختی کارڈ نمبر اس نمبر پر بھیجیں: [PHONE_1]" },
  { id: "seed-44", daysAgo: 10, category: "family_emergency", site: "whatsapp", language: "roman_urdu", maskedText: "Ammi main [PERSON_1] hoon, ye mera naya number hai. Mujhe foran Rs 25,000 chahiye, is account mein bhej dein: [ACCOUNT_1]. Abhi call na karein." },
  { id: "seed-45", daysAgo: 11, category: "fake_job", site: "web", language: "en", maskedText: "Work from home opportunity: earn up to Rs 50,000 a week typing short reviews. Register now with a Rs 1,000 starter fee at [link: easy-earn-jobs.online/…]" },
  { id: "seed-46", daysAgo: 11, category: "phishing_link", site: "sms", language: "en", maskedText: "Your electricity bill is overdue and power will be cut tonight. Pay now to avoid disconnection: [link: bill-pay-urgent.top/…]" },
  { id: "seed-47", daysAgo: 12, category: "fake_prize", site: "gmail", language: "en", maskedText: "Congratulations! Your email address won a big prize in an international lottery. Send a processing fee and your bank details to claim your winnings." },
  { id: "seed-48", daysAgo: 12, category: "fake_job", site: "whatsapp", language: "urdu", maskedText: "گھر بیٹھے روزانہ دو ہزار روپے کمائیں۔ رجسٹریشن فیس صرف پانچ سو روپے۔ ابھی اس نمبر پر رابطہ کریں: [PHONE_1]" },
  { id: "seed-49", daysAgo: 12, category: "fake_payment", site: "whatsapp", language: "roman_urdu", maskedText: "Bhai maine aap ko Rs 15,000 bhej diye hain, screenshot dekh lein. Galti se zyada chale gaye, Rs 5,000 wapas is number par bhej dein: [PHONE_1]" },
  { id: "seed-50", daysAgo: 13, category: "family_emergency", site: "gmail", language: "en", maskedText: "Dear uncle, this is [PERSON_1]. I am stuck abroad and my wallet was stolen. Please transfer Rs 60,000 to [IBAN_1] today. I will pay you back." },
  { id: "seed-51", daysAgo: 13, category: "account_blocked", site: "sms", language: "other", maskedText: "Votre compte sera bloque aujourd'hui. Confirmez vos informations ici: [link: compte-verif.top/…] (your account will be blocked today)" },
  { id: "seed-52", daysAgo: 13, category: "courier_fee", site: "sms", language: "en", maskedText: "Your parcel could not be delivered due to an incomplete address. Update it and pay Rs 180 redelivery fee: [link: redeliver-now.site/…]" },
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
  const names = residualNameRisk(d.maskedText);
  if (names.length) problems.push(`${id}: possible unmasked names: ${names.join(", ")}`);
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
  // --from=13 emits only seed-13 and later (insert new seeds without rewriting the existing ones).
  const fromArg = args.find((a) => a.startsWith("--from="));
  const from = fromArg ? Number(fromArg.slice(7)) : 1;
  const value = (v: string | boolean) => (typeof v === "boolean" ? { booleanValue: v } : { stringValue: v });
  const out = docs
    .map((d, i) => ({ d, i }))
    .filter(({ i }) => Number(SEEDS[i].id.slice(5)) >= from)
    .map(({ d, i }) => ({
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
