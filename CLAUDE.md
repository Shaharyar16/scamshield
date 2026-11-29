# ScamShield — project brain

## Session start protocol (every session, every agent)

1. Read this file fully.
2. Read `docs/HANDOFF.md` — exactly where the last session stopped and what to do next.
3. Read `docs/PLAN.md` (task checklist) and the last entries of `docs/PROGRESS.md`.
4. Read the module doc(s) in `docs/modules/` and the feature spec(s) in `docs/features/` for the task you're about to do.
5. Continue from the first unchecked task in PLAN.md (or the "Next" in HANDOFF.md).

**Session end protocol:** before stopping, or whenever context is getting long, rewrite `docs/HANDOFF.md` (current task, what's half-done with file paths, what's verified, exact next step, open problems) and update the "Status" section of every feature spec you touched. Commit and push.

## Docs map

| File | What it holds |
|---|---|
| `docs/HANDOFF.md` | Where the last session left off. Always current. |
| `docs/PLAN.md` | Ordered task checklist with phases and tiers. |
| `docs/PROGRESS.md` | Log, decisions, "Needs human", status blocks. |
| `docs/modules/*.md` | One per module: `core`, `web`, `extension`, `firebase`, `design-system`. Architecture, files, interfaces, conventions, gotchas. |
| `docs/features/*.md` | One per feature: user story, UX flow and states, UI spec (which design file to match), data/API contracts, privacy notes, acceptance criteria, test cases, Status. |
| `docs/QA.md` | Findings from the qa-reviewer agent, prioritized P0/P1/P2. |
| `docs/design/` | Reference screens (HTML + PDF). The visual source of truth. |
| `docs/SUBMISSION.md` | Devpost text, video script, judge testing instructions (Phase 5). |

## What we are building

ScamShield is a private scam checker for chats. Gemini Nano checks incoming WhatsApp Web and Gmail messages **on the user's laptop**. Only messages that need a deeper look are sent to cloud Gemini, and only **after names, numbers and account details are masked on-device**.

Audience: everyday people in Pakistan (and anywhere) who get fake BISP/prize messages, "your wallet account is blocked" threats, fake courier fees, fake job offers, "family emergency" money requests from a new number, and fake payment screenshots. Many victims are older relatives, so the UI must be calm, plain and readable.

Entry for the Google **#BuildHybridAI 2026** hackathon (Devpost). Track: **Web/Chrome** (web app + Chrome extension, one codebase).
**Hard deadline: Nov 30, 2026, 2:00 PM PT = Mon Dec 1, 3:00 AM Pakistan time.** Commits after that are not judged.

## Hackathon requirements (all mandatory — never break these)

