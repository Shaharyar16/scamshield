# Feature: Scams this week, community board (Tier 2)

Route: `/community` (nav "Scams this week"). Design: `docs/design/07-community.html`. Data: Firestore `reports` written by `report-flow.md`. Gated by Remote Config `community_enabled` (`remote-config.md`).

## 1. User story
As a son or daughter, I want to open one page that shows which scams are going around right now, with real (masked) examples, so I can show my parents what to watch for, without anyone's name or number on it.

## 2. Flow and UI states
On mount, subscribe to the last 14 days of reports (live, so a newly shared report appears without reload), aggregate on the client, render. Filter chips re-aggregate in memory.

| State | Copy (exact) |
|---|---|
| Header (always) | H1 "Scams going around this week". Sub "Shared by ScamShield users with names, numbers and accounts masked. Show this to your parents." |
| Loading | Skeleton table, 5 rows; aside cards show skeleton bars. `aria-busy="true"`. |
| Results | Table (Scam / What it looks like / Reports / This week) + aside "Where they arrive" + "Got one we haven't seen?" card. |
| Seed footnote | If any doc has `seed: true`: "Includes {n} example reports added by the ScamShield team to show how the board works." under the table, `--ink-3` 13px. |
| Empty (no reports in 14 days) | "No scams reported in the last two weeks. That's good news, but stay careful." Button "Report a scam". |
| Filter empty | "No reports from {WhatsApp / SMS / email / Roman Urdu messages} in the last two weeks." Button "Show all". |
| Offline, data loaded earlier | Amber-wash banner: "You're offline. Showing the reports we loaded earlier." |
| Offline, nothing loaded | "You're offline. The scams board needs the internet. Checking messages still works on this laptop." Button "Check a message". |
| Error / permission denied | "We couldn't load the scams board. Try again in a minute." Button "Try again". |
| Turned off by Remote Config | Nav item hidden. Direct visit: "The scams board is turned off for now. Checking messages still works." Button "Check a message". |

Filter chips (single select): "All", "WhatsApp" (`site == "whatsapp"`), "SMS" (`sms`), "Email" (`gmail`), "Roman Urdu" (`language == "roman_urdu"`).

Aside card 2 copy (design, with "links" changed because `redact` keeps the website name as evidence): H3 "Got one we haven't seen?", body "Share it and ScamShield hides names, numbers and accounts on your laptop first. Your own name and number are never included." (was "Nobody can see who reported it.", changed for QA2W-P2-20: reports carry an anonymous uid.) Button "Report a scam" → `/check?report=1`. The card stays visible even when the user's `shareReports` setting is off; the report flow then shows its "Sharing reports is turned off" state.

## 3. UI spec
Match `07-community.html`: `main` grid `1fr 340px`, gap 56px, padding `36px 96px` at 1440.
- Table rows: `td.kind` (Bitter 17px label + 13px subtitle), `td.ex` (masked example in quotes, rendered with `MaskedText` / `placeholderLabel()`, max 160 chars + "…"), `td.n` (Bitter 22px this-week count + small trend line), sparkline `svg.spark` 96×30.
- Trend line text: last week = 0 and this week > 0 → "new this week" (`.up` red); both ≥ 3 → "up 48%" / "down 9%" (rounded, `.up` red / `.down` green); otherwise "up from {n}" / "down from {n}" / "same as last week" (`--ink-3`). Never only colour: the words carry the meaning.
- Sparkline: 7 daily buckets (oldest → today), `points` x = i × 16, y = 26 − (count / max(1, rowMax)) × 22, `stroke-width: 2`, red for up/new, green for down, `--ink-3` for same.
- "Where they arrive": one row per site with count > 0, label ("WhatsApp", "SMS", "Email", "Websites", "Other"), bar width = count / topCount × 100%, percent with largest-remainder rounding so the column sums to 100% (ties go to the higher count, then to the order WhatsApp, SMS, Email, Websites, Other).
- 1280px: padding `32px 48px`, aside 300px. Below 1024px: aside moves under the table. 375px: the table becomes a list of blocks (label + subtitle, example, then "{n} reports, up from 1" with the sparkline on the right); chips scroll horizontally inside their row; 16px gutters, no page-level horizontal scroll.
- A11y: real `<table>` with a visually hidden `<caption>` "Scams reported in the last 7 days"; `th scope="col"`; sparkline `role="img"` with `aria-label="Reports per day this week: 0, 1, 0, 2, 0, 0, 1"`; chips are a `role="radiogroup"`; offline banner is `role="status"`.
- Reduced motion: no animated bar growth or sparkline drawing.

