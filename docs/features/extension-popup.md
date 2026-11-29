# Feature: Extension popup

Tier 1. Owner: `extension-builder`. Design: `docs/design/05-popup.html` (three states: normal day, no internet, first time setup).

## 1. User story

As an older relative, when I click the ScamShield icon I want one calm glance that says I'm protected, how many scams it caught today, and whether my messages were checked on this laptop or (masked) in the cloud. As the family member who set it up, I want to switch sites on or off and see whether Gemini Nano is ready.

## 2. Flow and UI states

Flow:
1. Popup opens (`src/popup/index.html` + `popup.ts`). Reads `chrome.storage.local["stats"]` and `chrome.storage.sync["sites"]`, and sends `{ type: "status" }` to the service worker for model + cloud plumbing (auth, App Check) state.
2. Renders the state below. Subscribes to `chrome.storage.onChanged` so numbers update live while open.
3. Toggles write `chrome.storage.sync["sites"]` immediately (content scripts listen).
4. Footer action opens the hosted web app in a new tab.

Header: mark "ScamShield" + status tag: `.tag.local` "Protected" when at least one site is on and checks can run; neutral tag "Paused" when all sites are off; `.tag.red` "Needs attention" on error.

States (exact copy):

| State | Content |
|---|---|
| Normal day | Big numbers: "{checked}" "messages checked today", red "{scams}" "scams caught" ("scam caught" when 1). Split bar: green width = laptop/checked, blue = cloud/checked; key "{laptop} checked on this laptop" / "{cloud} second opinions" ("second opinion" when 1). Sites list. Footer left "Gemini Nano ready". |
| Empty day (0 checked) | Big "0" "messages checked today"; split bar hidden; line "Open WhatsApp Web or Gmail and ScamShield will start checking new messages." |
| Offline | Amber banner: bold "You’re offline. Checking still works." + "Every message is checked on this laptop. Second opinions will be sent when you’re back online." Numbers: "{checked}" "checked today"; key right side "{waiting} waiting for internet" (hidden if 0). If Nano is not ready while offline, banner instead: bold "You’re offline." + "Without Gemini Nano ready, we can only do a quick check on this laptop until you’re back online." |
| First time setup: downloadable | h3 "Getting your private checker ready", p "Chrome needs to download Gemini Nano once so messages can be checked on this laptop." Button **Download Gemini Nano**. Ticked list (green check icons): "You’re protected already. Until it finishes, checks use the cloud with names and numbers masked." (only if `cloudWhileDownloading`; else "Until it finishes, ScamShield does a quick check on this laptop."), "No account needed." Footer: "This can take a while on a slow connection" + **Continue** (closes setup view, shows normal state). |
| First time setup: downloading | Same h3/p; progress bar with `{pct}%` when progress is known, otherwise an indeterminate bar and "Downloading". Never show a made-up percentage. |
| Model unavailable | Neutral note: "Gemini Nano can’t run on this laptop or this version of Chrome. ScamShield still checks messages in the cloud with names and numbers masked." (or "…does a quick check on this laptop" if cloud not allowed). Footer left "Gemini Nano not available". |
| Site off | Site row subtext "Off". When all off: header "Paused", body line "ScamShield isn’t checking any sites. Turn one on below." |
| Not on a supported site (info line) | When the active tab is not WhatsApp Web or Gmail: footer note "ScamShield works on WhatsApp Web and Gmail." (no error). |
| Cloud disabled (RC) | Key right side reads "Second opinions are off"; split bar all green. |
| Error | `.tag.red` "Needs attention"; card: "ScamShield couldn’t start its checker." + button **Restart checker** (sends `{ type: "restart" }`: SW closes and recreates the offscreen doc). |
| Large numbers | ≥ 1,000 formatted "1,204"; numbers never wrap. |

Sites list (Tier 1): **WhatsApp Web** ("Watching new messages" / "Off") and **Gmail** ("Watching your inbox" / "Off" — the Gmail script is Tier 2; until it ships show "Coming soon" with the toggle disabled). The design's "Facebook Messages" row is not built (no content script, no host permission).

