# Feature: Report flow (Tier 2)

Surfaces: web `/check` slip ("Report this scam"), `/check/explain` ("Share with ScamShield"), `/community` ("Report a scam"), extension warning card ("Report") on WhatsApp Web and Gmail. Design: report buttons in `02-scan.html`, `03-explain.html`, `04-chat.html`, `07-community.html`; masked/PII visual language from `03-explain.html` (`.pii`, `.mask`, `.box.local`, `.box.cloud`). Firestore contract: `firestore.rules` `match /reports/{id}`.

## 1. User story
As someone who just got a fake BISP message, I want to share it so others are warned, but only after I've seen exactly what will be shared, with names, numbers and account details already hidden on my laptop, and with nothing that says who I am.

## 2. Flow and UI states
1. User taps a report button on a `scam` or `suspicious` text result. (Not offered on `safe` results or on screenshots.) "Report a scam" on `/community` goes to `/check?report=1`: the user checks the message first, then the slip opens the preview automatically.
2. **Preview** (sheet on web, inline expansion of the card in the extension). Masking runs locally: `maskText(text, names)` (core; adds locally detected names to the ones passed) with `names` from the stage-1 `CheckOutput.names` plus any words the user hides.
3. User confirms → write to Firestore → **Success**.

| State | Copy (exact) |
|---|---|
| Sharing turned off (setting `shareReports === false`) | "Sharing reports is turned off." Body "You can turn it on in Privacy settings. Nothing has been shared." Buttons "Open privacy settings", "Close". |
| Preview | Title "Check what will be shared". Caption with cloud icon: "This is all that will be shared". Masked text in a `.box.cloud`. Legend "Blue boxes hide names, numbers and accounts. Links keep only the website name." |
| Preview, details | Read-only rows: "Kind of scam: {`CATEGORY_LABEL[category]`}" (core `labels.ts`, see `check-message.md`), "Where you got it:" chip choice (web only, see below), "Language: {English / Roman Urdu / Urdu / Other}". Line in `--ink-3`: "Your name, number and account are never included. Nobody can see who reported it." |
| Hide a word | Field label "Anything else to hide?", placeholder "Type a name or word", button "Hide it". Re-runs `maskText(text, [...names, word])`; the word becomes a `[PERSON_n]` box. |
| Too long | Masked text > 500 chars: shown cut with "…" and the line "Long messages are shortened to the first part." |
| Still has a number | Client guard (same test as the rules: 7+ digits after removing spaces, dots and dashes, or an email address): "This still has a long number in it. Type it into “Anything else to hide?” first." Confirm disabled. |
| Confirm buttons | Primary "Share this report", ghost "Don't share". |
| Sending | Button label "Sharing…" (disabled), `aria-busy="true"`. |
| Success | Title "Thank you. Your report is shared." Body "It will appear on Scams this week with the details hidden." Buttons "See scams this week" (web only) and "Done". |
| Already shared | Same masked text reported before: "You've already shared this one. Thank you." |
| Offline | `navigator.onLine === false`: "You're offline. Connect to the internet to share this report." Confirm disabled; preview stays. |
| Permission denied | Firestore `permission-denied` (rules rejected it): "We couldn't share this because it may still contain private details. Hide any names or numbers and try again." |
| Not signed in | Anonymous sign-in failed (`ready` resolved without a user): "We couldn't connect to ScamShield right now. Try again in a minute." Button "Try again". |
| Error (other) | "Something went wrong while sharing. Nothing was shared. Try again." Button "Try again". |
| Community turned off | Remote Config `community_enabled === false`: report buttons are hidden everywhere (no writes while the board is off). |

"Where you got it" (web only; the extension sets it automatically): chips "WhatsApp" → `whatsapp`, "SMS" → `sms`, "Email" → `gmail`, "A website" → `web`, "Somewhere else" → `other`. Default: none selected; confirm stays disabled until one is chosen.

