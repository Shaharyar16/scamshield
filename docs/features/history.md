# Feature: History (Tier 2)

Route: `/history`. No design file: compose from `07-community.html` (filter chips, table rows), `02-scan.html` (mini stamps, source tags) and `base.css`. Related: `under-the-hood.md` (shares the IndexedDB database), `privacy-settings.md`.

## 1. User story
As a worried parent, I want to look back at messages I checked last week ("was that BISP one a scam or not?") and see what ScamShield said, knowing this list lives only on my laptop and that I can wipe it with one button.

## 2. Flow and UI states
Nav item "History" (top bar). Every finished check on `/check` (text or screenshot) and every second opinion adds or updates a record. Extension checks appear too when the extension bridge is available (see §4, optional).

| State | Copy (exact) |
|---|---|
| Header (always) | H1 "Your past checks". Sub "Saved only on this laptop. Nothing here is sent anywhere." |
| Loading | 3 skeleton rows (no text), `aria-busy="true"` on the list. |
| Empty (no records at all) | Title "No checks yet". Body "Messages you check here, and warnings from the ScamShield extension, will show up here. They stay on this laptop." Button "Check a message". |
| Results | Filter chips + search + list rows (see §3). Count line "{n} checks" / "1 check". |
| Filtered empty | "No checks match these filters." Button "Clear filters". |
| Search empty | "Nothing matches “{query}”. Names and numbers are hidden in your history, so try a word from the message instead." |
| Row expanded | Red-flag reasons (numbered), "What to do" advice, second-opinion title if one was fetched, provenance tag + latency, "Delete this check". |
| Delete all, confirm dialog | Title "Delete all {n} checks?" Body "This removes your history from this laptop. It can't be undone." Buttons "Delete all checks" (primary, red text on ghost) and "Keep them". |
| After delete all | Polite live region: "Your history was deleted." then the Empty state. |
| Storage unavailable | `indexedDB.open` fails (some private windows): "History can't be saved in this browser window. Checks still work, they just won't be remembered." No list, no delete button. |
| Extension history unavailable | Only when the bridge was expected but failed: small note under the header "Checks from the extension aren't shown because it isn't installed or isn't responding." |
| Offline | No special state; history is fully local. |

Filters (single-select chip groups, combined with AND):
- Verdict: "All", "Scam", "Check first" (`suspicious`), "Looks safe".
- Where checked: "Any", "This laptop" (`on-device`), "Cloud, masked" (`cloud`), "Quick look" (`rules`).
- Site: "Anywhere", "This website" (`web`), "WhatsApp" (`whatsapp`), "Gmail" (`gmail`).
- Search box: label "Search your checks", placeholder "Search", matches case-insensitively against `preview`, category label and `flagReasons`.

Filter state is kept in the URL (`/history?verdict=scam&source=on-device&site=whatsapp&q=bisp`) so the back button works.

## 3. UI spec
- Page: `max-width: 1080px; padding: 36px 96px` at 1440; `36px 48px` at 1280; `24px 16px` at 375.
- Filter chips use `.chip` / `.chip.on` from 07-community.html, grouped with a small `--ink-3` label above each group ("Verdict", "Where checked", "Site"). On 375px each group scrolls horizontally inside its own row (`overflow-x: auto`), never the page.
- Row (button that toggles expansion, `aria-expanded`): grid `96px 1fr auto` at ≥ 768px. Col 1: `.stamp.mini` (red "Scam", amber "Check first", green "Looks safe"; rotation kept). Col 2: category label `CATEGORY_LABEL[category]` from core `labels.ts` in Bitter 17px 700 (e.g. "Fake prize message"; "Ordinary message" for `none`), masked preview in `--ink-2` 14.5px clamped to 2 lines, rendered with the shared `MaskedText` component (placeholders as `.mask` chips via `placeholderLabel()`: "Person 1", "Phone 1", "Link: bisp-inaam.site"). Col 3: time ("Today, 10:42", "Yesterday, 18:05", "12 Nov"), site name, `.tag.local` "Checked on this laptop" / `.tag.cloud` "Cloud, masked" / plain `--ink-3` "Quick look". Rows separated by 1px `--line`, no cards, no shadows.
- At 375px the row stacks: stamp + category on one line, preview, then meta line.
- "Delete all checks" is a `.btn.ghost.sm` at the top right of the list header; disabled when the list is empty.
- Dialog: native `<dialog>` with `aria-labelledby`, focus moves to "Keep them" (the safe choice), Esc closes, focus returns to the trigger.
- A11y: list is a `<ul>`; each row's accessible name is "Scam. Fake prize message. Today 10:42, WhatsApp, checked on this laptop."; visible focus on rows, chips and dialog buttons; chip groups are `role="radiogroup"` with `aria-checked` chips.
- Reduced motion: row expand has no height animation under `prefers-reduced-motion: reduce`.

