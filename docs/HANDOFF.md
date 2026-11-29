# Handoff

_Rewrite this whole file at the end of every session. Written for a FRESH session that has read only CLAUDE.md._

**Last updated:** 2026-11-29 ~14:50 PKT — PAUSED at the human's request (laptop on battery) by the orchestrator (Claude Code, Opus). Deadline: **Mon Dec 1, 03:00 PKT**. Feature freeze: **Mon 16:00 PKT** (moved earlier by the human). From **Mon 12:00 PKT** make no real cloud calls (demo-video day). The human is treated as away: never ask, log under "Needs human".

## Current run (human's brief, 2026-11-29)
Goal: Grand Prize ("strong consideration" for multi-platform). Track A = Android app (Phase 7), Track B = speed pass (Phase 8). Usage policy: Opus agents for building and privacy-sensitive work, Sonnet `helper` for chores, **max 2 subagents in parallel, 1 while the emulator runs**, no Fable. Free tier only, never enable anything paid; stub the cloud in tests; real cloud calls only to verify a feature (running count in PROGRESS.md "Cloud quota policy"); on a 429 switch to stubs.

## Where things stand
- **Phase 8 speed pass: DONE and shipped.** Streamed ONLY_ON_DEVICE verdict: real-Nano 120 fixtures, verdict on screen p50 6.1 s / p90 8.3 s (was 13.3 / 25.5), 0 safe→scam (docs/eval/phase8-speed.md). Hosted (deploy-clean from f9829c5+), **extension v1.0.6** is the latest GitHub Release (zip SHA-256 4f190f25…, 799,007 bytes; tag at f9829c5, version bump in dbc0db4). Prompt still v7.
- **Phase 7 Android (apps/android):** 7.0 toolchain, 7a core port (parity 120/120 + screenshot parity, PII tripwire), 7b Check screen + masked Explain + fake cloud, 7c SMS warnings, 7d share text/image + screenshot check (Nano: single Bitmap; no Nano: ML Kit on-device OCR → masked text) are committed. **Emulator-verified:** SMS → private warning notification → tap → full check with consent sheet → masked cloud (fake and 1 real call, App Check debug token works).
- **Android since the pause:** 7e notification listener (9aaaf19), 7f-1 navigation/History (masked only)/Privacy/Under the hood (091de26), 7f-2 community board, masked report flow, family alerts, Remote Config (8fb111c; live test docs deleted). Core link-domain masking fix (b2d60ac, hosted). Family dashboard label for phone alerts (b0aa3ce).
- **In progress:** 7g onboarding (android-builder, emulator running).
- **IMPORTANT — don't deploy the web app until the APK is published:** 6ef0369 adds "Get the Android app (APK)" on the landing page and /judges, pointing at `releases/latest/download/scamshield-android.apk`, which 404s until the GitHub release has that asset.
- **Next:** finish 7h (QA7 fixes) → 7i release → Phase 9 (PLAN.md; freeze Mon 16:00 PKT). Earlier plan: 7g2 sample scam (human request) → 7h qa-reviewer on Android (Sonnet), fix P0/P1 → 7i: a sideload "judge" release build (fake cloud off, App Check debug provider seeded with the registered android token — release builds currently get an EMPTY token, so this needs a build type/flavor), signed (debug keystore OK, documented), `scamshield-android.apk` + extension v1.0.7 (masking fix) in ONE GitHub release v1.0.7 so both latest/download links work; then run e2e and deploy the web; README/SUBMISSION/architecture SVG with three surfaces.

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
- **Nothing** (paused): emulator killed, Gradle daemons stopped, no dev servers, no subagents, dev Chrome closed. Relaunch with `.\scripts\dev-chrome.ps1` (profile `D:\dev\chrome-mcp-profile`, port 9222, Nano already downloaded).
- **Deploy worktree:** `D:\dev\scamshield-deploy` is kept, because `deploy-clean.ps1` reuses it.
