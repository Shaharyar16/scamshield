# Feature: Extension onboarding (Tier 2)

Surface: extension welcome tab `apps/extension/src/welcome/` (`index.html` + `welcome.ts`), opened automatically after install. No full-page design file: compose from `05-popup.html` (the "First time setup" state: heading, progress bar, check-mark list; the `.site` rows with toggles) and `08-privacy.html` (stays / sent / never columns), using `base.css` tokens.

## 1. User story
As someone who just installed ScamShield for my mother, I want a short, calm setup that explains what it does, gets the private on-device model ready (and shows me it's downloading), and lets me choose WhatsApp Web and/or Gmail, so I know it's working before I hand the laptop back.

## 2. Flow and UI states
Trigger: `chrome.runtime.onInstalled` with `reason === "install"` → `chrome.tabs.create({ url: chrome.runtime.getURL("src/welcome/index.html") })` (check the real built path in `dist/manifest.json` after the CRXJS build). On `reason === "update"` nothing opens. The popup's "First time setup" state has "Continue", which reopens this tab at the saved step until onboarding is complete.

Header on every step: ScamShield mark, "Step {n} of 3" and a 3-segment progress line. "Back" on steps 2 and 3.

**Step 1: What it does**
- H1 "ScamShield checks your messages for scams, right on this laptop."
- Three rows with the 08-privacy icons: "Stays on your laptop: every message is checked by Gemini Nano on this device." / "Sent only when needed: if it's unsure, a masked copy can get a second opinion from Gemini." / "Never sent: names, phone numbers, CNICs and account numbers."
- Example: an invented message (fixture `s01` text) with a mini "Scam" stamp and the green tag "Checked on this laptop".
- Button "Next".

**Step 2: Get the private checker ready** (copy from 05-popup.html "First time setup")
| Model state | Copy (exact) |
|---|---|
| `downloadable` | H2 "Getting your private checker ready". "Chrome needs to download Gemini Nano once so messages can be checked on this laptop." Button "Download Gemini Nano". |
| `downloading` | Same H2. "Chrome is downloading Gemini Nano so messages can be checked on this laptop. This happens once." Progress bar + "Downloading" / "{pct}%". Footer "Usually takes a few minutes". |
| `available` | H2 "Your private checker is ready". Green check line "Gemini Nano is ready on this laptop." |
| `unavailable` | H2 "This laptop can't run Gemini Nano". "ScamShield still protects you: the quick look runs on this laptop, and unsure messages are checked in the cloud with names and numbers masked." Link "Read what's sent" → hosted `/privacy`. |
| Download error | "The download stopped. Check your internet connection, then try again." Button "Try again". |
| Offline | "You're offline. The download will carry on when you're back online." |
Check-mark list under the bar (downloading/downloadable): "You're protected already. Until it finishes, checks use the cloud with names and numbers masked." (if `settings.cloudWhileDownloading` is false, instead: "Until it finishes, messages get the quick look only.") and "No account needed."
Button "Next" is always enabled ("Next" while downloading: the download continues in the background).

**Step 3: Choose where it watches**
- H2 "Where should ScamShield watch?"
- `.site` rows: "WhatsApp Web" / "Watching new messages" (on) and "Gmail" / "Watching your inbox" (on); when off the sub-line reads "Off".
- Permission check per site with `chrome.permissions.contains({ origins: [...] })`. If Chrome withheld site access: "Chrome isn't letting ScamShield read {WhatsApp Web}. Choose Allow to fix it." Button "Allow" → `chrome.permissions.request(...)`. If the user declines: "ScamShield can't watch {WhatsApp Web} until you allow it. You can change this later in Chrome's extension settings." and the toggle turns off.
- Note: "If WhatsApp Web or Gmail is already open, reload that tab once."
- Button "Finish".

**Done**
- H2 "You're all set." "ScamShield will put a warning under any scam message it finds."
- Buttons "Open WhatsApp Web" (opens `https://web.whatsapp.com/` in a new tab) and ghost "Try it on the website first" (hosted `/check`).
- Tip: "Pin ScamShield: click the puzzle piece in Chrome's toolbar, then the pin next to ScamShield."

## 3. UI spec
- Page background `--paper`; a single column `max-width: 640px`, centred, padding `48px 24px` at 1280px; `24px 16px` at 375px (narrow window). Top: `.mark` (no nav).
- Step headings Bitter 32px 800 (H1 on step 1), 26px (H2). Body Fira Sans 16px `--ink-2`.
- Progress bar exactly `.prog` from 05-popup.html (8px, `--sunk` track, `--ink` fill), with `role="progressbar"`, `aria-valuemin=0`, `aria-valuemax=100`, `aria-valuenow`, label "Gemini Nano download".
- Step indicator: three 4px segments (`--ink` done/current, `--line-2` future) plus visible text "Step 2 of 3" (not colour-only).
- Toggles: `<button role="switch" aria-checked>` with `.toggle` visuals; rows like `.site`.
- Buttons: `.btn` primary for the forward action, `.btn.ghost` for Back. No "→" on buttons.
- Focus moves to the step heading on each step change (`tabindex="-1"`), announced via `aria-live="polite"`.
- Fonts bundled via `@fontsource` imports in `welcome.ts` (MV3: no remote fonts).
- Reduced motion: no slide between steps; progress bar updates without transition.

## 4. Data and API contracts
- `chrome.storage.local["onboarding"]`: `{ step: 1 | 2 | 3 | "done"; completedAt?: number }`.
- Site toggles: `chrome.storage.sync["sites"]` `{ whatsapp: boolean; gmail: boolean }` (`SITES_KEY`, `siteToggles()` in `apps/extension/src/lib/stats.ts`, the same store the popup edits). The service worker already writes the defaults on install.
- Settings read here (for the copy only): `chrome.storage.local["settings"]` (`privacy-settings.md`).
- Model status and download: reuse `apps/extension/src/lib/model.ts`: `onDeviceStatus()` (same `onDeviceCreate` options as the offscreen adapter) and `startModelDownload(onProgress)`, called **only from the "Download Gemini Nano" click** (user activation is required). It saves progress to `chrome.storage.local["modelDownload"]` `{ progress: 0..1, at }` (`DOWNLOAD_KEY`), which the popup's downloading state reads. Poll `onDeviceStatus()` every 3 s while step 2 is visible to catch a download started elsewhere, and read `modelDownload` for its last percent. Verify `availability`, `create`, `monitor` and `downloadprogress`'s `loaded` (0..1) against the current Prompt API docs.
- Permissions: origins `https://web.whatsapp.com/*`, `https://mail.google.com/*` (already in `host_permissions`; `chrome.permissions.contains` / `request` cover the case where the user withheld site access).
- Service worker: already opens `WELCOME_PATH` (`src/welcome/index.html`) on `reason === "install"`. The popup's "Continue" opens the same URL; the page reads `onboarding.step` to resume.

## 5. Privacy notes
- Onboarding reads no messages and makes no Firebase calls (no AI, no Firestore, no Remote Config). The only download is Chrome's own model download.
- The sample message is invented fixture text.
- Site toggles only limit what the content scripts read; turning a site off stops them reading it at all.

## 6. Acceptance criteria
1. Installing the unpacked extension opens the welcome tab on step 1; updating or reloading the extension does not.
2. Steps move with "Next"/"Back"; the step is saved in `onboarding`, and the popup's "Continue" reopens at that step.
3. Step 2 shows the correct state for each model status, a live percentage while downloading, and "Download Gemini Nano" starts the download from a click.
4. Step 3 toggles update `chrome.storage.sync["sites"]` (and the popup shows the same values); turning WhatsApp Web off stops the content script from checking new messages (no cards, no checks logged).
5. A withheld site permission shows the "Allow" state; declining shows the decline copy and turns the toggle off.
6. "Finish" stores `onboarding.step = "done"` and shows the Done screen with both buttons working.
7. Keyboard-only users can finish setup; focus is visible and moves to each new heading.
8. No network request to any Firebase or Google AI endpoint happens during onboarding (DevTools on the welcome tab).

## 7. Test cases
- **Unit (welcome logic with a fake `chrome.storage` and fake `LanguageModel`):** availability `"downloading"` + 3 progress events (0.1, 0.5, 1.0) → shows 10%, 50%, then the "ready" state when availability flips to `"available"`.
- **Unit:** `"unavailable"` → unavailable copy, "Next" enabled, no download attempted.
- **Unit:** `create()` rejects → download-error copy with "Try again".
- **Unit:** settings with `cloudWhileDownloading: false` → the check-mark line reads "Until it finishes, messages get the quick look only."
- **Privacy (unit):** spy on `fetch` and `XMLHttpRequest` during all steps → zero calls; no `firebase` module is imported by `welcome.ts` (bundle check: welcome chunk has no `@firebase/` code).
- **Manual:** fresh Chrome profile, load unpacked → screenshots `onboarding-step1.png`, `onboarding-step2-downloading.png`, `onboarding-step2-unavailable.png`, `onboarding-step3.png`, `onboarding-done.png`; then open WhatsApp Web and confirm fixture `s02` sent from a second phone gets a card.

## 8. Status
**Built and verified in dev Chrome** (2026-11-29, extension-builder).
- Files: `apps/extension/src/welcome/{index.html,welcome.ts,welcome.css,view.ts}` (pure builders + `step2Kind()` in `view.ts`), `src/lib/urls.ts` (hosted `/check` and `/privacy` links), `onboarding` storage helpers in `src/lib/stats.ts` (`ONBOARDING_KEY`, `onboardingFrom`), `Settings.cloudWhileDownloading` (read for the copy only).
- Verified: a fresh install opens the welcome tab; Next/Next/Finish saves `{step:2}`, `{step:3}`, `{step:"done", completedAt}`; focus moves to each heading and a hidden live region announces "Step 2 of 3. …"; the welcome bundle has no Firebase code; the popup's "Continue" reopens this tab while `onboarding.step !== "done"`.
- Step 2: real status from `onDeviceStatus()` (polled every 3 s); "Download Gemini Nano" calls `startModelDownload` inside the click, with live % or an indeterminate bar (never a made-up number); download-error and offline copy; "Next" always on.
- Step 3: toggles write `chrome.storage.sync.sites`; `chrome.permissions.contains` decides Allow / declined states (toggle disabled until granted); `permissions.request` runs inside the Allow click.
- Tests: `apps/extension/test/welcome.test.ts` (state table, exact copy per state, quick-look line, fake `LanguageModel` progress 10/50/100 then ready, `create()` failure, no `LanguageModel`).
- Dev emulation (dev builds only): `src/welcome/index.html?step=1|2|3|done&emulate=downloadable|downloading|available|unavailable|error|offline&progress=0.62&perm=withheld|declined`.
- Screenshots: `docs/screenshots/ext-welcome-{step1,step2,step2-downloadable,step2-downloaded,step2-unavailable,step2-narrow,step3,step3-withheld,done}.png` (names use the `ext-` prefix, not `onboarding-`).
- **Needs human:** a real first-time Gemini Nano download from a fresh profile (this profile already has the model): confirm the click starts it and progress events arrive; and the withheld site access path with real Chrome "site access" settings.
Notes: depends on `settings.ts` (privacy-settings.md). The 05-popup "First time setup" line "Sign in later only if you want history on other devices" was dropped: history is local only.