## 4. Data and API contracts
**IndexedDB** via `idb` (`apps/web/src/lib/db.ts`, the single owner of the database):
```ts
import { openDB, type DBSchema } from "idb";
export type Site = "web" | "whatsapp" | "gmail";
export interface HistoryRecord {
  id: string;                    // crypto.randomUUID()
  createdAt: number;             // Date.now()
  kind: "text" | "screenshot";
  surface: "web" | "extension";
  site: Site;
  preview: string;               // maskText(text, names).masked, cut to 200 chars at a word boundary (never inside "[...]"); screenshots: "Payment screenshot"
  verdict: Verdict; confidence: number; category: ScamCategory; language: Language;
  source: Source; latencyMs: number; stage: 0 | 1 | 2;
  flagReasons: string[];         // RedFlag.reason only. Quotes are NOT stored (they are raw substrings).
  advice: string;
  secondOpinionTitle?: string;   // SecondOpinion.title is already unmasked: store maskText(title, names).masked
  feedback?: "not_scam";
  reported?: boolean;
}
interface ScamShieldDB extends DBSchema {
  checks: { key: string; value: HistoryRecord; indexes: { "by-createdAt": number; "by-verdict": Verdict; "by-source": Source; "by-site": Site } };
  hood:   { key: string; value: HoodEntry; indexes: { "by-at": number } };   // see under-the-hood.md
}
export const dbPromise = openDB<ScamShieldDB>("scamshield", 1, { upgrade(db) {
  const c = db.createObjectStore("checks", { keyPath: "id" });
  c.createIndex("by-createdAt", "createdAt"); c.createIndex("by-verdict", "verdict");
  c.createIndex("by-source", "source"); c.createIndex("by-site", "site");
  db.createObjectStore("hood", { keyPath: "id" }).createIndex("by-at", "at");
}});
```
API (`apps/web/src/lib/history.ts`): `addCheck(r: Omit<HistoryRecord,"id"|"createdAt">): Promise<string>`, `updateCheck(id, patch: Partial<HistoryRecord>)`, `listChecks(): Promise<HistoryRecord[]>` (newest first via `by-createdAt`, filtering done in memory: at most 1000 rows), `deleteCheck(id)`, `deleteAllChecks()` (clears `checks` only), `toHistoryRecord(result: CheckResult, text: string, names: string[], site: Site, kind)`.
- Retention cap: after each `addCheck`, if more than 1000 records exist, delete the oldest.
- Category labels come from core `CATEGORY_LABEL` (`packages/core/src/labels.ts`, defined in `check-message.md`), shared with the extension.