## 4. Data and API contracts
**Query** (`apps/web/src/lib/community.ts`):
```ts
const since = Timestamp.fromMillis(Date.now() - 14 * 86_400_000);
const q = query(collection(db, "reports"), where("createdAt", ">=", since), orderBy("createdAt", "desc"), limit(500));
onSnapshot(q, { includeMetadataChanges: true }, (snap) => { /* map docs → ReportLite; snap.metadata.fromCache drives the offline banner */ }, onError);
```
Range filter and `orderBy` on the same single field use Firestore's automatic single-field index: **no composite index needed**, `firestore.indexes.json` stays empty. Site/language filters are applied client-side. (If server-side site filtering is ever added, it needs a composite index `reports: site ASC, createdAt DESC`.) Read cost: ≤ 500 docs per visit, fine on the free tier.

**Aggregation** (pure, `packages/core/src/community.ts`, unit-tested):
```ts
export interface ReportLite { category: Exclude<ScamCategory, "none">; maskedText: string; site: "whatsapp"|"gmail"|"sms"|"web"|"other"; language: Language; createdAtMs: number; seed?: boolean }
export interface CommunityRow { category: ReportLite["category"]; thisWeek: number; lastWeek: number; trend: "up"|"down"|"same"|"new"; trendText: string; daily: number[]; example: string }
export interface CommunitySummary { rows: CommunityRow[]; sites: { site: ReportLite["site"]; count: number; percent: number }[]; total: number; seedCount: number }
export function aggregateReports(reports: ReportLite[], now: number, tzOffsetMinutes = 0): CommunitySummary;
```
- This week = the last 7 local calendar days including today; last week = the 7 before. `daily[6]` = today.
- Rows: every category with ≥ 1 report in 14 days, sorted by `thisWeek` desc, then `lastWeek` desc, then the order of `CATEGORIES`. `example` = newest this-week `maskedText` (else newest last-week).
- `sites` counts all 14 days of the (filtered) reports.
- Board labels/subtitles: add `COMMUNITY_LABEL: Record<Exclude<ScamCategory,"none">, { title: string; subtitle: string }>` to core `labels.ts` (next to `CATEGORY_LABEL` from `check-message.md`; the board uses the shorter design titles): fake_prize "Fake prize draw" / "Asks for CNIC and a code"; account_blocked "Account blocked" / "Fake link, asks for PIN"; family_emergency "Family emergency" / "New number, urgent money"; courier_fee "Courier fee" / "Pay to release a parcel"; fake_job "Fake job offer" / "Asks for a joining fee"; fake_payment "Fake payment proof" / "A screenshot instead of money"; investment "Too-good investment" / "Promises guaranteed profit"; phishing_link "Fake login link" / "Steals passwords and card details"; other "Other scams" / "Doesn't fit a known pattern".

**Seed script** `scripts/seed-reports.ts` (run with `node --experimental-strip-types scripts/seed-reports.ts <mode>`):
- `--emit`: validates the seeds and prints Firestore-ready JSON (`createdAt` = now − `daysAgo` days − a fixed hour offset). The orchestrator inserts them with the Firebase MCP tool `firestore_add_document` (admin credentials from the CLI login, so backdated `createdAt` is allowed). Default mode.
- `--admin`: writes with `firebase-admin` + Application Default Credentials (doc ids `seed-01`…`seed-12`, `set()` so re-runs overwrite). If ADC isn't set up, log "Needs human" and use `--emit`.
- `--clear`: deletes docs where `seed == true`.
- Every seed doc has the six rule keys plus `seed: true`, `uid: "seed"` (the contract noted in `firestore.rules`). Validation before writing mirrors the rules: keys, category/site/language enums, 1..500 chars, no 7+ digits after stripping spaces, dots and dashes, no email address, and none of the fixture `pii` strings.

