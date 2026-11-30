# Handoff

_Rewrite this whole file at the end of every session. Written for a FRESH session that has read only CLAUDE.md._

**Last updated:** 2026-11-30 13:30 PKT by the orchestrator (Claude Code, Opus), during the overnight run while the human sleeps. Deadline: **Tue Dec 1, 03:00 PKT**. **Feature freeze: Mon 16:00 PKT. Nothing new after 14:00**; 14:00–16:00 only fixes, screenshots, docs accuracy, final release + deploy, full gates. **No real cloud calls from Mon 12:00 PKT** unless the human asks. The human is away: never ask, log under "Needs human".

## Current state
- **Latest release v1.0.13 (13:28), web deployed from 3646259.** Assets: lite 3fad8f02…, full a71d8fd8…, extension d65b2a9f…. v1.0.13 = weak signs never warn (core `RISK_SIGNALS` / `HeuristicResult.risk`, calibration `weak_only`, extension `gateVerdict`), contact_number sign (BISP prize + "WhatsApp us at <number>" = scam), +150 safe red-team chats (redteam.json now 421), card aligned to the bubble (`alignCardToBubble`), Urdu second-opinion guard, ad-blocker messages. Gates: core 258, web 162, extension 286, e2e 67/67, Android :core 65 + parity current. Nothing unreleased.
- Real-world results so far (docs/QA.md "Real-world retest"): App Check OK; Urdu Explain fixed (awaiting the human's one verification call); ad blocker handled; P0 false alarm fixed; card clipping fixed on the mock only.
- **Latest release v1.0.12** (06:15), web deployed. Assets: scamshield-android-lite.apk (15cdbe40…), scamshield-android.apk (f79eb1ec…), scamshield-extension.zip 1.0.12 (ca50198f…). v1.0.12 = second opinion in the UI language (QA8B-P2-09) + popup diagnostics/counters. v1.0.11 = All three latest/download links were checked. Nastaliq fixes + PWA. v1.0.10 (04:20) = the overnight features.
- **Done tonight:**
  - 2a chat-list row markers (extension);
  - 9.2b learned check (gate CLOSED, evaluation only, all 3 surfaces);
  - 9.3 ask family (all 3);
  - 9.4 scam waves (all 3, Remote Config template v12);
  - QA round 9: P1s fixed (docs/QA.md);
  - video script on the J7 Prime;
  - docs/MORNING.md written: checklist, probes, needs-you list.
- **Gates:** core 247, web 151, extension 272, e2e 60/60, Android :core 63 / full 198 / lite 199 + parity (8 generators). Android 1.0.10 upgrades over 1.0.9 with history kept (Room v2 migration, emulator-verified).
- **Real cloud calls since Nov 29 12:40:** 3 by the orchestrator (none tonight); the human made a few at 10:37 on the hosted site.
- **Gates 10:55:** core 253, web 162, extension 283, Android :core parity 8/8, e2e ad-blocker 3/3.

## Next (in order)
0. **Unreleased on main since v1.0.12 (web already deployed):** real-world fixes 10:55 (Urdu second opinion guard `packages/core/src/urduReply.ts` + Kotlin `UrduReply.kt`; ad-blocker calm failures, e2e/ad-blocker.spec.ts; docs/QA.md "Real-world retest"). The human verifies Urdu with ONE real call. Also QA10 fixes. Scam waves exclude seeded example reports (extension + Android need the final release); docs numbers, permissions and the built-during list. QA round 10 (final, Opus) is in docs/QA.md: P1-01 App Check is a human check; the P2s are open.
1. Phase 9 is COMPLETE (9.1c + 9.5 done). The PWA service worker is apps/web/public/sw.js: network-first app shell, static pages never replace the shell.
2. When the human reports real WhatsApp / phone results: fix fast (chat-list selectors from probe 1, Gmail from probe 2), then the final release.
3. 14:00–16:00: final screenshots, README/SUBMISSION/judges accuracy, final release + deploy, full gates.
4. The human's phone (SM-G610F, serial 52035f5df05ba343): when connected, run `adb -s 52035f5df05ba343 install -r apps/android/release/scamshield-android.apk` (full) and launch it.

## Open P2s
- QA7 01/02/04/07/09/10.
- QA9 P2s (docs/QA.md).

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