## 3. UI spec
- Web: right-side sheet on desktop (`<dialog>` styled as a 480px panel docked right, `--surface`, 1px `--line`, radius 14px on the left corners), full-screen sheet at 375px. Order: title, cloud caption, masked `.box.cloud`, legend, detail rows, hide-a-word field, privacy line, buttons.
- Masked rendering (labels from core `placeholderLabel()`): `[PERSON_1]` → `<span class="mask">Person 1</span>`, `[PHONE_1]` → "Phone 1", `[ACCOUNT_1]` → "Account 1", `[CNIC_1]` → "CNIC 1", `[CARD_1]` → "Card 1", `[EMAIL_1]` → "Email 1", `[IBAN_1]` → "IBAN 1", `[link: x/…]` → `<span class="mask">Link: x</span>`. One shared renderer `MaskedText` in `apps/web/src/components/MaskedText.tsx` (also used by community and history).
- Extension: the warning card grows downward inside its shadow root (same tokens), max height 360px with internal scroll; buttons stay visible.
- 1280px: sheet 480px wide. 375px: full width, 16px gutters, buttons stacked full-width.
- A11y: dialog `aria-labelledby` = title; focus starts on the title; Tab order follows reading order; Esc = "Don't share"; success and error copy announced via `aria-live="polite"`; mask chips have `aria-label` "hidden name", "hidden phone number", "hidden account number", etc.
- Reduced motion: sheet appears without slide-in.

## 4. Data and API contracts
Firestore document `reports/{autoId}` (keys must be exactly these, per rules `hasOnly`):
```ts
interface ReportDoc {
  category: Exclude<ScamCategory, "none">;   // "none" → "other"
  maskedText: string;                        // 1..500 chars; rules: no 7+ digit run after stripping [\s.-], no email address
  site: "whatsapp" | "gmail" | "sms" | "web" | "other";
  language: Language;                        // "en" | "roman_urdu" | "urdu" | "other"
  createdAt: FieldValue;                     // serverTimestamp(); rules require == request.time
  uid: string;                               // auth.currentUser.uid (anonymous)
}
```
Core helper (pure, `packages/core/src/report.ts`, exported from `index.ts`):
```ts
export interface ReportDraft { maskedText: string; truncated: boolean; hasLongNumber: boolean; map: Record<string, string>; category: Exclude<ScamCategory, "none">; language: Language }
export function buildReport(text: string, names: string[], result: CheckResult): ReportDraft;
```
`buildReport` calls `maskText(text, names)`, cuts to 500 chars at a word boundary not inside `[...]` (497 + "…"), sets `hasLongNumber = /\p{Nd}{7,}/u.test(maskedText.replace(/[\s.-]/g, "")) || EMAIL_RE.test(maskedText)` (mirrors `noLongDigitRun` / `noEmail` in `firestore.rules`), and throws `PrivacyViolation` if `containsPii(maskedText, map)`. `map` stays on the client and is never written.

Web (`apps/web/src/lib/reports.ts`): `submitReport(draft: ReportDraft, site: ReportDoc["site"]): Promise<string>` → awaits `ready`, then `addDoc(collection(db, "reports"), { category, maskedText, site, language, createdAt: serverTimestamp(), uid })`. Errors mapped by `FirebaseError.code`: `permission-denied`, `unavailable` (offline), `unauthenticated`.
- Duplicate guard: SHA-256 hex of `maskedText` kept in localStorage `scamshield.reported.v1` (JSON array, max 200). Also sets `HistoryRecord.reported = true` (see `history.md`).

Extension messages (content script → service worker → offscreen document; add to the `Request` union, `ResponseFor` and `parseRequest` guards in `apps/extension/src/lib/messages.ts`, with matching `offscreen:report-*` requests):
```ts
{ type: "report:preview", id: string }              → { ok: true, maskedText: string, truncated: boolean, hasLongNumber: boolean, category, language }
{ type: "report:hide", id: string, word: string }   → same shape as preview
{ type: "report:submit", id: string }               → { ok: true } | { ok: false, code: "offline" | "permission-denied" | "unauthenticated" | "error" }
```
The offscreen document keeps the raw text and names for `id` in memory (a `Map`, cleared after 10 minutes or on submit) and is the only extension context where `buildReport` and `addDoc` run. `site` comes from the content script (`whatsapp` / `gmail`). Duplicate guard key in the extension: `chrome.storage.local["reported"]` (array of hashes, max 200).