| id | daysAgo | category | site | language | maskedText |
|---|---|---|---|---|---|
| seed-01 | 0 | fake_prize | whatsapp | roman_urdu | Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai. Inaam lene ke liye CNIC number aur 6-digit code reply karein. [link: bisp-inaam.site/…] |
| seed-02 | 1 | fake_prize | sms | en | Congratulations! Your number has won Rs 50,000 in the BISP lucky draw. Send your CNIC and the code we just sent to [PHONE_1] before 6 PM. |
| seed-03 | 3 | fake_prize | whatsapp | en | Ehsaas program: Rs 25,000 has been approved for your family. Send your CNIC and the code you receive to [PHONE_1] today. |
| seed-04 | 0 | account_blocked | sms | en | Dear customer, your mobile wallet account will be BLOCKED in 2 hours. Update now: [link: wallet-verify-pk.top/…] and enter your 4-digit PIN. |
| seed-05 | 2 | account_blocked | whatsapp | roman_urdu | Aap ka wallet account band ho jayega. Verification ke liye 4-digit PIN aur CNIC is number par bhejein: [PHONE_1] |
| seed-06 | 1 | family_emergency | whatsapp | en | Ammi, it's me [PERSON_1]. My phone fell in water, this is my new number [PHONE_1]. Please send Rs 35,000 to [ACCOUNT_1] urgently. Don't call. |
| seed-07 | 4 | courier_fee | sms | en | Your parcel is held at customs. Pay Rs 1,450 within 24 hours to release it: [link: parcel-release-pk.online/…] |
| seed-08 | 5 | fake_job | whatsapp | roman_urdu | Part time job! Ghar baith kar Rs 2000 daily kamayein. Sirf joining fee Rs 700 jama karwa dein aur aaj hi shuru karein. |
| seed-09 | 9 | fake_prize | whatsapp | en | Customer care: You are the lucky winner of a new phone. Pay delivery charges Rs 2,500 and share the OTP sent to your number. |
| seed-10 | 8 | family_emergency | whatsapp | roman_urdu | Abbu main [PERSON_1], mera naya number hai ye. Accident ho gaya hai, foran Rs 40,000 bhej dein [PHONE_1]. Call mat karo. |
| seed-11 | 11 | family_emergency | gmail | en | Hi Mama, this is [PERSON_1] from a friend's phone. I need Rs 15,000 urgently for my fees, can you transfer to [IBAN_1]? Will explain later. |
| seed-12 | 12 | investment | web | en | Invest Rs 10,000 today and get guaranteed profit of 5% daily. Double your money in 20 days. Only 3 slots left. |

Expected aggregation at seeding time (All filter): fake_prize 3 this week / 1 last ("up from 1"), account_blocked 2 / 0 ("new this week"), family_emergency 1 / 2 ("down from 2"), courier_fee 1 / 0, fake_job 1 / 0, investment 0 / 1 ("down from 1"). Sites (14 days): WhatsApp 7 (59%), SMS 3 (25%), Email 1 (8%), Websites 1 (8%) = 100%.

## 5. Privacy notes
- The board only reads `reports`, which contain masked text by construction (`report-flow.md`). `uid` is never rendered and never queried.
- Seed data is invented, masked, marked `seed: true`, and disclosed on the page, so the board never presents made-up numbers as real users.
- No per-user data, no location, no device info is read or shown.
- Read rules are public (`allow read: if true`); that's intended because every field is already safe to show.

## 6. Acceptance criteria
1. With the 12 seeds, `/community` shows 6 rows in the order and with the counts/trend words listed above.
2. Each row has a masked example rendered with mask chips and a sparkline whose `aria-label` lists 7 daily counts.
3. "Where they arrive" percentages sum to exactly 100.
4. Each filter chip re-aggregates without a new network request; "Roman Urdu" shows only seed-01, 05, 08, 10.
5. A report submitted in another tab appears within a few seconds without reload.
6. The seed footnote appears whenever seed docs are present.
7. Offline and error states show their exact copy; `community_enabled = false` hides the nav item and shows the turned-off state on direct visit.
8. Layout matches 07-community.html at 1440px; no horizontal scroll at 1280px or 375px.

## 7. Test cases
- **Aggregation (unit):** feed the 12 seeds with `now` = seeding time → rows/trends/sites exactly as the "Expected aggregation" line.
- **Trend wording:** 5 this week vs 4 last → "up 25%"; 2 vs 2 → "same as last week"; 0 vs 3 → "down from 3" and a green line; 4 vs 0 → "new this week".
- **Week boundary:** a report at 23:59 local time 7 days ago counts as last week; `tzOffsetMinutes = 300` (PKT) shifts the boundary correctly.
- **Privacy (unit, seed validation):** run the seed validator on all 12 seeds → passes; then inject a seed containing `0321 0000917` (fixture `s04` pii) → validator throws; inject `"03000000771"` or `"0110 2233 4455"` → fails the 7-digit rule.
- **Privacy (render):** with seeds plus one live test report, the rendered DOM of `/community` contains neither the reporter's `uid` nor any fixture `pii` string.
- **Manual:** screenshots `community-results.png`, `community-filter-roman-urdu.png`, `community-empty.png`, `community-offline.png`, `community-mobile.png`.

