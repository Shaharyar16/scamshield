# Handoff

_Rewrite this whole file at the end of every session (and when context gets long). Keep it under 60 lines._

**Last updated:** 2026-11-29 04:50 PKT by: orchestrator (Claude Code, Opus)

## Current task
Phase 0 done. Next: **Phase 0.5 — context docs** (`docs/modules/*.md`, `docs/features/*.md`), then Phase 1.

## State
- Repo https://github.com/Shaharyar16/scamshield (public, Apache-2.0). Firebase project `scamshield-drgth`.
- `apps/web/.env.local` + `apps/extension/.env.local` exist (gitignored) with Firebase config + `VITE_APPCHECK_DEBUG=true` + a registered `VITE_APPCHECK_DEBUG_TOKEN`.
- Console done by human: AI Logic (Gemini Developer API), Auth (Anonymous + Google), App Check debug token registered (enforcement OFF).
- Verified: anonymous auth, real cloud call (`gemini-3.5-flash`, ONLY_IN_CLOUD), Firestore rules accept masked / reject unmasked. Check script: `apps/web/src/dev/setupChecks.ts` — run in the page: `(await import('/src/dev/setupChecks.ts')).runSetupChecks()`.
- Core adapters now: `isOnDeviceAvailable`, `runOnDevice` (ONLY_ON_DEVICE, raw text OK), `runHybrid` (PREFER_ON_DEVICE, masked only), `runCloud` (ONLY_IN_CLOUD, masked only). See PROGRESS.md Decisions.

## How to run things
- Dev Chrome (persistent profile, port 9222): `.\scripts\dev-chrome.ps1` — must be running before using the DevTools MCP (MCP uses `--browserUrl`, project-local config).
- Web dev server: `pnpm dev:web` → http://localhost:5173
- Checks: `pnpm typecheck; pnpm test; pnpm build`

## Half-done work
None.

## Next step
Write `docs/modules/` (core, web, extension, firebase, design-system) and all `docs/features/` specs, commit, push. Then Phase 1 in PLAN.md.

## Open problems / risks
- **Nano still downloading** in the dev profile. Check: open a normal tab via raw CDP (see scratchpad `nano-check.mjs` pattern) or `LanguageModel.availability()`.
- **DevTools-MCP-attached tabs report `LanguageModel.availability() = "unavailable"`** even in the page's main world, while ordinary tabs on the same origin (localhost:5173) report `downloading`. Tooling quirk, not an app bug. Re-test after download; if it persists, verify on-device paths through raw CDP tabs or Playwright with the same profile.
- ✅ Resolved: **Prompt API works in the extension** — probe extension reported `LanguageModel.availability()` = `downloading` (same as web tabs) in the MV3 service worker, an offscreen document (reason `WORKERS`) and an extension page. Offscreen stays the plan (DOM available for Firebase SDK).
- ✅ Automated extension testing: `node scripts/dev/load-ext.mjs <abs dist path>` (CDP `Extensions.loadUnpacked`, needs dev Chrome's `--enable-unsafe-extension-debugging`) → prints id; `node scripts/dev/ext-eval.mjs <id> "<expr>"` evaluates in the SW; `--page <path> "<expr>"` in an extension page. `scripts/dev/nano-check.mjs` (env URL, CDP) checks availability in a normal tab; `scripts/dev/chrome-flags.mjs list|set`.
- ✅ Resolved: the **web** Prompt API is exposed without flags in a fresh Chrome 158 profile (`downloadable` on localhost, example.com, google.com) → judges need no flags/origin trial.
- Hosted App Check needs a real provider (reCAPTCHA Enterprise or v3 site key) — debug token must never ship in the hosted build. Needs human.
