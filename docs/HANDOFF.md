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
- Unknown whether the **web** Prompt API works without flags in judges' Chrome 158 (we enabled `prompt-api`). Test with a fresh profile; if gated, the hosted site needs a Prompt API origin-trial token (Needs human) — the extension path is unaffected (Prompt API shipped for extensions).
- Hosted App Check needs a real provider (reCAPTCHA Enterprise or v3 site key) — debug token must never ship in the hosted build. Needs human.