## 5. Privacy notes
- Only `maskedText` plus enum/meta fields are written. No raw text, names, `map`, message id, sender, chat name or URL path.
- Masking happens on the device before the preview; what the user sees is byte-for-byte what is written.
- Three layers stop leaks: `containsPii` (throws), the client guard, and the Firestore rule `looksMasked` (7+ digits even when split by spaces, dots or dashes, and email addresses). Names can only be caught by `maskText` and the user's own "Anything else to hide?", so the preview matters.
- The anonymous `uid` is stored only because the rules require it; it is never shown on the board.
- Reporting is always an explicit tap; nothing is reported automatically.

## 6. Acceptance criteria
1. Report buttons appear only on `scam`/`suspicious` text results and are hidden when `community_enabled` is false.
2. The preview shows masked text with mask chips; for fixture `s04` with names `["Bilal"]`, no `pii` value is visible.
3. "Anything else to hide?" masks the typed word in the preview immediately.
4. A draft with 7+ digits (even split like `0321 000 0917`) or an email address cannot be submitted (button disabled, copy shown).
5. Confirming writes exactly one `reports` doc with the six allowed keys; `createdAt` is a server timestamp.
6. Reporting the same message twice shows "You've already shared this one. Thank you." and writes nothing.
7. Offline, permission-denied, sign-in failure and sharing-off states show their exact copy and write nothing.
8. The extension card's Report flow produces a doc with `site: "whatsapp"` (or `"gmail"`).

## 7. Test cases
- **Privacy (unit):** for every fixture with a `pii` array (`s04`, `s05`, `s12`, `s13`, `s15`), `buildReport(text, names, result)` with `names` = the non-numeric `pii` entries → `maskedText` contains none of the `pii` values (space/dash-insensitive) and `hasLongNumber === false`.
- **Privacy (rules, emulator or live as in Phase 0):** `maskedText: "send to 03000000771"` is rejected; `"call 0321 0000917"` (spaced) is rejected; `"mail me at a@b.co"` is rejected; `language: "klingon"` is rejected; an extra key `name` is rejected; a client-set `createdAt` is rejected; the `s04` draft is accepted.
- **Category mapping:** result with `category: "none"` → draft `category: "other"`.
- **Truncation:** 900-char message → `maskedText.length <= 500`, ends with "…", `truncated: true`, never ends inside a placeholder.
- **Hide a word:** fixture `s07` with word "YES" → preview contains `[PERSON_1]` where "YES" was.
- **Duplicate:** submit `s06` twice → `addDoc` spy called once.
- **Manual:** screenshots `report-preview.png`, `report-success.png`, `report-offline.png` in `docs/screenshots/`.

