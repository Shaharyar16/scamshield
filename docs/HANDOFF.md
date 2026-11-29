# Handoff

_Rewrite this whole file at the end of every session (and when context gets long). Keep it under 60 lines._

**Last updated:** 2026-11-29 ~07:00 PKT by: orchestrator (Claude Code, Opus) — human asleep until "I'm here". Deadline: Mon Dec 1, 03:00 PKT.

## Current task
Phase 5/6 polish. Running agents:
- web-builder A: full visual QA vs docs/design at 1440/390, fixing differences (owns apps/web/** now).
- web-builder B: security pass → docs/SECURITY.md (rules auditor, secret/PII sweep, CSP review; firebase.json only if verified).
- extension-builder: re-shoot old ext screenshots, welcome icon, ext P2s, bump version to 1.0.0.
Next: qa-reviewer round 2 on everything → fix P0/P1/P2 → redeploy → tag v1.0.0 + GitHub Release v1.0.0 with the zip.

## State (all committed + pushed; hosted is current as of 72f4cb2)
- Hosted https://scamshield-drgth.web.app — App Check reCAPTCHA Enterprise, AI Logic enforced. Verified 07:00: quick look (0 bytes) → confirm dialog with exact masked text → masked cloud verdict 2.7 s.
- Tier 1, 2, 3 all built (web + extension). PLAN.md: only visual QA, security, Lighthouse/perf, v1.0.0 tag open.
- Extension release: GitHub Release v0.9.0 `scamshield-extension.zip` (stable link releases/latest/download/scamshield-extension.zip, used by the landing page). Built with `pnpm --filter @scamshield/extension package` (uses VITE_APPCHECK_DEBUG_TOKEN_RELEASE — a separate registered token, revoke after judging).
- Core: 120 fixtures, 116 tests; real Nano eval 95% right direction (full run), safe→scam 5→0 after calibration (targeted re-run). Prompt version v4 (Remote Config template + web + extension defaults all v4 — keep in sync).
- Privacy: ask-before-cloud ON by default when Nano isn't available; residual-name warnings with Hide it; tracked-adapter tripwire; Firestore rules hardened (99/99 emulator cases).
- Tests: core 116, web 98, extension 119, e2e 30 (Playwright: `pnpm e2e`, needs `pnpm dev:web` running; cloud stubbed).
- Gemini free-tier quota is tight (flash ~20/day): both cloud models default to flash-lite via Remote Config; 429 fallback. Billing = Needs human.

## How to run things
- Dev Chrome (9222, D:\dev\chrome-mcp-profile, Nano downloaded): `.\scripts\dev-chrome.ps1`. MCP-attached tabs report Nano "unavailable" (tooling quirk) — use `node scripts/dev/tab-eval.mjs <file>` for on-device checks; extension helpers in scripts/dev/.
- Deploy web: `.\scripts\dev\deploy-clean.ps1` (don't redirect stderr). Remote Config: `firebase deploy --only remoteconfig`.
- Commits: `git commit -F <file>`; gate on exit codes, not grep.

## Needs human (details in PROGRESS.md)
1. Blaze billing (Gemini quota) before judging. 2. Real WhatsApp Web + Gmail check (phone/test inbox). 3. Google sign-in for /family end to end. 4. Fresh-profile Nano download check. 5. Demo video. 6. After judging: revoke the release debug token.
