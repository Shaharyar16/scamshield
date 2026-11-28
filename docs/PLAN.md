# Build plan

Work top to bottom. Check a box only when the task's "done when" is true **and** it's committed and pushed.
After every task: `pnpm typecheck && pnpm test && pnpm build`, screenshots to `docs/screenshots/`, commit, push, one line in PROGRESS.md.

## Phase 0 Ã¢â‚¬â€ Setup (human is awake for this part)
- [x] Repo created on GitHub (public, `Shaharyar16/scamshield`), Apache-2.0 LICENSE added, first push done
- [x] `pnpm install` works; `pnpm --filter @scamshield/core test` passes
- [x] Firebase project created and linked in `.firebaserc`; web app registered; config written to `apps/web/.env.local` and `apps/extension/.env.local`
- [x] Pre-flight check done (tools, auth, plugins, MCPs, subagents, Gemini Nano, power settings)
- [x] Human has clicked "Get started" in Firebase console Ã¢â€ â€™ AI Services Ã¢â€ â€™ AI Logic (Gemini Developer API)
- [x] Anonymous Auth enabled; Firestore created (production mode) and `firestore.rules` deployed
- [x] Chrome DevTools MCP can open `http://localhost:5173`

## Phase 0.5 Ã¢â‚¬â€ Context docs (first thing in the autonomous run)
- [x] `docs/modules/` written: core.md, web.md, extension.md, firebase.md, design-system.md
- [x] `docs/features/` written: one spec per feature in Tiers 1Ã¢â‚¬â€œ3 (see CLAUDE.md), each with user story, flow & states, UI spec (design file to match), data/API contract, privacy notes, acceptance criteria, test cases, Status
- [ ] `docs/HANDOFF.md` updated; commit and push

## Phase 1 Ã¢â‚¬â€ Core + web app foundation
- [x] **Verify firebase/ai hybrid API** against current docs; fix `apps/web/src/lib/firebase.ts`; note findings in CLAUDE.md. Done when one real on-device or cloud call returns JSON in the browser.
- [x] Core: switch tests to Vitest (keep node runner working), add more fixtures (aim for 50), add a test that runs every fixture through mocked adapters
- [ ] Web app shell: router, top bar, footer, design tokens, fonts self-hosted, focus styles, 404 page, responsive down to 375px
- [ ] Shared UI components: Stamp (scam / check first / looks safe, sizes), SourceTag (on-device / cloud / rules), Button, Toggle, VerdictSlip, MessageWithFlags (underlines + numbers), Meter, EmptyState, ErrorState, Skeleton
- [ ] Model status hook: availability (`available / downloadable / downloading / unavailable`), shown in the top bar; download trigger with progress if the API supports it

## Phase 2 Ã¢â‚¬â€ Tier 1 features (the demo)
- [ ] `/check` text flow end-to-end with real hybrid inference; loading/empty/error states; "0 bytes sent" vs masked payload shown honestly
- [ ] `/check/explain` cloud second opinion with side-by-side masked view and unmasking; report buttons
- [ ] Automatic escalation (low confidence / Urdu script) using Remote Config values (defaults until RC is wired)
- [ ] `/` landing page matching docs/design/01-landing.html, with a live "try it" box
- [x] Extension build pipeline (CRXJS or fallback); loads unpacked without errors
- [x] **Verify Prompt API availability in the offscreen document** (log result in PROGRESS.md); implement fallback if needed
- [ ] WhatsApp Web content script: detect incoming messages, check, inject warning card (shadow DOM), disable links in scams, "Why?" opens explanation, "Not a scam" stores feedback locally
- [ ] Extension popup with three states (normal / offline / downloading) per docs/design/05-popup.html
- [ ] App Check wired in web + extension (debug provider until a reCAPTCHA Enterprise key exists Ã¢â‚¬â€ log "Needs human")
- [ ] Deploy web to Firebase Hosting; record the URL in README and PROGRESS.md

## Phase 3 Ã¢â‚¬â€ Tier 2 features (full product)
- [ ] Screenshot check on `/check` (image upload/paste, on-device image input, pins on image matching findings)
- [ ] `/history` local-only (IndexedDB): list, filters, search, delete all, empty state
- [ ] Report flow Ã¢â€ â€™ Firestore `reports` (masked preview, confirm, success state)
- [ ] `/community` board from Firestore + seed script `scripts/seed-reports.ts` with ~12 invented masked reports
- [ ] Remote Config wired (fetch + activate; defaults from remoteconfig.template.json); show live values on Under the hood
- [ ] `/privacy` page + settings (ask before cloud, cloud while downloading, share reports, large text)
- [ ] `/under-the-hood` live log of checks: stage, source, mode, latency, masked payload, availability, RC values
- [ ] Extension welcome/onboarding tab (3 steps)
- [ ] Gmail content script with the same card
- [ ] Redeploy

## Phase 4 Ã¢â‚¬â€ Tier 3 standout features
- [ ] `/practice` "Spot the scam": Nano generates practice messages on-device, user guesses, feedback with flags; offline-capable
- [ ] `/family` family circle: Google sign-in, link by code, masked alerts from the extension appear on the dashboard
- [ ] Link hover check in WhatsApp Web
- [ ] Large text mode everywhere
- [ ] Redeploy

## Phase 5 Ã¢â‚¬â€ Quality pass and submission material
- [ ] Full visual QA: screenshot every page and state at 1440 and 390 widths, compare with docs/design, fix issues
- [ ] Accessibility pass: keyboard-only run through, focus visible, labels, contrast, reduced motion
- [ ] Security pass: run the Firebase `firestore-security-rules-auditor` skill; grep repo for keys/tokens/real numbers
- [ ] Performance: Lighthouse on the hosted landing and /check; fix obvious issues
- [ ] README complete (value prop, how hybrid inference is used with code pointers, features, architecture diagram, setup, testing, hosted URL, what was built during the hackathon, license)
- [ ] `docs/SUBMISSION.md`: Devpost description draft, 3-minute video script with shot list, testing instructions for judges
- [ ] Final: tag `v1.0.0`, push
