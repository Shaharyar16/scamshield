# Handoff

_Rewrite this whole file at the end of every session. Written for a FRESH session that has read only CLAUDE.md._

**Last updated:** 2026-11-29 ~14:50 PKT — PAUSED at the human's request (laptop on battery) by the orchestrator (Claude Code, Opus). Deadline: **Mon Dec 1, 03:00 PKT**. Feature freeze: **Mon 16:00 PKT** (moved earlier by the human). From **Mon 12:00 PKT** make no real cloud calls (demo-video day). The human is treated as away: never ask, log under "Needs human".

## Current run (human's brief, 2026-11-29)
Goal: Grand Prize ("strong consideration" for multi-platform). Track A = Android app (Phase 7), Track B = speed pass (Phase 8). Usage policy: Opus agents for building and privacy-sensitive work, Sonnet `helper` for chores, **max 2 subagents in parallel, 1 while the emulator runs**, no Fable. Free tier only, never enable anything paid; stub the cloud in tests; real cloud calls only to verify a feature (running count in PROGRESS.md "Cloud quota policy"); on a 429 switch to stubs.

**(Resolved: v1.0.9 released + web deployed 23:45.)** Was: 766d87f switched the hosted practice chat (try/chat.html) to the new WhatsApp DOM, which released extension 1.0.8 can't read. Deploy together with the v1.0.9 release.
- Done since: core rules fix 0f69f27 (TS), extension WhatsApp P0 766d87f (incoming detection, unread-on-open, background notifications, popup diagnostic). Android rules port + lite flavor IN PROGRESS.

## REAL-WORLD FINDINGS (human, 2026-11-29 ~23:00) — before any other Phase 9 work
1. P0 extension checks nothing on real WhatsApp Web (new DOM: bare data-id, tail-in/tail-out icons, no ticks) → extension-builder fixing incoming detection (legacy prefix → tail icons → inherit → geometry), unread-on-open, background chrome.notifications, popup diagnostic, new-DOM mock + e2e. IN PROGRESS.
2. P0 catch scams without the chat open: chat-list row markers (2a) WAIT for the human's chat-list probe result (snippet given in chat); 2b/2c in the item-1 brief; 2e video line added.
3. P1 rules miss "you just won 10000rs … code sent to your whatsapp" → core-engineer IN PROGRESS (prize/AMOUNT, whatsapp_code, redteam.json); then Kotlin port + regenerate ALL goldens (golden, i18n, spoken) + regression test on both. Also fix spoken.ts String.replace "$" bug (use a replacer fn) and regenerate spoken-golden.
4. P1 Play Protect blocks the full APK → "lite" flavor without RECEIVE_SMS/notification listener; assets scamshield-android-lite.apk (recommended) + scamshield-android.apk + scamshield-extension.zip; README, /judges step 5, SUBMISSION lead with lite.
5. Ship 1–4 as v1.0.9, verify all 3 links, deploy, give the human exact retest steps.
Then the order below. The human's phone (SM-G610F, Android 8.1) may be on USB: always `adb -s <serial>`; the emulator is emulator-5554.

## PRIORITY ORDER until the freeze (human, 2026-11-29 ~21:30) — keep going overnight
1. QA8b fixes → release v1.0.8 (same asset names; verify both latest/download links; README/SUBMISSION scoped to what actually ships).
2. 9.1b "PRIORITY — review these first" section in docs/URDU_REVIEW.md (~100–150 main-flow/video strings, grouped by screen, English | Urdu | screen) — MUST exist before the human wakes.
3. Android read aloud (TextToSpeech, spokenSummary port with parity, same no-Urdu-voice handling), then README claims all three surfaces.
4. 9.2b learned first check (ship gate, honest LEARNED.md).
5. 9.3 Ask family before you pay.
6. 9.4 Scam-wave alerts only if done + QA'd before 14:00. DROP 9.5 PWA unless all above done by 12:00.
- **Hard stops (Mon 30 Nov PKT):** nothing new after 14:00; 14:00–16:00 only bug fixes, final screenshots, README/SUBMISSION/judges accuracy, final release + deploy, full gate run. The last release before the freeze must be recordable. No real cloud calls from 12:00 unless asked.
- **08:00 PKT: write docs/MORNING.md** (short): what shipped (release version + links), what's left, what needs the human (Urdu review, real-phone test steps, video notes).

