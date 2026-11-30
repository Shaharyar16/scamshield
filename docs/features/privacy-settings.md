# Feature: Privacy and settings (Tier 2)

Route: `/privacy` (nav "Privacy"). Design: `docs/design/08-privacy.html`. Settings are read by `check-message.md`, `second-opinion.md`, `report-flow.md`, the extension (`whatsapp-warning.md`, `gmail.md`, `onboarding.md`) and `large-text.md`.

## 1. User story
As an older user (or the child setting it up for them), I want one calm page that says plainly what stays on my laptop, what is sent and when, and what is never sent, and a few switches so I decide whether the cloud is used at all.

## 2. Flow and UI states
Page loads settings synchronously from local storage (defaults if none), renders the three columns and the switches. Each switch saves immediately; there is no Save button.

Columns (copy exactly as 08-privacy.html):
- **Stays on your laptop** / "Checked by Gemini Nano, on this device": "Every message ScamShield reads in WhatsApp Web and Gmail", "Screenshots you check", "Your history of verdicts", "The real names and numbers behind every placeholder".
- **Sent only when needed** / "Always masked first": "A message you ask to have explained", "A message the laptop wasn't sure about", "Scam reports you choose to share".
- **Never sent** / "Removed before anything leaves": "Names", "Phone numbers and CNICs", "Bank, wallet and card numbers", "Your contact list or whole chats".

"Your choices" section. Sub copy (changed from the design, see Status notes): "Change these any time. They're saved in this browser, for this website and the ScamShield extension."

| Switch | Label / description (exact) | Default |
|---|---|---|
| `askBeforeCloud` | "Ask me before getting a second opinion" / "Otherwise unsure messages are sent automatically, masked" | off |
| `cloudWhileDownloading` | "Use the cloud while the on-device model downloads" / "Masked messages are checked in the cloud until Gemini Nano is ready" | on |
| `shareReports` | "Share masked scam reports with the community" / "Helps others spot the same scam. Nobody sees who reported it" | on |
| `largeText` | "Larger text" / "Makes words and buttons bigger across ScamShield" | off |

Below the switches: row "Your history" / "Kept only on this laptop" with link button "Delete my history" → `/history` (opens the delete-all confirmation there).

