# Handoff

_Rewrite this whole file at the end of every session (and when context gets long). Keep it under 60 lines._

**Last updated:** 2026-11-29 ~09:00 PKT by: orchestrator (Claude Code, Opus) — human asleep until "I'm here"

## Current task
Tier 2 finishing + Tier 3 in parallel. Running agents (non-overlapping files):
- web-builder A (/check side): save checks to history → report flow → Remote Config wiring → screenshot check.
- web-builder B: /practice and /family (pages/practice/**, pages/family/**, lib/practice*, lib/family*).
- extension-builder: link hover check → Remote Config in offscreen → large text → family alerts.
- core-engineer: fixtures to 110+, real-Nano eval harness `scripts/dev/nano-eval.mjs` (full run in progress).
Then: qa-reviewer on Tier 1+2 → fix P0/P1 → redeploy → Phase 5.

## State (committed + pushed unless noted)
- **Hosted:** https://scamshield-drgth.web.app — live, App Check reCAPTCHA Enterprise (site key 6Ldmijcu…), AI Logic enforcement ON; verified masked cloud check 2.0 s. Deploy with `.\scripts\dev\deploy-clean.ps1` (builds origin/main in `D:\dev\scamshield-deploy`, secret check, deploys hosting).
- Web: shell, /check, /check/explain, landing (try box), /under-the-hood, /privacy, /community (live Firestore + 12 seeds), /history (IndexedDB).
- Extension: offscreen inference, WhatsApp card + popup, onboarding, Gmail — all verified on local mocks with real Nano (real WhatsApp/Gmail need a human).
- Core: 120 fixtures (in progress), calibration, sanitizer, 100+ tests; docs/modules/core.md has accuracy.
- Firestore rules hardened + deployed; Remote Config template deployed.

## How to run things
- Dev Chrome (9222, profile D:\dev\chrome-mcp-profile, Nano downloaded): `.\scripts\dev-chrome.ps1`. MCP-attached tabs report Nano "unavailable" (tooling quirk) — use `node scripts/dev/tab-eval.mjs <file>` for on-device checks.
- Extension: `pnpm --filter @scamshield/extension build:dev`, `serve:mock` (http://localhost:5199/whatsapp-mock.html, gmail-mock.html), `node scripts/dev/load-ext.mjs <abs dist>`; helpers in scripts/dev/.
- Web dev: `pnpm dev:web` (5173). Checks: `pnpm typecheck; pnpm test; pnpm build`.
- Commit messages: use `git commit -F <file>` (PowerShell 5.1 mangles quotes).

## Next steps
1. Integrate each agent's result (commit only that agent's files; others may be mid-edit).
2. qa-reviewer (Tier 1+2): screenshots vs design, a11y, privacy → docs/QA.md → fix P0/P1.
3. Phase 5: README (architecture SVG, setup, testing, hosted URL), docs/SUBMISSION.md, Lighthouse, security pass, tag v1.0.0.

## Needs human (also in PROGRESS.md)
- Real WhatsApp Web + Gmail selector check with a phone/test inbox; real first-time Nano download in a fresh profile; Google sign-in for /family; extension release zip debug token; demo video.