## Where things stand
- **Phase 8 speed pass:** done and shipped (verdict on screen p50 6.1 s / p90 8.3 s on real Nano, 0 safe→scam).
- **Phase 7 Android:** DONE. **GitHub release v1.0.7 (latest)** has `scamshield-android.apk` (judge build: not debuggable, minified, sideload App Check token, debug-signed; 47,795,191 B, SHA-256 dbdbc56b…) and `scamshield-extension.zip` (1.0.7, 799,078 B, SHA-256 dbdbdbec…). Both `releases/latest/download/…` links verified. Web deployed with "Get the Android app (APK)" (landing + /judges step 5). QA7 (Android): all P1 fixed; open P2s 01/02/04/07/09/10.
- **Docs:** README has the Android sections; SUBMISSION has the 2:50 three-surface video script (captions, cross-device family alert, recording tips) and Android judge steps; architecture SVG shows three surfaces.
- **Cloud calls today:** 2 real (PROGRESS "Cloud quota policy"). From Mon 12:00 PKT: none unless the human asks.
- **Now: Phase 9** (PLAN.md), **feature freeze Mon 16:00 PKT**. 9.1 Urdu: core-engineer is adding `packages/core/src/i18n.ts` (`labelsFor("ur")`, shared Urdu fixed texts) + `scripts/urdu-review.mjs` → docs/URDU_REVIEW.md. Next: web-builder + extension-builder in parallel on Urdu UI (switch, RTL, bundled Urdu font, one strings file per surface), then android-builder (emulator), then Sonnet QA; then 9.2 read aloud, 9.3 ask family, 9.4 scam waves, 9.5 PWA.
- **Emulator and Gradle are stopped.** Dev Chrome is not running (relaunch with `.\scripts\dev-chrome.ps1` when Nano/web checks need it).

## Android quick reference (details: docs/modules/android.md)
- SDK `D:\devndroid-sdk` (cmdline-tools 19.0), JDK 21 `D:\dev\jdk21` via `org.gradle.java.home`, `GRADLE_USER_HOME=D:\dev\gradle`. Build: `apps/android/gradlew.bat testDebugUnitTest assembleDebug`; `gradlew --stop` after.
- Emulator: `emulator -avd ss_pixel_api36 -no-window -no-audio -no-boot-anim -gpu swiftshader_indirect` (set ANDROID_* env vars to D:\devndroid-user if the shell predates them). **After a quick-boot the SIM/radio may stay "out of service" → SMS never arrives; cold boot with `-no-snapshot-load` and wait for `getprop gsm.sim.state` = READY.** SMS delivery ~11 s. Stop with `adb emu kill`. Git Bash: `MSYS_NO_PATHCONV=1` for /sdcard paths.
- Debug build uses a fake cloud by default (`--es fake_cloud on|off|limit`), SMS switch `--ez sms_protection true`. Parity: `node apps/android/tools/check-parity.mjs` (re-run after ANY packages/core change).
- Secrets: `apps/android/app/google-services.json`, `apps/android/appcheck-debug.properties` (token "android-sideload-judging (revoke after judging)", made by `scripts/dev/android-appcheck-token.mjs`) are gitignored.

## Architecture in one breath
- `packages/core` is pure TS with no dependencies. It holds:
  - heuristics: stage 0, plus `reconcileFlags`, which gives model flags the rules' labels and quotes;
  - redact (masking);
  - prompts (`PROMPT_VERSION`, single source; keep remoteconfig.template.json in sync, a test enforces this);
  - schema;
  - router: `checkMessage`, calibration with `rule_floor` and `low_risk_link`, and a 90 s on-device budget;
  - screenshot: `checkScreenshot`.
