# Handoff

_Rewrite this whole file at the end of every session. Written for a FRESH session that has read only CLAUDE.md._

**Last updated:** 2026-11-29 11:50 PKT by: orchestrator (Claude Code, Opus), at the end of the overnight build session. The human is back. Deadline: **Mon Dec 1, 03:00 PKT** (Nov 30, 2:00 PM PT), about 39 h left.

## Where things stand
- **Everything is committed and pushed** to https://github.com/Shaharyar16/scamshield (main). The working tree is clean.
- **Hosted web app:** https://scamshield-drgth.web.app, at 09f4430. This is the current app code; later commits are docs and the version bump only.
  - App Check: reCAPTCHA Enterprise, ENFORCED on AI Logic (not on Firestore or Auth).
  - Strict CSP (firebase.json; `connect-src` includes `data: blob:` for the SDK's image fetch).
  - Remote Config is live: prompt_version **v7**, cloud_model_fast and cloud_model_deep both **gemini-3.5-flash-lite**, escalation_threshold, cloud_escalation_enabled, scam_keywords_extra, community_enabled.
- **Chrome extension:** **v1.0.5** is the latest GitHub Release. Stable link: `https://github.com/Shaharyar16/scamshield/releases/latest/download/scamshield-extension.zip` (798,058 bytes, SHA-256 01ff684d…). It is built with a separate, revocable "release" App Check debug token.
- **Judge path:**
  - `/judges` is a 2-minute tour, linked first from the README and docs/SUBMISSION.md.
  - Practice pages for the extension: `/try/chat.html` and `/try/email.html`.
  - All checks run on-device on the dev laptop. Hosted on-device tour check: 42.9 s, 0 bytes sent.
- **Quality:**
  - **Tests:** core 168, web 136, extension 162 (466 unit tests), and **40 Playwright e2e**. These include a production-CSP spec, a live-regions spec and an axe suite. Privacy audit tests: `apps/web/src/lib/privacyAudit.test.ts`, `apps/extension/test/privacyAudit.test.ts`.
  - **QA:** six rounds in docs/QA.md. All P0/P1 are fixed, except QA5-P0-01 (the demo video, which needs a human).
  - **Security:** privacy re-audit in docs/SECURITY.md.
  - **Real Gemini Nano eval, prompt v7, 120 fixtures:** 120/120 right direction, 110/120 exact, 0 safe→scam, p50 13.3 s / p90 25.5 s, CPU-only laptop (docs/eval/, README).
- **Status of every feature:** docs/PLAN.md (all ticked except 6i, the ongoing QA loop) and the Status section of each docs/features/*.md.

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
1. **Blaze billing** on Firebase project `scamshield-drgth`, plus a budget alert, before judging. The free Gemini tier is about 20 requests a day for flash; we use flash-lite with a 429 fallback, but judges could still hit the limit.
2. **Demo video:** the script and shot list are in docs/SUBMISSION.md. Link it on Devpost; the README says "link on the Devpost page".
3. **Devpost submission:** the text and judge testing instructions are in docs/SUBMISSION.md.
4. **Real-world checks:**
   - real WhatsApp Web and Gmail with the extension;
   - Google sign-in for /family end to end;
   - a fresh-profile Gemini Nano download on another laptop.
5. **After judging:** revoke the App Check debug token "extension-release-judging (revoke after judging)" (console, then App Check, then Manage debug tokens).
6. **Optional:** enforce App Check on Firestore, add a TTL on `joinCodes.expiresAt`, and restrict the browser API key by API (docs/SECURITY.md).

## What's running now
- **Dev Chrome:** port 9222, profile `D:\dev\chrome-mcp-profile`, one blank tab, no extension loaded. Left running on purpose.
- **Stopped:** the web dev server (5173), the MCP-launched Chrome, all subagents and all helper tabs.
- **Deploy worktree:** `D:\dev\scamshield-deploy` is kept, because `deploy-clean.ps1` reuses it.