1. Built on **Firebase AI Logic** hybrid inference (web SDK `firebase/ai`, v12.5.0+), imported and **actually called at runtime**.
2. On-device model: **Gemini Nano via Chrome's Prompt API** (Chrome desktop 139+), with cloud fallback through the same SDK.
3. **App Check** integrated (reCAPTCHA Enterprise provider for web; debug tokens are accepted by the judges).
4. Public GitHub repo, **Apache-2.0 LICENSE** file at the root (must show in the repo's About section).
5. README must include: value proposition, how Firebase AI Logic hybrid inference is used, features, setup/run instructions, test instructions, and a summary of what was built during the hackathon.
6. **No secrets in the repo**: no API keys in committed files, no `.env.local`, no service account JSON, no real personal data. Firebase web config goes in `.env.local` (gitignored); `.env.example` documents the variables.
7. App must support English. Must run as shown in the demo video.
8. Hosted demo on Firebase Hosting (strongly encouraged — judges may not install anything).

Encouraged and used: Firebase Auth, Firestore, Remote Config, Hosting.

## Judging criteria (optimize for these)

- **Technological implementation** — how well the hybrid inference is used. Make the routing visible and correct.
- **Design** — a complete, coherent product, not a proof of concept. Every screen finished, empty/loading/error states designed.
- **Potential impact** — real problem, real audience, shown working.
- **Quality of idea** — on-device privacy gate + cloud second opinion is the core idea; keep it obvious.

## Architecture

```
scamshield/
  packages/core/      Pure TypeScript detection engine. No Firebase, no DOM. Unit-tested.
    src/heuristics.ts   Stage 0: instant pattern checks (links, money, urgency, credential asks)
    src/redact.ts       Masking/unmasking of personal data (CNIC, +92 phones, accounts, cards, emails, names)
    src/schema.ts       JSON schemas for structured output (on-device and cloud)
    src/prompts.ts      Prompts for the on-device verdict and the cloud second opinion
    src/router.ts       The hybrid pipeline, using injected model adapters
    test/               Fixtures (fake labelled messages) + tests
  apps/web/           React + Vite web app (hosted). Implements Firebase adapters for core.
  apps/extension/     Chrome MV3 extension. Content scripts + offscreen document for inference.
  docs/               Plan, progress log, design references, screenshots
  firebase.json, firestore.rules, remoteconfig.template.json
```

### The detection pipeline (core/router.ts)

1. **Stage 0 — quick look** (no AI): `heuristics.ts` scores the text. Clearly ordinary chat ("ok see you at 5") returns `safe` immediately with `source: "rules"`.
2. **Stage 1 — on-device verdict**: when Gemini Nano is available, raw text goes ONLY to a Firebase AI Logic model with `InferenceMode.ONLY_ON_DEVICE` (adapter `runOnDevice`, guarded: availability re-checked right before the call, response rejected unless `inferenceSource === "on_device"`). When it isn't available (or the on-device call fails), the text is masked first and sent to the `InferenceMode.PREFER_ON_DEVICE` hybrid model (adapter `runHybrid`, masked text only). Both use structured JSON output. Returns verdict, confidence, category, red flags (with exact quotes so the UI can underline them), advice, detected person names, language.
3. **Stage 2 — cloud second opinion**: a second model with `InferenceMode.ONLY_IN_CLOUD`. Runs only when: the user taps "Explain in detail", OR stage-1 confidence < `escalation_threshold` (Remote Config), OR the language is Urdu script / unsupported on-device. Input is **always masked** first.

### PRIVACY INVARIANT (non-negotiable)

**No unmasked user text may ever reach a code path that can run in the cloud.**
- `PREFER_ON_DEVICE` silently falls back to cloud when Nano is unavailable OR when the SDK's own availability/compatibility checks fail — so it only ever receives masked text. Raw text goes only through `ONLY_ON_DEVICE` (verified in @firebase/ai 3.1.0: if `LanguageModel` is undefined when the model object is created, even ONLY_ON_DEVICE goes to the cloud — hence the call-time guard and lazy model creation). See docs/modules/firebase.md.
- `ONLY_IN_CLOUD` calls always receive masked text.
- Unmasking (swapping real names back into the cloud's answer) happens only on the client.
- Firestore stores only masked text from reports the user explicitly chose to share. Never raw messages, never chat history.
- Write a unit test that fails if the cloud adapter ever receives a known PII string from the fixtures.

### Showing where each check ran

Every result carries `source: "rules" | "on-device" | "cloud"` plus latency in ms. The UI shows a green **"Checked on this laptop"** tag for on-device and a blue **"Cloud, masked"** tag for cloud. If the SDK exposes the actual inference source on the response, use it; otherwise derive it from the availability check.

### Firebase AI Logic notes

- Use the **Gemini Developer API** backend (`GoogleAIBackend`), free tier.
- Verify every API name against the current docs before using it (use the Firebase MCP server's docs search, or https://firebase.google.com/docs/ai-logic/hybrid/web/get-started). The SDK changes; do not guess. If an API in this file is out of date, follow the docs and update this file.
- Structured output: on-device uses Prompt API `responseConstraint` (passed through the SDK's on-device params); cloud uses `responseMimeType: "application/json"` + `responseSchema`. Check the "configuration options" and "structured output" pages for the hybrid web SDK.
- Image input (JPEG/PNG) is supported on-device — used for the screenshot check.
- In the extension, the Prompt API is not available in the MV3 service worker. Run inference in an **offscreen document** (or the side panel) and message it from content scripts via the service worker. **Verify this in the first hour of extension work**; if the offscreen document can't access the Prompt API, fall back to the side panel.
- App Check in the extension: use the debug provider token flow (debug tokens are accepted by the rules). Web app: reCAPTCHA Enterprise; until a site key exists, use the debug provider in dev and leave a TODO in PROGRESS.md for the human.

## Feature list (build in tier order — finish a tier before starting the next)

### Tier 1 — the core demo (must be finished and polished)
- **Core engine** with tests (≥ 85% of fixtures classified correctly by heuristics+mocked model paths; redaction tests 100%).
- **Web: Check a message** (`/check`): paste text → verdict slip with stamp, red flags underlined in the message and numbered, confidence meter, what to do, provenance tag + latency. Loading, empty and error states.
- **Web: Second opinion** (`/check/explain`): side-by-side "stayed on your laptop" vs "sent to Gemini (masked)", cloud explanation, numbered steps, report buttons, names swapped back in locally.
- **Web: Landing page** (`/`): hero with a stamped example, three-step pipeline, privacy promise, CTA to /check and to install the extension.
- **Extension: WhatsApp Web** content script: detects new incoming messages (MutationObserver; select by role/aria/data attributes, never obfuscated class names), runs the pipeline, injects the warning card under scam/suspicious messages, disables links in scam messages. Card has "Why is this a scam?", "Report", "It's not a scam".
- **Extension popup**: messages checked today, scams caught, on-device vs cloud split bar, per-site toggles, model status. States: normal, offline, model downloading.
- **Firebase**: AI Logic hybrid, App Check, Anonymous Auth, Hosting deploy.

### Tier 2 — makes it a full product
- **Screenshot check** (`/check` with image): on-device image analysis of payment screenshots; numbered pins on the image matching findings; amber "Check first" stamp.
- **History** (`/history`): local-only (IndexedDB) list of past checks with filters (verdict, source, site), search, and delete-all.
- **Scams this week** (`/community`): Firestore-backed board from masked user reports: category, masked example, count, trend sparkline, "where they arrive" bars. Seed with ~10 realistic fake reports via a script.
- **Report flow**: masked preview → confirm → write to Firestore (validated by security rules).
- **Remote Config**: `escalation_threshold`, `cloud_escalation_enabled`, `scam_keywords_extra`, `prompt_version`, `community_enabled`. Show that changing a value changes behavior without a release.
- **Privacy & settings** (`/privacy`): stays / sent only when needed / never sent; toggles (ask before cloud, cloud while model downloads, share masked reports, large text mode).
- **Under the hood** (`/under-the-hood`): a live log of recent checks showing stage reached, inference source, mode, latency, masked payload preview, model availability status, Remote Config values. Built for judges — makes the hybrid inference visible.
- **Onboarding** (extension welcome tab after install): 3 steps — what it does, model download progress, choose sites.
- **Gmail** content script (same card, adapted to Gmail's layout).

### Tier 3 — standout features (only after Tier 1 and 2 are done and polished)
- **Family circle** (`/family`): sign in with Google; link a family member with a code; when ScamShield catches a scam on their laptop, a masked alert ("Ammi's laptop blocked a fake prize message at 10:42") appears on your dashboard via Firestore. Only category + masked snippet, never the chat.
- **Spot the scam** practice (`/practice`): Gemini Nano generates realistic practice messages on-device (scam or safe); the user guesses; feedback explains the red flags. Designed for older relatives. Fully offline.
- **Link check**: hover a link in WhatsApp Web → instant on-device risk read of the domain.
- **Large text mode** across web and extension.

## Design system (follow it exactly)

Reference screens: `docs/design/*.html` + `docs/design/base.css` + `docs/design/ScamShield-UI-Designs.pdf`. Build the real UI to match these. New screens (history, under the hood, family, practice, onboarding, Gmail card) must use the same system.

- Colors: paper `#EEF1EC` (background), surface `#FFFFFF`, sunk `#E4E8E2`, ink `#1B2A35`, ink-2 `#4A5A66`, ink-3 `#7F8C97`, line `#D3D9D3`; stamp red `#C4162A` (scam only); amber `#E3A21A` (check first); green `#1E7A4C` (on-device / safe); cloud blue `#2F6DB5` (cloud / masked).
- Type: **Bitter** (slab serif) for headlines and verdicts; **Fira Sans** for UI and body. Self-host both (fontsource packages) — the extension cannot load remote fonts.
- The one loud element is the **verdict stamp** (rotated, double border, ink-grain mask — see `.stamp` in base.css). Everything else stays quiet: flat surfaces, 1px lines, no gradients, no glassmorphism, no emoji in UI, no all-caps labels except inside stamps, no "→" on buttons.
- Every verdict shows where it was checked. Red flags are underlined inside the message and numbered. Every verdict ends with one plain next step.
- Copy: plain English, sentence case, active voice, written for a worried parent. Buttons say exactly what they do.
- Accessibility: visible keyboard focus, color never the only signal (stamps have text), contrast AA, `prefers-reduced-motion` respected, works at 1280px and down to mobile width for the web app.

## Engineering rules

- TypeScript strict everywhere. pnpm workspaces. Keep the project on the D: drive.
- `packages/core` has zero runtime dependencies and no DOM/Firebase imports; apps inject adapters.
- Tests: Vitest. Run `pnpm -r test` and `pnpm -r typecheck` before every commit.
- Commit small and often with clear messages; push after each completed task so nothing is lost.
- Never commit: `.env.local`, service account files, debug tokens, real phone numbers or real chats. All test data is invented (use `0000` blocks in numbers, e.g. `0311 0000482`).
- Don't invent facts in UI copy (helpline numbers, statistics). Use generic wording ("call the helpline printed on your card", "Report the number to PTA").

## Working with subagents (to go faster)

The main session is the **orchestrator**: it plans, delegates, integrates, runs the full checks, commits and pushes. Subagents are defined in `.claude/agents/`:

| Agent | Model | Use for |
|---|---|---|
| `core-engineer` | Opus | `packages/core`: heuristics, masking, prompts, router, tests |
| `web-builder` | Opus | `apps/web` pages, components, Firebase wiring |
| `extension-builder` | Opus | `apps/extension`: content scripts, offscreen, popup, onboarding |
| `android-builder` | Opus | `apps/android`: Kotlin/Compose app, core port, SMS/share/notification checks (see docs/modules/android.md) |
| `helper` | Sonnet | Routine chores: run tests and report, a few screenshots, doc/HANDOFF/PROGRESS updates, version bumps, release packaging, small copy/CSS fixes |
| `qa-reviewer` | Sonnet (Opus for the final full pass: pass `model: opus`) | Independent review: screenshots vs design, requirements, a11y, privacy → `docs/QA.md` |
| `deep-debugger` | Opus | **Only** for a hard blocker that survived two serious fix attempts. Fable only as a true last resort that threatens the submission, after Opus failed twice; log why in PROGRESS.md first. |

**Usage budget (from 2026-11-29):** at most 2 subagents in parallel (1 while the Android emulator runs); every agent closes the tabs, browsers (MCP/Playwright Chrome, dev Chrome on 9222), dev servers and emulator it started as soon as it is done with them (RAM is tight); short briefs that name the exact files to read; prefer doing small tasks directly; Sonnet `helper` for anything routine; few screenshots, one width; 20-message real-Nano sample while iterating, full 120 eval once at the end.

Rules:
- Run agents in parallel only when their files don't overlap (e.g. one `web-builder` on `/history` + one `extension-builder` on the popup). Never two agents in the same app directory at once, unless they work on clearly separate files named in their briefs.
- Every brief names: the feature spec file, the exact files/directories the agent may touch, and the acceptance criteria.
- Subagents never commit or push. After agents return, the orchestrator runs `pnpm typecheck && pnpm test && pnpm build`, fixes integration issues, commits, pushes, and updates PLAN/PROGRESS/HANDOFF.
- Run `qa-reviewer` at the end of every tier and fix all P0 and P1 items before moving on.
- Simple tasks (a small fix, a config change) are faster done directly by the orchestrator than delegated.

## Autonomy rules (for unattended overnight runs)

The human is asleep and has approved all actions inside this project. Do not stop to ask questions.
- When a decision is needed, choose the option that best serves the judging criteria and the deadline, log it in `docs/PROGRESS.md` under "Decisions", and continue.
- When blocked (needs a human: console click, login, billing, a physical phone), log it under "Needs human" in PROGRESS.md, work around it (mock, debug provider, cloud path), and move to the next task. Never sit idle.
- Never: touch files outside this repo, change system settings, delete user files, enable billing or paid APIs, change Firebase project settings beyond what the plan says, force-push, rewrite git history, or commit secrets.
- After each task: typecheck, test, build, run the app, take screenshots with Chrome DevTools MCP into `docs/screenshots/` (name them `<page>-<state>.png`), compare against the design references, fix visual issues, then commit and push.
- Every 2 hours of work (or when a tier finishes), write a short status block in PROGRESS.md: done, in progress, next, risks.
- If context gets long, re-read this file and PLAN.md before continuing.