| State | Copy (exact) |
|---|---|
| Saved | Status text next to the switch for 2 s: "Saved" |
| Saved + extension reached | "Saved. Also updated in the ScamShield extension." |
| Extension not installed | One line under the sub copy: "The ScamShield extension isn't installed, so these apply to this website only." |
| Storage unavailable | "We couldn't save your choices in this browser. They'll go back to the defaults when you close this tab." (switches still work for the session) |
| Remote Config paused cloud | Under `askBeforeCloud`: "Second opinions are paused for everyone right now, so this has no effect at the moment." |
| Laptop can't run Gemini Nano | Under `cloudWhileDownloading`, when status is `unavailable`: "This laptop can't run Gemini Nano, so this switch doesn't apply. To approve each cloud check yourself, turn on “Ask me before getting a second opinion”." (matches the `check-message.md` mapping, which only covers `downloading`/`downloadable`) |
| Ask-before prompt (on `/check` and in the extension card, not on this page; `check-message.md` owns the exact `/check` layout) | Stage 1 can't run privately: reason line "You asked us to check with you before using the cloud." and button "Check with Gemini in the cloud" (same copy as `check-message.md`), plus the "See what would be sent" disclosure. Escalation would trigger: "Your laptop wasn't sure. Get a second opinion from Gemini with names and numbers masked?" Buttons "Get a second opinion" / "No thanks". |
| Download-wait result (when `cloudWhileDownloading` is off and Nano isn't ready) | Quick-check verdict with the reason line from `check-message.md`: "Gemini Nano is still downloading on this laptop." and the button "Check with Gemini in the cloud" (one masked call, `userConfirmed: true`). |

## 3. UI spec
Match `08-privacy.html`: `main` padding `40px 96px`; H1 44px Bitter 800; `.cols` grid `1.25fr 1fr 1fr` gap 20px with `.stay` (green wash), `.ask` (cloud wash), `.never` (surface + red heading); `.set` grid `260px 1fr`; each `.opt` row label left, switch right.
- Switch = `<button role="switch" aria-checked="true|false">` styled as `.toggle` / `.toggle.on`, with the label and description linked via `aria-labelledby` / `aria-describedby`. Hit area ≥ 44×44 px (padding around the 38×22 visual). Visible focus ring (2px `--ink`, offset 3px).
- 1280px: padding `36px 48px`, columns unchanged. Below 900px: columns stack (1 per row) and `.set` becomes one column. 375px: H1 30px, 16px gutters.
- Colour is never the only signal: each column has its heading and icon; switch state is announced by `aria-checked` and "Saved" text.
- Reduced motion: switch knob moves without transition under `prefers-reduced-motion: reduce`.

## 4. Data and API contracts
```ts
// apps/web/src/lib/settings.ts (the extension has the same shape in apps/extension/src/lib/settings.ts)
export interface Settings {
  askBeforeCloud: boolean;
  cloudWhileDownloading: boolean;
  shareReports: boolean;
  largeText: boolean;
  updatedAt?: number;   // Date.now() of the last change, for last-write-wins with the extension
}
export const DEFAULT_SETTINGS: Settings = { askBeforeCloud: false, cloudWhileDownloading: true, shareReports: true, largeText: false };
export function loadSettings(): Settings;                 // merges stored JSON over defaults; ignores unknown keys
export function saveSettings(patch: Partial<Settings>): Settings;
export function useSettings(): [Settings, (patch: Partial<Settings>) => void];
```
- Web storage: `localStorage["scamshield.settings.v1"]` (the key and shape `check-message.md` already reads). Wrapped in try/catch for private windows.
- Extension storage: `chrome.storage.local["settings"]` (same shape, as proposed in `whatsapp-warning.md`). Per-site toggles stay where the popup already keeps them: `chrome.storage.sync["sites"]` `{ whatsapp, gmail }` (`SITES_KEY` in `apps/extension/src/lib/stats.ts`). Content scripts and the offscreen document listen to `chrome.storage.onChanged`.
- Sync (optional, via the bridge in `history.md`): on page load the web sends `{ type: "settings:get" }` → `{ ok: true, settings }`; the newer `updatedAt` wins on both sides. On change it sends `{ type: "settings:set", settings }` → `{ ok: true }`.
- `largeText` sets `document.documentElement.dataset.textSize = "large"` (details in `large-text.md`).

**Mapping to core** (built in `apps/web/src/lib/checkOptions.ts`, see `check-message.md`; values from `remote-config.md`):
- `CheckOptions.askBeforeCloud = settings.askBeforeCloud || offline || (modelStatus is "downloading" or "downloadable" && !settings.cloudWhileDownloading)`. Core's `cloudGate()` then returns `"needs_confirmation"`: `checkMessage` gives a rules-only result with `reason: "cloud_not_allowed"`, `shouldEscalate` returns false, and `secondOpinion` throws `CloudDisabled("needs_confirmation")`.
- The ask-before prompt's "yes" re-runs `checkMessage` (or `secondOpinion`) with `userConfirmed: true` for that one call. For escalation, the app tests `shouldEscalate(result, { ...opts, askBeforeCloud: false })` to decide whether to offer "Get a second opinion".
- Which copy to show is decided by the reason: `settings.askBeforeCloud` on → ask-before prompt; otherwise (Nano not ready and `cloudWhileDownloading` off) → download-wait result.
- `shareReports` → `report-flow.md` "Sharing reports is turned off" state.
- Remote Config `cloud_escalation_enabled = false` (`cloudGate` → `"disabled"`) always wins; `userConfirmed` never overrides it.

## 5. Privacy notes
- Settings contain no message content and never leave the browser (no Firestore, no Remote Config, not tied to the anonymous uid).
- The page states only true things: every listed "stays" item really stays (screenshots never go to the cloud, `screenshot-check.md`; history is local, `history.md`).
- Turning on `askBeforeCloud` or turning off `cloudWhileDownloading` must result in zero AI network requests for a check until the user agrees.
- The bridge accepts settings only from allow-listed origins.

## 6. Acceptance criteria
1. `/privacy` matches 08-privacy.html at 1440px, with the extra "Larger text" switch and "Your history" row.
2. Each switch toggles with mouse, Space and Enter, announces its state, and survives a reload.
3. With `askBeforeCloud` on and Nano unavailable, checking fixture `s04` shows the quick-check verdict and the ask-before prompt; no request reaches `firebasevertexai.googleapis.com` until "Check with Gemini in the cloud" is pressed.
4. With `askBeforeCloud` on and an on-device result below the threshold, "Get a second opinion" is offered instead of an automatic cloud call.
5. With `cloudWhileDownloading` off and Nano downloading, checks return the download-wait result and make no AI request.
6. With `shareReports` off, report buttons lead to the "Sharing reports is turned off" state.
7. In a private window where storage throws, the page still works and shows the storage-unavailable line.
8. With the extension installed and the bridge enabled, changing a switch on the web updates `chrome.storage.local["settings"]`.

## 7. Test cases
- **Storage (unit):** `loadSettings()` with corrupt JSON → defaults; with `{ "askBeforeCloud": true, "evil": 1 }` → askBeforeCloud true, no `evil` key.
- **Mapping (unit):** `cloudWhileDownloading: false` + model `"downloading"` → `askBeforeCloud: true`; same with model `"available"` → `askBeforeCloud: false`.
- **Privacy (unit, core):** `checkMessage(s04.text, adapters, { askBeforeCloud: true })` with `isOnDeviceAvailable → false` → `source: "rules"`, `reason: "cloud_not_allowed"`, `runHybrid` and `runCloud` spies never called.
- **Privacy (unit, core):** `shouldEscalate(onDeviceResult(s03, 0.4), { askBeforeCloud: true })` → false; `secondOpinion(...)` with `askBeforeCloud: true` rejects with `CloudDisabled`; with `cloudEscalationEnabled: false, userConfirmed: true` still rejects.
- **Ask flow (component):** "Check with Gemini in the cloud" re-runs with `userConfirmed: true`; the `runHybrid` spy receives text without "Sara" or "PK36SCBL0000001123456702" (fixture `s13` pii).
- **Manual:** screenshots `privacy-default.png`, `privacy-mobile.png`, `check-ask-before.png`; DevTools Network shows no AI request during the ask-before state.

## 8. Status

**Built (2026-11-29, web-builder). Not committed by the builder.**

Done:
- `/privacy` per 08-privacy: h1, sub, the three columns (shared `components/PrivacyColumns.tsx`), "Your choices" with four switches that save immediately (`role="switch"`, label/description linked, 44px hit area, focus ring offset 3px, "Saved" status for 2 s), the RC-paused note, the "can't run Gemini Nano" note under `cloudWhileDownloading` (shown live: this DevTools tab reports unavailable), storage-unavailable warning (choices then last for the tab, in memory), and the "Your history" row linking to `/history`.
- `lib/settings.ts`: `loadSettings` / `saveSettings` (aliases of `readSettings` / `writeSettings`), `parseSettings` (defaults on corrupt JSON, unknown keys dropped), `updatedAt`, memory fallback, change subscription (also across tabs via the `storage` event), `applyTextSize()`; `hooks/useSettings.ts`. Larger text sets `<html data-text-size="large">` before first paint; for now that means a 1.12 zoom of the page content at ≥ 1000px and 18px body text (full mode is Tier 3).
- Verified in Chrome: Space toggles a switch, "Saved" shows, the value persists in `localStorage["scamshield.settings.v1"]`, larger text applies without horizontal scroll. Ask-before-cloud end to end was verified on `/check` (zero Gemini requests until confirmed). Unit tests: `settings.test.ts`. Screenshots `privacy-1440.png`, `privacy-mobile-390.png`.

Copy changes for honesty (beyond the design): sub line "…and only after names and numbers have been masked" (the design said "never anything that identifies a person", but an unusual name can be missed); "Your choices" sub "They're saved in this browser, for this website." + "The ScamShield extension keeps its own copy of these choices for now." (no bridge yet, so we can't say whether the extension is installed); the columns add "Messages checked while Gemini Nano isn't ready on this laptop" and a footnote about names.

Remaining: the extension bridge (settings:get/set) and "Saved. Also updated in the ScamShield extension."; "Delete my history" opens `/history` but not its delete confirmation (owned by the history builder); the escalation "Get a second opinion / No thanks" prompt (with ask-first on, `/check` offers "Explain in detail" behind a confirmation dialog instead).

**9.5 PWA (2026-11-30, web-builder, not committed by the builder).** "Your choices" now opens with one note, `privacy.offline` (en + ur): "Works offline once opened: with Gemini Nano, checks stay fully on this laptop." It is backed by the production service worker (`apps/web/public/sw.js`, stamped at build by `vite.config.ts` + `src/lib/pwa.ts`) and verified by `e2e/pwa.spec.ts`: offline, a reload of `/check` loads from the cached shell and a fake-Nano check runs on device with "You're offline. This check ran on your laptop." and zero cloud calls; without Nano the rules quick check runs. Known limit: offline works only after one online visit to the production site (the worker installs after load); dev has no worker.
