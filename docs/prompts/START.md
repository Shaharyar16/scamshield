We're building ScamShield for the #BuildHybridAI hackathon (deadline: Mon Dec 1, 3:00 AM Pakistan time). This folder is the project root (on D:, Windows 11 — use PowerShell). Start by reading CLAUDE.md, docs/HANDOFF.md, docs/PLAN.md and docs/PROGRESS.md.

This run has three parts. In PART A and B I'm awake and you can ask me things. After I reply "done" at the end of PART B, I'm asleep: from then on never ask me anything and keep working until everything is finished.

━━━ PART A — Pre-flight check (do this first, quickly) ━━━
Check everything we need and show me ONE table: item | status ✅/❌ | what's needed. Fix whatever you can yourself; for anything that needs me, put it in a single numbered "Do this before you sleep" list.
1. Tools: Node ≥ 20, pnpm, git (user.name/email set), GitHub CLI logged in as Shaharyar16 with repo scope (`gh auth status`), Firebase CLI installed and logged in (`firebase login:list`), Chrome desktop ≥ 139, free space on C: ≥ 25 GB.
2. Claude Code setup:
   - Firebase plugin (agent skills + Firebase MCP server) installed and the MCP server connected. If missing: `claude plugin marketplace add firebase/agent-skills` then `claude plugin install firebase@firebase`.
   - Chrome DevTools MCP connected. If missing, add it. Configure it to use a PERSISTENT Chrome profile on D: (e.g. D:\dev\chrome-mcp-profile — check the chrome-devtools-mcp README for the right option) so a Gemini Nano download there survives restarts, and so the Prompt API flag (chrome://flags/#prompt-api-for-gemini-nano-multimodal-input) can be enabled in that profile.
   - The subagents in .claude/agents/ are recognized (core-engineer, web-builder, extension-builder, qa-reviewer, deep-debugger). Tell me if the Opus and Fable models are available to subagents; if Fable isn't, deep-debugger falls back to Opus (as CLAUDE.md says).
   - If an official Anthropic "frontend-design" skill/plugin is available to install, install it; otherwise skip.
   - Tell me if anything requires restarting Claude Code (and how to resume this exact session with `claude --continue`).
3. Gemini Nano: ask me to open chrome://on-device-internals in my normal Chrome and paste the model status. Also check it in the DevTools MCP Chrome profile; if it's not downloaded there, trigger the download now so it finishes overnight.
4. Power: the laptop must not sleep tonight. Show me the exact powercfg commands (never sleep when plugged in, lid close = do nothing) and run them after I say yes.

━━━ PART B — Setup (Phase 0 of docs/PLAN.md) ━━━
5. LICENSE: download the official Apache-2.0 text (https://www.apache.org/licenses/LICENSE-2.0.txt) to `LICENSE`; add "Copyright 2026 Shaharyar Zia" in README's License section.
6. GitHub: `git init -b main`; make sure .gitignore covers .env.local and nothing secret is staged; commit; `gh repo create scamshield --public --source . --remote origin --push --description "Private scam checker: Gemini Nano on your laptop, masked cloud second opinions. Firebase AI Logic hybrid inference."`; add topics (firebase, gemini-nano, chrome-extension, hybrid-ai, scam-detection); confirm GitHub detects the Apache-2.0 license.
7. `pnpm install`; update dependencies to the newest versions that work together (firebase ≥ 12.5). `pnpm --filter @scamshield/core test:node` must pass.
8. Firebase: create a project (`scamshield-<short random suffix>`), set `.firebaserc`, register a web app, write its config to `apps/web/.env.local` and `apps/extension/.env.local` (names from .env.example, both gitignored), create the default Firestore database (nearest region, e.g. asia-south1) and deploy firestore.rules. Use the Firebase MCP / skills where the CLI can't do it.
9. Give me the console clicks I must do, all in ONE list with direct links, then wait for me. At least: AI Services → AI Logic → Get started → Gemini Developer API; Authentication → Sign-in method → enable Anonymous and Google.
10. When I reply "done": verify each item for real (e.g. one actual cloud call through Firebase AI Logic from the web app in the DevTools MCP browser, anonymous sign-in works, Firestore rules deployed). Commit, push, update PROGRESS.md and HANDOFF.md. From this point I'm asleep.

━━━ PART C — Autonomous overnight build (no questions from here on) ━━━
11. Context docs first (Phase 0.5 of PLAN.md). Create detailed, accurate docs that any future session or subagent reads before working:
   - `docs/modules/`: core.md, web.md, extension.md, firebase.md, design-system.md — architecture, files, interfaces, conventions, verified API notes, gotchas.
   - `docs/features/`: one file per feature in Tiers 1–3 of CLAUDE.md (e.g. check-message.md, second-opinion.md, landing.md, whatsapp-warning.md, extension-popup.md, app-check.md, screenshot-check.md, history.md, report-flow.md, community-board.md, remote-config.md, privacy-settings.md, under-the-hood.md, onboarding.md, gmail.md, practice.md, family-circle.md, link-check.md, large-text.md). Each has: user story, flow and every UI state, which design reference to match, data/API contracts, privacy notes, acceptance criteria, test cases using the fixtures, and a Status section.
   Commit and push.
12. Then build through docs/PLAN.md in order, tier by tier, as the orchestrator described in CLAUDE.md:
   - Delegate to the subagents in .claude/agents/ when it speeds things up: core-engineer, web-builder and extension-builder on Opus, in parallel only on non-overlapping files. Give each a brief naming the feature spec, the files it may touch and the acceptance criteria. Do small tasks yourself.
   - Use deep-debugger (Fable) ONLY for a hard blocker that survived two serious attempts (e.g. Prompt API not reachable in the extension). If Fable isn't available, use Opus.
   - After agents return: run `pnpm typecheck && pnpm test && pnpm build`, fix integration problems, check it in the browser with Chrome DevTools MCP, save screenshots to docs/screenshots/, commit, push, update PLAN.md, PROGRESS.md and the feature spec's Status.
   - At the end of every tier: run qa-reviewer, fix all P0 and P1 items in docs/QA.md, redeploy to Firebase Hosting.
13. Rules for the whole night: follow CLAUDE.md (privacy invariant, design system, autonomy rules, hard limits). Verify API names against current docs instead of guessing. If something needs me, log it under "Needs human" in PROGRESS.md, work around it, and move on — never sit idle, never stop early. Rewrite docs/HANDOFF.md after every task so a fresh session could continue instantly. If your context gets long, update HANDOFF.md, then re-read CLAUDE.md, HANDOFF.md and PLAN.md and continue.
14. When everything in PLAN.md is done (including Phase 5: visual QA, accessibility, security, README, docs/SUBMISSION.md), keep polishing the demo path: landing → /check with a scam → explain → WhatsApp warning → popup → under the hood.
15. Finally, put a summary at the top of PROGRESS.md: what's finished, the hosted URL, what I must do when I wake up (in order), and known issues.

Start PART A now.
