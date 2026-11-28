# Handoff

_Rewrite this whole file at the end of every session (and when context gets long). Keep it under 60 lines._

**Last updated:** 2026-11-29 ~06:45 PKT by: orchestrator (Claude Code, Opus) — human asleep until "I'm here"

## Current task
Phase 1/2 in parallel. Running agents: web-builder (web shell + shared components + model status hook), extension-builder (WhatsApp card on a local mock + popup), core-engineer (7+ digit masking, `looksMaskedForUpload`, second-opinion stage/reportTo).
Next after the web shell lands: `/check` + `/check/explain` (Tier 1), then landing, then hosting deploy.

## State (all committed + pushed)
- Phase 0 ✅, Phase 0.5 ✅ (docs/modules/*, docs/features/* — 19 specs).
- Core ✅ 79 fixtures, 45 tests, stage-0 97.5% right direction, PII masking 100% (see docs/modules/core.md).
- Firestore rules hardened + deployed (99/99 emulator cases, scripts/rules-tests/README.md). Remote Config template deployed.
- Extension foundation ✅ (offscreen inference verified on real web.whatsapp.com tab, on-device).
- **Gemini Nano is downloaded** in `D:\dev\chrome-mcp-profile` (available). Real latency: 35 s cold, 10–17 s warm (CPU-only laptop). Cloud second opinion ~13–48 s.
- Privacy: raw text only via guarded ONLY_ON_DEVICE (`runOnDevice`); hybrid/cloud get masked text only. Hosted build never contains the App Check debug token (`scripts/check-no-secrets.mjs`, `pnpm run ship`).

## How to run things
- Dev Chrome (port 9222): `.\scripts\dev-chrome.ps1`. DevTools MCP attaches to it. **MCP-attached tabs report LanguageModel "unavailable"** (tooling quirk) — for on-device checks use `node scripts/dev/tab-eval.mjs <file-with-expression>` (normal tab on localhost:5173) or the extension helpers.
- Extension: build → `node scripts/dev/load-ext.mjs <abs dist>` → `ext-eval.mjs`, `offscreen-eval.mjs`, `cs-eval.mjs`, `shot.mjs`, `uninstall.mjs` (scripts/dev/).
- Web: `pnpm dev:web` (5173). Deploy: `pnpm run ship` (build → secret check → firebase deploy hosting/firestore/remoteconfig).
- Checks: `pnpm typecheck; pnpm test; pnpm build`. Core accuracy: `pnpm --filter @scamshield/core accuracy`.

## Half-done work
Whatever the three running agents return — integrate, run checks, commit.

## Next steps (in order)
1. Integrate web shell → launch web-builder for `/check` (check-message.md) incl. warm-up on focus, instant stage-0 preliminary result, honest elapsed-time state; then `/check/explain`.
2. Landing page (landing.md) → first Hosting deploy → record URL in README/PROGRESS.
3. App Check wiring status in app-check.md; qa-reviewer at end of Tier 1; fix P0/P1.
4. Tier 2 in PLAN order.

## Open problems / risks
- No reCAPTCHA key → hosted App Check off (Needs human). Extension release zip would contain a debug token (Needs human: separate token).
- Real WhatsApp Web / Gmail DOM can't be tested without a logged-in phone (Needs human); built against a mock.
- Nano latency on CPU — UX must make waiting honest and short-feeling.