**Extension bridge (optional, do after web history works):** manifest gains `"externally_connectable": { "matches": ["https://scamshield-drgth.web.app/*", "https://scamshield-drgth.firebaseapp.com/*", "http://localhost:5173/*"] }` and a fixed `key` so the unpacked extension ID is stable (`VITE_EXTENSION_ID` in `.env.example`). The extension keeps its own `HistoryRecord`s (same shape, `surface: "extension"`) in IndexedDB `scamshield-ext` in its service worker. Messages (web → extension, `chrome.runtime.sendMessage(EXTENSION_ID, msg)`):
- `{ type: "bridge:ping" }` → `{ ok: true, version: string }`
- `{ type: "history:list", limit: number }` → `{ ok: true, records: HistoryRecord[] }`
- `{ type: "history:clear" }` → `{ ok: true }`
The service worker accepts these only from `sender.origin` in the allowlist. The web merges both lists by `createdAt`. "Delete all" clears both (and says so: "This removes your history from this laptop, including the extension's.").

## 5. Privacy notes
- History never leaves the device: no Firestore, no Remote Config, no analytics. It is not tied to the anonymous uid.
- Even locally, records keep only the masked preview and the reasons, not the raw message or flag quotes, so a shared family laptop doesn't become an archive of private chats. Trade-off: searching for a person's name finds nothing (copy above explains this).
- Screenshots store no image data.
- The bridge never returns raw text (records are already masked) and refuses unknown origins.

## 6. Acceptance criteria
1. After checking fixture `s01` on `/check`, `/history` shows one row with a red "Scam" mini stamp, "Fake prize message", a masked preview and the correct source tag.
2. Each filter group narrows the list correctly and is reflected in the URL; reloading the URL restores the same filters.
3. Search matches preview text, category label and reasons, case-insensitively.
4. "Delete all checks" asks for confirmation; "Keep them" changes nothing; confirming empties the `checks` store and shows the Empty state.
5. Each row can be deleted individually from its expanded view.
6. No `HistoryRecord` in IndexedDB contains any `pii` value from the fixtures.
7. History loads and filters with the network off.
8. Empty, filtered-empty, loading and storage-unavailable states match the copy above; works at 1280px and 375px with keyboard only.

## 7. Test cases
- **Privacy (unit, fake-indexeddb or in-memory adapter):** run `toHistoryRecord` for fixtures `s04`, `s05`, `s12`, `s13`, `s15`, `n06`, `n08` with the fixture `pii` names passed as `names`; serialise each record with `JSON.stringify`; assert none contains any string in that fixture's `pii` array (compare with spaces/dashes removed, like `containsPii`).
- **Preview cut:** a 600-char message whose 195th–205th chars are inside `[PHONE_1]` → preview ends before the placeholder, never "[PHO".
- **Filters:** seed 6 records (s01 on-device/whatsapp, s03 cloud/web, n01 rules/web, u02 on-device/gmail, s06 on-device/web, n04 rules/whatsapp) → `verdict=scam` gives 3; `source=rules` gives 2; `site=whatsapp&verdict=safe` gives 1 (n04).
- **Search:** query "bisp" finds s01; query "Bilal" on s04 finds nothing and shows the search-empty copy.
- **Retention:** insert 1001 records → 1000 remain, the oldest is gone.
- **Manual:** screenshots `history-empty.png`, `history-list.png`, `history-filtered-empty.png`, `history-delete-confirm.png`, `history-mobile.png` in `docs/screenshots/`.

## 8. Status
Core helpers ready 2026-11-29: `truncateMasked(maskText(text, names).masked, 200)` for `preview` (word boundary, never inside a placeholder), `CATEGORY_LABEL` / `stampFor` in core `labels.ts`. Page not started.
Notes: `db.ts` is shared with under-the-hood; build it first. Extension bridge is optional and can ship later.

