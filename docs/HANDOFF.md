# Handoff

_Rewrite this whole file at the end of every session (and when context gets long). Keep it under 60 lines._

**Last updated:** 2026-11-29 09:40 PKT by: orchestrator (Claude Code, Opus) — human asleep until "I'm here". Deadline: Mon Dec 1, 03:00 PKT (~41 h left).

## Current task
Phase 6 polish loop (PLAN.md bottom, 6i): **QA round 3 running** (qa-reviewer, hosted app + extension on /try pages; findings → docs/QA.md "Round 3", screenshots docs/screenshots/qa3/). Next: fix P0/P1/P2 with web/extension agents → typecheck/test/build/e2e → commit → `deploy-clean.ps1` → re-verify hosted.

## State (all committed + pushed)
- Hosted https://scamshield-drgth.web.app is at 8efe120 (/judges tour live). 03e8bfe (heading focus ring CSS) is pushed but NOT yet deployed — ships with the QA3 fixes.
- New: **/judges** 2-minute guided tour (5 steps, Nano status card, "what's real and what's an example"), linked from landing, footer, More menu, phone menu. Spec docs/features/judges.md.
- Verified hosted /check ON-DEVICE in a normal tab: BISP scam → SCAM, 4 flags, 47 s on CPU, 0 bytes sent (docs/screenshots/hosted-check-ondevice.png).
- Extension: GitHub Release **v1.0.0** `scamshield-extension.zip` (stable link releases/latest/download/scamshield-extension.zip). Verified on https://scamshield-drgth.web.app/try/chat.html.
- Tests: core 133, web 102, extension 134, e2e 33 (`pnpm e2e` needs `pnpm dev:web` on 5173 — currently running in background).
- PLAN: everything ticked except 6i (the loop itself).
- Agents (idle, resumable): web-builder A (check/explain/hood/privacy/landing/judges/components/styles/layout), web-builder B (practice/history/community/family), extension-builder, core-engineer, docs agent.

## How to run things
- Dev Chrome (9222, D:\dev\chrome-mcp-profile): `.\scripts\dev-chrome.ps1`. **DevTools-MCP-attached tabs don't see Gemini Nano AND don't run extension content scripts** — use normal tabs via `node scripts/dev/page-shot.mjs <url> <png> [buttonText] [waitMs]`, `tab-eval.mjs`, `cs-eval.mjs`.
- Nano in the dev profile sometimes hangs after heavy use — restart the dev Chrome (`Browser.close` via CDP, then dev-chrome.ps1).
- Extension: `pnpm --filter @scamshield/extension package` → apps/extension/release/*.zip; load with `node scripts/dev/load-ext.mjs <abs path>`; uninstall with `uninstall.mjs <id>`.
- Deploy web: `.\scripts\dev\deploy-clean.ps1` (builds origin/main in D:\dev\scamshield-deploy; don't redirect stderr). RC: `firebase deploy --only remoteconfig`.
- Commits: `git commit -F <file>`; gate on exit codes. New releases: tag v1.0.x, `gh release create ... scamshield-extension.zip` (keep the asset name).

## Needs human (details in PROGRESS.md)
1. Blaze billing (Gemini quota) before judging. 2. Real WhatsApp Web + Gmail check. 3. Google sign-in for /family end to end. 4. Fresh-profile Nano download check. 5. Demo video (script in docs/SUBMISSION.md). 6. Devpost submission. 7. After judging: revoke the release debug token.
