# Handoff

_Rewrite this whole file at the end of every session (and when context gets long). Keep it under 60 lines._

**Last updated:** 2026-11-29 07:25 PKT by: orchestrator (Claude Code, Opus) — human asleep until "I'm here". Deadline: Mon Dec 1, 03:00 PKT (~44 h left).

## Current task
**v1.0.0 is tagged and released.** Phase 6 polish loop (PLAN.md bottom): QA round 3 → fix → redeploy; judge-tour page; micro-interaction check.

## State (all committed + pushed; hosted is current as of 3d37fd6)
- Hosted https://scamshield-drgth.web.app — App Check reCAPTCHA Enterprise (enforced on AI Logic), strict CSP + security headers, Remote Config live (prompt_version v5, cloud models flash-lite).
- Extension: GitHub Release **v1.0.0** `scamshield-extension.zip` (stable link releases/latest/download/scamshield-extension.zip; built with the release-only debug token). Verified on the hosted practice chat https://scamshield-drgth.web.app/try/chat.html (card + underlines + link disabled in ~0.3 s via instant rules check).
- QA: round 1 (P0/P1 fixed), round 2 (0 P0, all P1 fixed) — docs/QA.md, docs/QA-round2-web.md. Security: docs/SECURITY.md.
- Tests: core 133, web 102, extension 134, e2e 30 (`pnpm e2e` needs `pnpm dev:web`).
- Core: 120 fixtures; Nano eval 95% right direction; calibration; on-device timeout 60 s → rules (never cloud); [HIDDEN_n] placeholder; PROMPT_VERSION single source in core (web + extension import it; keep remoteconfig.template.json in sync — extension test enforces).
- Agents (idle, resumable): web-builder A (owns check/explain/hood/privacy/landing/components/styles/layout), web-builder B (practice/history/community/family pages), extension-builder, core-engineer, docs agent.

## How to run things
- Dev Chrome (9222, D:\dev\chrome-mcp-profile): `.\scripts\dev-chrome.ps1`. **DevTools-MCP-attached tabs don't see Gemini Nano AND don't run extension content scripts** — use normal tabs via `node scripts/dev/page-shot.mjs <url> <png> [buttonText] [waitMs]`, `tab-eval.mjs`, `cs-eval.mjs`.
- Nano in the dev profile sometimes hangs after heavy use ("service is not running") — restarting the dev Chrome fixes it (`Browser.close` via CDP, then dev-chrome.ps1).
- Extension: `pnpm --filter @scamshield/extension package` → apps/extension/release/*.zip; load `apps/extension/dist` with `node scripts/dev/load-ext.mjs <abs path>`; uninstall with `uninstall.mjs <id>`.
- Deploy web: `.\scripts\dev\deploy-clean.ps1` (don't redirect stderr). RC: `firebase deploy --only remoteconfig`.
- Commits: `git commit -F <file>`; gate on exit codes. New releases: tag v1.0.x, `gh release create ... scamshield-extension.zip` (keep the asset name).

## Needs human (details in PROGRESS.md)
1. Blaze billing (Gemini quota) before judging. 2. Real WhatsApp Web + Gmail check. 3. Google sign-in for /family end to end. 4. Fresh-profile Nano download check. 5. Demo video (script in docs/SUBMISSION.md). 6. Devpost submission. 7. After judging: revoke the release debug token.