- Apps inject the adapters:
  - `runOnDevice` (ONLY_ON_DEVICE, raw text, guarded);
  - `runHybrid` (PREFER_ON_DEVICE, masked only);
  - `runCloud` (ONLY_IN_CLOUD, masked only);
  - `runOnDeviceImage`.
- Web Firebase wiring is in `apps/web/src/lib/firebase.ts`. The extension runs inference in an offscreen document (`apps/extension/src/offscreen/handler.ts`), one Nano call at a time, with late upgrades.
- Module docs: docs/modules/{core,web,extension,firebase,design-system}.md.

## How to run everything (Windows, PowerShell; Git Bash also works)
- **Install and check:**
  - `pnpm install`
  - `pnpm typecheck`
  - `pnpm test`
  - `pnpm build`, or all three at once: `pnpm check`
  - core accuracy: `pnpm --filter @scamshield/core accuracy`
- **Web dev:** `pnpm dev:web` serves http://localhost:5173. Env comes from `apps/web/.env.local` (gitignored; it includes the dev App Check debug token).
- **E2E:** `pnpm e2e`. Playwright starts its own servers: 5173 dev, plus a vite preview on **4173** for the prod-CSP spec. Cloud calls are stubbed.
- **Extension:**
  - Dev build: `pnpm --filter @scamshield/extension build` produces `apps/extension/dist`.
  - Release: bump the version in `apps/extension/package.json` and `manifest.json`, run `pnpm --filter @scamshield/extension package` (output in `apps/extension/release/*.zip`, gitignored), then `git tag v1.0.x`, then `gh release create v1.0.x <copy named scamshield-extension.zip> --latest`. Update the version mentions in README.md and docs/SUBMISSION.md.
  - WhatsApp mock: `serve:mock`.
- **Deploy:**
  - Web: `.\scripts\dev\deploy-clean.ps1`. It builds **origin/main** in the worktree `D:\dev\scamshield-deploy`, copies the env files in, runs `scripts/check-no-secrets.mjs`, then deploys Hosting. Commit and push first. Don't redirect its stderr.
  - Remote Config: `firebase deploy --only remoteconfig --project scamshield-drgth`.
  - Rules: `--only firestore`.
- **Dev Chrome (kept running):** port **9222**, profile `D:\dev\chrome-mcp-profile`. Gemini Nano is downloaded there; the flags are `prompt-api` = Enabled Multilingual and `prompt-api-multimodal-input` = Enabled.
  - Start it: `.\scripts\dev-chrome.ps1`.
  - If Nano hangs (`create()` never returns, or "service is not running"), close it via CDP `Browser.close` and relaunch.
  - **Tabs attached to the DevTools MCP don't see Nano AND don't run extension content scripts.** Use normal tabs through the scripts below for the Nano and extension paths. Use MCP tabs for the no-Nano path.

## Helper scripts
- **Repo-level (scripts/):**
  - `scripts/check-no-secrets.mjs [dist]`: fails if an App Check debug token is in a build.
  - `scripts/seed-reports.ts`: the 52 seed reports for /community (`--firestore`, `--check`, `--now`, `--from`).
  - `scripts/rules-tests/README.md`: the 99 Firestore rules emulator cases.
- **Browser and on-device (scripts/dev/, all over CDP to the dev Chrome on 9222):**
  - `page-shot.mjs <url> <png> [buttonText] [waitMs]`: normal tab, optional button click, screenshot.
  - `tab-eval.mjs <file>`: evaluate an expression in a normal localhost:5173 tab.
  - `cs-eval.mjs <url> <expr>`: evaluate in the extension's content-script world.
  - `ext-eval.mjs <id> <expr>`: evaluate in the service worker.
  - `offscreen-eval.mjs <id> <expr>`: evaluate in the offscreen document.
  - `load-ext.mjs <absPath>`: load an unpacked extension and print its id.
  - `uninstall.mjs <id>`: remove it.
  - `nano-check.mjs`: Nano availability and download.
  - `chrome-flags.mjs`: list and set chrome://flags.