## 8. Status
Core done 2026-11-29 (`packages/core/src/community.ts`, tests in `test/report.test.ts`; the 12 seeds aggregate exactly as section 4 says): `aggregateReports`, `trendFor`, `sitePercents`, `sparklinePoints`, types `ReportLite`, `CommunityRow`, `CommunitySummary`. `tzOffsetMinutes` = minutes AHEAD of UTC (PKT 300 = `-new Date().getTimezoneOffset()`). `COMMUNITY_LABEL` and `SITE_LABEL` are in `labels.ts`; `validateReportDoc(doc, { extraKeys: ["seed"], forbidden: piiList })` is used by `scripts/seed-reports.ts` (default: JSON array with ISO `createdAt`; `--firestore`: Firebase MCP-ready docs with `createdAt` as `timestampValue`, use this to insert; `--check`: validate only + board preview). Map Firestore docs with core `reportLiteFrom(data, createdAtMs)`, which tolerates the extra `seed`/`uid` fields. Page not started.
Notes: needs `COMMUNITY_LABEL` in core `labels.ts` and the shared `MaskedText` component (history/report flow). Seed via `--emit` + Firebase MCP unless ADC is available.

**Web page done 2026-11-29 (web-builder):** `apps/web/src/pages/CommunityPage.tsx`, `pages/community/{CommunityBoard.tsx, useCommunityReports.ts, ChipGroup.tsx, Sparkline.tsx, community.css, chips.css}`, pure helpers in `apps/web/src/lib/community.ts` (+ `community.test.ts`: seed aggregation, filters, fallback, dates, static-render checks of every state's copy, no uid / fixture PII in the DOM).
- Live `onSnapshot` on the 14-day window (limit 500, `includeMetadataChanges`). When the server says the window holds < 5 reports, a second listener loads the latest 50 and the page switches to H1 "Scams people have reported" + "Most recent reports" with the day each was shared; seed rows there say "Example report from the ScamShield team".
- Verified in Chrome against live Firestore: 6 rows in spec order with spec trend words, sites 59/25/8/8, seed footnote, Roman Urdu chip = 4 reports, chips are a radiogroup with arrow keys, no horizontal scroll at 1440/1280/390/375. Screenshots: `community-1440.png`, `community-mobile-390.png`, `community-loading.png`.
- Dev only: `/community?preview=loading|error|offline|empty|off|offline-banner` forces a state.
- Deviations: trend/seed text uses `--ink-2` instead of `--ink-3` (AA contrast at 12.5–13px). Sparkline uses core `sparklinePoints` (2px padding) rather than the x = i×16 formula.
- Remaining: `community_enabled` gate reads `getConfig().communityEnabled` defensively, but `AppConfig` has no such field yet (Remote Config task must add it, and hide the nav item in `layout/TopBar` when false). Not yet screenshotted: filter-empty, offline, empty (all covered by render tests). Firestore chunk is ~464 kB (lazy, only on /community).

> **Orchestrator note (2026-11-29):** 12 seed reports inserted into `reports` (ids `seed-01`…`seed-12`) via the Firebase MCP from `scripts/seed-reports.ts --firestore`. Judging may happen weeks after Dec 1, when seeds fall out of the 14-day window. Requirement: if the 14-day window holds fewer than 5 reports, the board must still show the latest reports (query ordered by `createdAt desc`, `limit 50`) under an honest heading such as "Most recent reports" with their dates, instead of an empty board. Re-seed with `--now=<ISO>` before recording the demo if needed.

**Seeds extended 2026-11-29 (QA1-P2-17):** `scripts/seed-reports.ts` now has 52 invented, masked seeds (seed-13..seed-52 added, spread over 14 days, all 9 categories, all 5 sites, English, Roman Urdu, Urdu script and one other language). Validation now also requires `residualNameRisk(maskedText) == []`; `--firestore --from=13` emits only the new ids. Inserted via the Firebase MCP. Live board: 9 rows (fake prize 9, up 125%; account blocked 6, up 100%; family emergency 3, down 40%; fake job 3, same as last week; courier fee 3, up from 2; fake login link 3, up from 1; fake payment 2, up from 1; investment 1, down from 2; other 1, new this week), sites 46/31/13/8/2, footnote "Includes 52 example reports…". Rows with 0 reports this week are hidden. Message cells use `dir="auto"` so Urdu-script examples read right to left. Re-seed with `--now=<ISO>` before recording if the window has moved.
- Visual QA 2026-11-29: at ≤ 640px the source chips wrap like /history instead of scrolling sideways (no source hidden off-screen); the offline state no longer repeats "You're offline" in the body. Sparkline uses a 3-day moving average (`smoothDaily`) so a quiet week reads as a trend, not noise.
- QA round 2 (2026-11-29): **QA2W-P2-20 fixed on /community.** The aside copy no longer says "Nobody can see who reported it" (reports carry an anonymous uid, accepted in QA1-P2-23). It now says "Your own name and number are never included." The report sheet, /privacy and the extension card still use the old line; they have other owners.