Footer right: **Check a message** → opens `https://scamshield-drgth.web.app/check` (env `VITE_WEB_URL`). (Design label "Open dashboard"; renamed because the web app cannot read the extension's local counts.)

## 3. UI spec

Match `docs/design/05-popup.html`: `.pop` (380px wide; no outer shadow inside the real popup), `.ph`, `.pb`, `.big` (Bitter 800 40px), `.today`, `.red`, `.split .barx` (green `i`, blue `u`), `.split .key`, `.sites`, `.site`, `.toggle`/`.toggle.on`, `.pf`, `.banner`, `.dl`, `.prog`, `.pk`. Shared: `.mark .seal`, `.tag.local`, `.tag.red`, `.btn.sm`.

- Fixed width 380px; height grows with content (max 600px, Chrome's popup limit).
- Toggles are real `<button role="switch" aria-checked>` styled as `.toggle`, label = site name; whole row clickable; focus ring visible.
- Split bar has `role="img"` and `aria-label="{laptop} of {checked} messages checked on this laptop, {cloud} sent masked to the cloud"`; color is not the only signal (key text).
- Fonts bundled (`@fontsource/bitter`, `@fontsource/fira-sans`), no remote requests from the popup.
- Progress bar: `role="progressbar"` with `aria-valuenow` when known; indeterminate animation disabled under `prefers-reduced-motion`.
- Large text mode (Tier 3) will scale via a root class; use rem units.

## 4. Data and API contracts

- Storage (keys from `apps/extension/src/lib/stats.ts`): `chrome.storage.local["stats"]` → `DailyStats` `{ day, checkedToday, scamsToday, suspiciousToday, rules, onDevice, cloud, markedNotScam }` via `currentStats(stored, dayKey())` (fresh zeros when `day` changed). `chrome.storage.sync["sites"]` → `{ whatsapp, gmail }` (default both true). Download progress under `DOWNLOAD_KEY` (`"modelDownload"`).
- Display mapping: "messages checked today" = `checkedToday`; "scams caught" = `scamsToday`; "checked on this laptop" = `rules + onDevice`; "second opinions" = `cloud`. For the bar to add up, `cloud` must count each message once if any masked text left the laptop for it (stage-1 hybrid in the cloud or a stage-2 opinion), and `rules`/`onDevice` must then not count that message. If `stats.ts` keeps counting per stage, label the right side "{cloud} sent to the cloud, masked" and size the bar by `cloud / (rules + onDevice + cloud)`.
- Proposed additions to `DailyStats`: `waiting` (second opinions queued while offline), `errors`.
- Messages: `{ type: "status" }` → `StatusInfo` `{ model, downloadProgress?, cloud: { auth, appCheck, error? } }` (existing in `apps/extension/src/lib/messages.ts`). Online state is read in the popup itself.
- Proposed additions (with guards in `parseRequest`): `{ type: "download-model" }` (popup → SW → offscreen, when the popup itself can't call `LanguageModel.create`), `{ type: "restart" }` (SW closes and recreates the offscreen doc), and `StatusInfo.cloudEnabled` (RC `cloud_escalation_enabled`).
- Model status comes from the offscreen doc (`LanguageModel.availability(onDeviceCreate)`, same create options as the adapters). Download: `LanguageModel.create({ ...onDeviceCreate, monitor(m){ m.addEventListener("downloadprogress", e => post(e.loaded)) } })`. Creating from a `downloadable` state may need user activation: call it in the popup's click handler first (popup is an extension page); if `LanguageModel` is not exposed in the popup, forward `{ type: "download-model" }` to offscreen. Verify which works and log it in PROGRESS.md. Progress persisted under `DOWNLOAD_KEY` ("modelDownload") so reopening the popup shows it.
- Online: `navigator.onLine` in the popup + `online`/`offline` events.
- Remote Config: `cloud_escalation_enabled` (defaults in Tier 1).
- Toggle write: `chrome.storage.sync.set({ sites: { ...sites, whatsapp: v } })`; content scripts listen with `chrome.storage.onChanged`.

## 5. Privacy notes

- The popup shows counts only. It never displays or stores message text, senders or chat names.
- Stats keys hold integers; no message ids.
- The split bar is the honest provenance summary: "second opinions" counts every message for which anything (masked) went to the cloud, so "checked on this laptop" really means nothing left the laptop for those messages.
- No network requests from the popup itself except opening the web app tab on click.

## 6. Acceptance criteria

1. [ ] With seeded stats `{ checkedToday:214, scamsToday:3, rules:150, onDevice:61, cloud:3 }` the normal state matches the design's first column (numbers, bar ratio, key text); screenshot `ext-popup-normal.png`.
2. [ ] DevTools offline emulation on the offscreen + popup shows the offline banner; `waiting` shows when > 0; `ext-popup-offline.png`.
3. [ ] With model status `downloadable` the setup view shows **Download Gemini Nano**; while downloading, a real percentage or indeterminate bar (never a fixed number); `ext-popup-downloading.png`.
4. [ ] Toggling WhatsApp off updates `settings` and the content script stops checking without reload; header shows "Paused" when all sites are off.
5. [ ] Empty-day, unavailable, error and cloud-disabled states render with the exact copy.
6. [ ] Keyboard: Tab reaches each switch and the footer link; Space toggles; focus visible.
7. [ ] Singular/plural copy correct for 1 scam / 1 second opinion.

## 7. Test cases

- Unit: `popupState({ status, stats, settings })` pure function returns `"normal" | "empty" | "offline" | "setup-downloadable" | "setup-downloading" | "unavailable" | "paused" | "error"` for each combination (table test).
- Unit: `splitWidths({ rules:150, onDevice:61, cloud:3 })` → `[98.6, 1.4]`; all zero → hidden.
- Unit: `plural(1,"scam caught","scams caught")`.
- Component (jsdom, mocked `chrome.storage`): toggle click writes the right settings object and sets `aria-checked`.
- **Privacy (unit):** after running the WhatsApp fixture flow (s01, s04, n01) through the SW stat updater, every value in `stats` except `day` is a number and no storage key/value contains fixture text or the number "0321 0000917".
- **Privacy:** popup bundle makes no network request on open (DevTools network log empty except extension-local files).
- Manual: real Nano download from a fresh profile; record whether progress events arrive in popup or offscreen.

## 8. Status

**Built and screenshotted** (2026-11-29, extension-builder).
Notes: Gmail toggle enabled now that the Gmail script ships (2026-11-29); "Open dashboard" renamed to "Check a message"; Facebook row from the design dropped. Setup "Continue" also reopens the welcome tab while onboarding isn't finished.
- Files: `apps/extension/src/popup/{index.html,popup.ts,popup.css,state.ts}`, shared `src/lib/{base.css,labels.ts}`. `popupState()` / `splitWidths()` / `modelFooter()` are pure and table-tested in `apps/extension/test/popup.test.ts`.
- All states render with the spec copy: normal, empty, offline (both banner variants), setup downloadable / downloading (real % or indeterminate bar), unavailable, paused, error (**Restart checker** → `{ type: "restart" }` closes and recreates the offscreen doc), cloud disabled ("Second opinions are off").
- Split bar counts each message once: the offscreen document sends `cloud-used` when a second opinion actually leaves the laptop, and the service worker moves that message from `onDevice`/`rules` to `cloud` (`shiftToCloud`). `DailyStats` gained `errors`. `waiting` is not tracked (no offline queue yet), so the offline key's right side stays hidden.
- "Check a message" opens `VITE_WEB_URL/check` if set, else http://localhost:5173/check in dev builds and https://scamshield-drgth.web.app/check in production.
- Dev-only emulation: `src/popup/index.html?emulate=offline|downloading|downloadable|unavailable|error|paused|empty|cloud-off&progress=0.62` (stripped from production builds).
- The "not on a supported site" line uses `tab.url`, which is only visible for our host permissions (no `tabs` permission needed).
- Screenshots: `docs/screenshots/ext-popup-{normal,offline,downloading,downloadable,empty,error,unavailable,paused}.png` (normal uses the seeded stats from acceptance 1).
- **Needs human:** the real Gemini Nano download from a fresh profile (the dev profile already has the model): confirm the **Download Gemini Nano** click starts it from the popup and that progress events arrive while the popup is open.
- **QA round 3 (P2-10), honest counts:**
  - "Checked on this laptop" now counts only Gemini Nano verdicts. Quick checks (rules only) are shown on their own.
  - The bar has three parts: green for Gemini Nano, grey for quick checks, blue for the cloud.
  - The line "Gemini Nano was busy for N messages, so they got a quick check only." appears after timeouts or errors (`stats.busy` + `stats.errors`).
  - A late Nano answer moves its message from quick check to on-device (`lateUpgrade`).
- **QA round 4 (P2-07):** "Ask me before using the cloud" offers "Always ask" (the default) or "Never ask". The old "Automatic" choice asked only when Gemini Nano was missing, so it let "Why is this a scam?" send without asking.
- **QA round 5:** the empty state links to the practice chat (`PRACTICE_CHAT_URL`, new tab). Screenshot: `qa5fix-ext-popup-empty.png`.