- **Drivers and evaluation (scripts/dev/):**
  - `nano-eval.mjs`: the real-Nano fixture eval. Cloud is blocked and attempts are counted; results go to docs/eval/.
  - `mock-drive.mjs` and `gmail-drive.mjs`: drive the WhatsApp and Gmail mocks.
  - `shot.mjs <url> <png> [w] [h]`: plain screenshot.
  - `deploy-clean.ps1`: the clean deploy above.
- **Subagents** are defined in `.claude/agents/`: core-engineer, web-builder, extension-builder, qa-reviewer and deep-debugger. They never commit; the orchestrator commits with `git commit -F <file>`, adds explicit paths when agents run in parallel, and gates on exit codes.

## Open problems and known limits
- **QA6 P2s are still open** (docs/QA.md, "QA round 6"):
  - tap targets under 44 px (36 px buttons, 32 px chips);
  - secondary text at 13–15.5 px;
  - on phones the reading and Tab order is message first;
  - /history headings skip a level;
  - a failed cloud check replaces the red quick verdict with grey, and when offline the copy says "only masked text was sent";
  - with the on-screen keyboard at 390×420, the dialog's Send button is out of view;
  - open dialogs don't lock page scroll;
  - the extension doesn't announce the on-device upgrade;
  - at 768 the empty slip is narrower than its column.
- **QA6 didn't cover:**
  - the extension popup, onboarding tab and Gmail card with assistive tech;
  - signed-in /family at phone widths;
  - a real screen reader (NVDA or Narrator).
- **Speed-pass candidates:**
  - The web build warns about a JS chunk over 500 kB (Firebase AI, Auth, Firestore). The landing page already loads no Auth, AI or Firestore. Split the /check, /community and /family chunks further.
  - Nano cold start after a browser restart is about 45 s.
  - Text verdicts take 13–57 s on a CPU-only laptop.
  - The screenshot check is about 18–24 s warm.
- **Nano's screenshot findings vary from run to run.** Sometimes it misses "14:72". The verdict is always "Check first", with a fixed next step.
- **SDK warning:** without Nano, the SDK logs one "service is not running" warning per masked cloud call (PREFER_ON_DEVICE checks availability each time). Left on purpose, because hybrid mode is a hackathon requirement.
- **Android app (next session): nothing exists yet.**
  - `packages/core` is pure TS and can be reused directly in a JS-based app; the adapters are the integration point.
  - Keep the privacy invariant: raw text on-device only; the cloud gets masked text only.
  - The hackathon track is Web/Chrome. Treat Android as an addition: it must not break the web submission or the judged repo.

## Needs human (details in docs/PROGRESS.md, "Needs human")
1. **Demo video:** the script and shot list are in docs/SUBMISSION.md. Link it on Devpost. Cloud quota is kept fresh for it from Mon 12:00 PKT.
2. **Devpost submission:** the text and judge testing instructions are in docs/SUBMISSION.md.
3. **Real-world checks:** real WhatsApp Web and Gmail with the extension; Google sign-in for /family; a fresh-profile Nano download on another laptop; **the Android on-device (Gemini Nano) path on a supported phone** (the emulator has no Nano).
4. **After judging:** revoke the App Check debug tokens "extension-release-judging (revoke after judging)" and "android-sideload-judging (revoke after judging)".
5. **Optional:** enforce App Check on Firestore, add a TTL on `joinCodes.expiresAt`, restrict the browser API key by API (docs/SECURITY.md).
(Billing: decided — stay on the free tier; SUBMISSION.md tells judges the cloud second opinion may be briefly unavailable at peak times.)

## What's running now
- core-engineer (9.1 shared Urdu labels). Emulator, Gradle, dev Chrome, dev servers: stopped.
- Deploy worktree `D:\dev\scamshield-deploy` kept for `deploy-clean.ps1`.