**Web page done 2026-11-29 (web-builder):** `apps/web/src/lib/db.ts` (single owner of IndexedDB `scamshield` v1: stores `checks` + `hood`, as §4), `lib/history.ts` (+ `history.test.ts`, 15 tests incl. the privacy, preview-cut, filter, search and 1001-record retention cases, run on an in-memory store), `pages/HistoryPage.tsx`, `pages/history/{HistoryRow.tsx, DeleteAllDialog.tsx, format.ts, history.css, demoData.ts}`. Chips reuse `pages/community/ChipGroup.tsx`.
- API: `saveCheck(entry)` (upsert, returns id, enforces 1000 cap, re-masks a preview that still fails `looksMaskedForUpload`), `listChecks(filter?)`, `updateCheck(id, patch)`, `deleteOne(id)`, `deleteAll()`, `toHistoryRecord(result, text, names, site, kind, { secondOpinion?, surface? })`, `subscribeHistory(fn)` (same tab + BroadcastChannel `scamshield-history`), `historyAvailable()`. Spec names `addCheck`, `deleteCheck`, `deleteAllChecks` are aliases. `toHistoryRecord` also masks reasons, advice and the second-opinion title with the check's names (reasons can quote names).
- Verified in Chrome: empty state, list, row expand, filters in the URL (`?verdict=scam&q=…`), search-empty copy, delete-all dialog (focus on "Keep them", Esc returns focus to the trigger, confirm empties the store, announces "Your history was deleted." and focuses the title), no horizontal scroll at 1440/1280/390/375. Screenshots: `history-empty.png`, `history-list.png`, `history-mobile-390.png`.
- Dev only: `/history?demo=1` seeds 7 invented checks (masked through `toHistoryRecord`) when the list is empty; not in the production bundle.
- Remaining: **/check does not call `saveCheck` yet** (owned by the /check agent): after a check, `saveCheck(toHistoryRecord(out.result, text, out.names, "web", "text"))`; after a second opinion, `updateCheck(id, { secondOpinionTitle: maskText(op.title, out.names).masked, stage: 2 })`. Extension bridge not started (optional). Not screenshotted: filtered-empty, delete-confirm, storage-unavailable.
- Deviations: stamp column is 148px (the "Check first" mini stamp is wider than the spec's 96px). Dialog title for one record reads "Delete your 1 check?".

**Integration done 2026-11-29 (web-builder, /check owner):**
- `/check` now saves every finished check (model result, quick look kept after "Stop waiting", and "Show the quick check") with `saveCheck(toHistoryRecord(out.result, text, out.names, "web", "text"))`, once per check, without blocking the UI (`lib/checkSession.ts` `persistHistory`, wired in `hooks/useCheckSession.ts`). After a second opinion it calls `updateCheck(id, { secondOpinionTitle: maskText(op.title, out.names).masked, stage: 2 })`. Unit test in `checkSession.test.ts` ("history hooks").
- Verified in Chrome: s04 + "Explain in detail" produced one record with preview `Ammi, it's me [PERSON_1]… [PHONE_1]… [ACCOUNT_1]…`, `stage: 2`, the opinion title, and none of the s04 PII anywhere in IndexedDB.
- `ChipGroup` moved to `components/ChipGroup.tsx` + `components/chips.css` (imports in `/community` and `/history` updated).
- `/history?confirm=delete-all` opens the delete-all dialog (when there is something to delete) and removes the param; "Delete my history" on `/privacy` links there. Screenshot `history-confirm-from-privacy.png`.
- Visual QA 2026-11-29: screenshot rows show the amber "Check first" stamp they showed on /check (never "Scam"/"Looks safe"), and the verdict filter files them under "Check first" (test in `history.test.ts`).
- QA round 2 (2026-11-29):
  - **QA2W-P2-16 fixed.** Below 640px, search comes first, then one "Show filters" button (reads "Show filters (N on)" when chips are active), and the chip groups unfold under it. Desktop is unchanged. Screenshots: `history-mobile-390.png`, `history-mobile-filters-390.png`, `history-list.png`.
  - **QA2W-P2-17:** softer focus ring on the programmatically focused title and count.
  - **Known issue (QA2W-P2-04, check flow):** one check makes two rows when the user approves the cloud check after a quick look. `startCheck(text, { userConfirmed: true })` starts a new session without the old `historyId`. Fix belongs in `lib/checkSession.ts`; `saveCheck` already upserts by `id`.
