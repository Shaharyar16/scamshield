# Handoff

_Rewrite this whole file at the end of every session (and when context gets long). Keep it under 60 lines._

**Last updated:** 2026-11-29 08:35 PKT by: orchestrator (Claude Code, Opus) — human asleep until "I'm here". Deadline: Mon Dec 1, 03:00 PKT (~42 h left).

## Current task
Phase 6 polish loop (PLAN 6i). QA round 3 is fixed, deployed and released. Next: QA round 4 (focus: real on-device paths in web + extension, the /judges walk, phone widths, copy), then fix → deploy.

## State (all committed + pushed; hosted is current at b1059c9)
- Hosted https://scamshield-drgth.web.app — App Check reCAPTCHA Enterprise (enforced on AI Logic), CSP, Remote Config live (prompt_version **v6**, cloud models flash-lite).
- /judges 2-minute tour uses the family emergency example (masking visible in step 2). Verified on-device on hosted: SCAM, 52.6 s, 0 bytes (docs/screenshots/hosted-judges-ondevice.png).
- Extension **v1.0.1** = GitHub Release latest (`releases/latest/download/scamshield-extension.zip`, 796,817 bytes, SHA-256 f195b10f…). Serialised Nano calls, 90 s budget from call start, late upgrade; high-risk links never re-enabled; honest popup counts. Verified on hosted /try/chat.html and /try/email.html (all "Checked on this laptop").
- Core: prompt v6; rule_floor calibration; strongest flags underlined first; missing strong signs appended; one link = one sign; default on-device timeout 90 s; duplicate rules removed. Accuracy 120/120 right direction, 113/120 exact, 0 safe→scam.
- Tests: core 149, web 108, extension 142+, e2e 34 (`pnpm e2e` needs `pnpm dev:web` on 5173 — running in background).
- QA: docs/QA.md rounds 1–3 (all P0/P1 fixed; round 3 P2s fixed except P2-12 = no change needed).
- Repo About website = hosted URL.
- Agents (idle, resumable): web-builder A (check/explain/judges/components), web-builder B (hood/community/practice/history/family/landing), extension-builder, core-engineer, docs agent.

## How to run things
- Dev Chrome (9222, D:\dev\chrome-mcp-profile): `.\scripts\dev-chrome.ps1`. **DevTools-MCP-attached tabs don't see Gemini Nano AND don't run extension content scripts** — use normal tabs via `node scripts/dev/page-shot.mjs <url> <png> [buttonText] [waitMs]`, `tab-eval.mjs`, `cs-eval.mjs`.
- Nano in the dev profile sometimes hangs after heavy use — restart the dev Chrome (`Browser.close` via CDP, then dev-chrome.ps1).
- Extension: bump version in apps/extension/package.json + manifest.json; `pnpm --filter @scamshield/extension package` → apps/extension/release/*.zip; release: tag v1.0.x, `gh release create vX <copy named scamshield-extension.zip> --latest`; update version mentions in README.md (lines ~9, 269, 442) and docs/SUBMISSION.md.
- Deploy web: `.\scripts\dev\deploy-clean.ps1` (builds origin/main in D:\dev\scamshield-deploy; don't redirect stderr). RC: `firebase deploy --only remoteconfig`.
- Commits: `git commit -F <file>`; gate on exit codes; when agents run in parallel, `git add` explicit paths.

## Needs human (details in PROGRESS.md)
1. Blaze billing (Gemini quota) before judging. 2. Real WhatsApp Web + Gmail check. 3. Google sign-in for /family end to end. 4. Fresh-profile Nano download check. 5. Demo video (script in docs/SUBMISSION.md). 6. Devpost submission. 7. After judging: revoke the release debug token.
