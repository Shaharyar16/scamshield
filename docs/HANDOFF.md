# Handoff

_Rewrite this whole file at the end of every session (and when context gets long). Keep it under 60 lines._

**Last updated:** 2026-11-29 11:15 PKT by: orchestrator (Claude Code, Opus) — human asleep until "I'm here". Deadline: Mon Dec 1, 03:00 PKT (~40 h left).

## Current task
Phase 6 polish loop (PLAN 6i). QA rounds 3–5 and a privacy/security re-audit are fixed, deployed (14d876c) and released (extension v1.0.4). Next: QA round 6 (phone widths + screen-reader deep pass on web and extension), fix, deploy.

## State (all committed + pushed; hosted is current at 14d876c)
- Hosted https://scamshield-drgth.web.app — App Check reCAPTCHA Enterprise (enforced on AI Logic), CSP, Remote Config live (prompt_version **v7**, cloud models flash-lite).
- /judges 2-minute tour uses the family emergency example (masking visible in step 2). Verified on-device on hosted: SCAM, 52.6 s, 0 bytes (docs/screenshots/hosted-judges-ondevice.png).
- Extension **v1.0.4** = GitHub Release latest (`releases/latest/download/scamshield-extension.zip`, 797,917 bytes, SHA-256 eaa00915…). Scam verdict disables every link; serialised Nano calls, 90 s budget, late upgrade; always asks before the cloud; honest popup.
- Hosted screenshot check verified on-device: 24.4 s, real findings (docs/screenshots/hosted-screenshot-ondevice.png). Prod-CSP e2e guards the CSP. Verified on hosted /try/chat.html and /try/email.html (all "Checked on this laptop").
- Core: prompt v7; reconcileFlags; rule_floor (fee/money or PIN/CNIC + scam link) and low_risk_link calibration; strongest flags underlined first; missing strong signs appended; one link = one sign; default on-device timeout 90 s; duplicate rules removed. Accuracy 120/120 right direction, 113/120 exact, 0 safe→scam.
- Tests: core 168, web 134, extension 160, e2e 38 (incl. prod-CSP spec on vite preview :4173; `pnpm e2e` needs `pnpm dev:web` on 5173 — running in background). Privacy audit tests: privacyAudit.test.ts in web + extension.
- QA: docs/QA.md rounds 1–5 (all P0/P1 fixed except QA5-P0-01 demo video = human). Privacy re-audit: docs/SECURITY.md. Real-Nano eval v7: 120/120 right direction, 0 safe→scam, p50 13.3 s (docs/eval/, README).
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