## 8. Status
Core done 2026-11-29 (`packages/core/src/report.ts`, tests `test/report.test.ts`): `buildReport(text, names, result)` returns `ReportDraft`, `toReportFields(draft, site)` (fields for `addDoc`, or a typed refusal `empty | has_long_number | too_long | bad_site | bad_category | bad_language`), `reportProblem`, `validateReportDoc` (for the seed script), `REPORT_DOC_KEYS`. In `labels.ts`: `placeholderLabel`, `splitMasked` (parts for `MaskedText`, with aria labels), `PLACEHOLDER_ARIA`, `LANGUAGE_LABEL`. `maskText` now always masks words the caller passes (even common words like "YES"). Extension UI not started.
Web done 2026-11-29 (web-builder):
- `apps/web/src/lib/reports.ts`: `makeDraft` (core `buildReport`; returns null when core refuses), `addHiddenWord`, duplicate guard (SHA-256 in localStorage `scamshield.reported.v1`, max 200), `submitReport(draft, site, writer)` (core `toReportFields`, then `addDoc(collection(db,"reports"), {...fields, uid, createdAt: serverTimestamp()})` via a lazily loaded `firestoreWriter()`; 20 s timeout because Firestore queues writes offline), error mapping by `FirebaseError.code`, `markHistoryReported(historyId)` (sets `HistoryRecord.reported`). Tests: `src/lib/reports.test.ts` (s04 masked, "YES" hidden, exact keys, s06 duplicate writes once, long number/offline/signed-out write nothing, permission-denied not remembered, timeout).
- `apps/web/src/components/ReportSheet.tsx` + `report-sheet.css`: right-docked 480px `<dialog>`, full screen at phone width with stacked buttons; all copy from §2 (sharing off, preview, details, hide a word, too long, long number, sending, success, already shared, offline, permission denied, not signed in, other error) plus a refusal line when core can't produce a safe copy ("We couldn't prepare a safe copy of this message, so it can't be shared. Nothing has been shared."). Focus starts on the title, Esc = "Don't share", status in `aria-live`. Reduced motion: no slide.
- Buttons: `/check` slip "Report this scam" (scam/suspicious only, hidden after "It's not a scam" and when `community_enabled` is false); `/check/explain` "Share with ScamShield" under "Report it" (non-safe second opinions; category from the second opinion). `/check?report=1` opens the preview after the next check finishes (hint under the label while it waits).
- `MaskedText` now uses core `splitMasked`: chips for every placeholder incl. "Link: x", screen readers hear "Person 1, hidden name"; chips never wrap mid-label.
- Verified live 2026-11-29 in the dev browser: s04 via `/check?report=1` → preview with no PII, "Ammi" hidden as Person 2, WhatsApp → doc `reports/…` with exactly category/maskedText/site/language/uid/createdAt (server timestamp), shown on `/community` under Family emergency, history entry `reported: true`; second share → "You've already shared this one. Thank you." and no write; offline and sharing-off states. Test doc deleted afterwards.
- Screenshots: `report-preview.png`, `report-preview-mobile-390.png`, `report-offline.png`, `report-success.png`, `report-sharing-off.png`.
Extension done 2026-11-29 (extension-builder):
- Card "Report" opens an inline panel in the card's shadow root (max 360px, the masked text scrolls, the buttons stay visible): all §2 copy (preview, details with "Where you got it" set from the site, hide a word, too long, long number, sending, success, already shared, offline, permission denied, not signed in, other error, sharing off with "You can turn it on in the ScamShield popup. Nothing has been shared.", plus the web's refusal line). Focus starts on the title; Esc = "Don't share"; status in `aria-live`; mask chips via core `splitMasked` with aria labels. Keys typed in "Anything else to hide?" are stopped at the shadow root so WhatsApp / Gmail shortcuts don't fire. "Report it" under "Why…" also has "Share a masked copy with ScamShield".
- Files: `apps/extension/src/content/{card,cardStyles,reportFlow}.ts` (shared by both controllers), `src/offscreen/reports.ts` (`addDoc` with exactly category/maskedText/site/language/uid/createdAt=serverTimestamp(), 20 s timeout, error mapping), `src/offscreen/handler.ts` (`offscreen:report-preview` / `offscreen:report-submit`: core `buildReport` with the on-device names held in the offscreen document + hidden words kept 10 min, `toReportFields` before any write, SHA-256 of the masked text), `src/background/handler.ts` (`report:preview|hide|submit`; refuses when `settings.shareReports` is false or Remote Config `community_enabled` is false; duplicate guard `chrome.storage.local["reported"]`, max 200), `src/lib/messages.ts` (types + guards), popup toggle "Share masked reports".
- Deviation: failures come back as `{ ok: false, error }` (the extension's Failure shape), not `{ ok: false, code }`.
- Verified live 2026-11-29 on the WhatsApp mock with real Gemini Nano: s04 → preview with "Bilal", both numbers and the account masked; "Ammi" hidden as Person 2; "Share this report" wrote one `reports` doc through the deployed rules with exactly the six keys and `site: "whatsapp"`; a second share showed "You've already shared this one. Thank you." and wrote nothing. Test docs deleted with the Firebase MCP.
- Tests: `apps/extension/test/report.test.ts` (s04 no PII, exact keys, duplicate, hide a word, offline / unknown / safe write nothing, writer errors, SW gates and hash list, panel copy, community off hides buttons, controller flow, keys don't leak to the page).
- Screenshots: `docs/screenshots/ext-report-preview.png`, `ext-report-success.png`, `ext-report-already.png`.
- Needs human: try the hide field on real WhatsApp Web / Gmail (their capture-phase key handlers can't be stopped from a shadow root). Known: permission-denied state verified only by unit test (the client guard stops such drafts before the write).
Notes: depends on `check-message.md` (names from stage 1, `labels.ts`) and `community-board.md` (where reports show up). Rules already enforce the `language` enum and the spaced-digit/email checks.
