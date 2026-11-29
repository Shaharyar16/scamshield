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
- [x] `docs/HANDOFF.md` updated; commit and push

## Phase 1 Ã¢â‚¬â€ Core + web app foundation
- [x] **Verify firebase/ai hybrid API** against current docs; fix `apps/web/src/lib/firebase.ts`; note findings in CLAUDE.md. Done when one real on-device or cloud call returns JSON in the browser.
- [x] Core: switch tests to Vitest (keep node runner working), add more fixtures (aim for 50), add a test that runs every fixture through mocked adapters
- [x] Web app shell: router, top bar, footer, design tokens, fonts self-hosted, focus styles, 404 page, responsive down to 375px
- [x] Shared UI components: Stamp (scam / check first / looks safe, sizes), SourceTag (on-device / cloud / rules), Button, Toggle, VerdictSlip, MessageWithFlags (underlines + numbers), Meter, EmptyState, ErrorState, Skeleton
- [x] Model status hook: availability (`available / downloadable / downloading / unavailable`), shown in the top bar; download trigger with progress if the API supports it

## Phase 2 Ã¢â‚¬â€ Tier 1 features (the demo)
- [x] `/check` text flow end-to-end with real hybrid inference; loading/empty/error states; "0 bytes sent" vs masked payload shown honestly
- [x] `/check/explain` cloud second opinion with side-by-side masked view and unmasking; report buttons
- [x] Automatic escalation (low confidence / Urdu script) using Remote Config values (defaults until RC is wired)
- [x] `/` landing page matching docs/design/01-landing.html, with a live "try it" box
- [x] Extension build pipeline (CRXJS or fallback); loads unpacked without errors
- [x] **Verify Prompt API availability in the offscreen document** (log result in PROGRESS.md); implement fallback if needed
- [x] WhatsApp Web content script: detect incoming messages, check, inject warning card (shadow DOM), disable links in scams, "Why?" opens explanation, "Not a scam" stores feedback locally
- [x] Extension popup with three states (normal / offline / downloading) per docs/design/05-popup.html
- [x] App Check wired in web + extension (debug provider until a reCAPTCHA Enterprise key exists Ã¢â‚¬â€ log "Needs human")
- [x] Deploy web to Firebase Hosting; record the URL in README and PROGRESS.md

## Phase 3 Ã¢â‚¬â€ Tier 2 features (full product)
- [x] Screenshot check on `/check` (image upload/paste, on-device image input, pins on image matching findings)
- [x] `/history` local-only (IndexedDB): list, filters, search, delete all, empty state
- [x] Report flow Ã¢â€ â€™ Firestore `reports` (masked preview, confirm, success state)
- [x] `/community` board from Firestore + seed script `scripts/seed-reports.ts` with ~12 invented masked reports
- [x] Remote Config wired (fetch + activate; defaults from remoteconfig.template.json); show live values on Under the hood
- [x] `/privacy` page + settings (ask before cloud, cloud while downloading, share reports, large text)
- [x] `/under-the-hood` live log of checks: stage, source, mode, latency, masked payload, availability, RC values
- [x] Extension welcome/onboarding tab (3 steps)
- [x] Gmail content script with the same card
- [x] Redeploy

## Phase 4 Ã¢â‚¬â€ Tier 3 standout features
- [x] `/practice` "Spot the scam": Nano generates practice messages on-device, user guesses, feedback with flags; offline-capable
- [x] `/family` family circle: Google sign-in, link by code, masked alerts from the extension appear on the dashboard
- [x] Link hover check in WhatsApp Web
- [x] Large text mode everywhere
- [x] Redeploy

## Phase 5 Ã¢â‚¬â€ Quality pass and submission material
- [x] Full visual QA: screenshot every page and state at 1440 and 390 widths, compare with docs/design, fix issues
- [x] Accessibility pass: keyboard-only run through, focus visible, labels, contrast, reduced motion
- [x] Security pass: run the Firebase `firestore-security-rules-auditor` skill; grep repo for keys/tokens/real numbers
- [x] Performance: Lighthouse on the hosted landing and /check; fix obvious issues
- [x] README complete (value prop, how hybrid inference is used with code pointers, features, architecture diagram, setup, testing, hosted URL, what was built during the hackathon, license)
- [x] `docs/SUBMISSION.md`: Devpost description draft, 3-minute video script with shot list, testing instructions for judges
- [x] Final: tag `v1.0.0`, push

## Phase 6 — Extra polish (started early, overnight)
- [x] 6a Fixtures to 120 (24 Urdu script, 33 Roman Urdu) + accuracy script + real Gemini Nano eval harness; calibration tuned
- [x] 6b Playwright e2e for the demo path (cloud stubbed) + axe accessibility suite for every route
- [x] 6c qa-reviewer round 2 on everything; fix P0, P1 (P2s carried into round 3)
- [x] 6d Mobile/tablet layouts + keyboard/screen-reader (axe) pass — continue in QA round 2
- [x] 6e Micro-interactions verified: stamp lands once (animate prop, off under reduced motion), skeleton/progress/sheet animations all reduced-motion aware in web, popup, welcome, cards and /try pages; no ring on programmatically focused headings
- [x] 6f Architecture diagram (docs/architecture.svg)
- [x] 6g Demo readiness: seeded board (52 reports), extension zip in GitHub Releases (v0.9.0), store screenshots; [x] /judges 2-minute guided tour (8efe120, hosted)
- [x] 6h Performance: lazy Firebase, landing loads no Auth/AI/Firestore
- [ ] 6i Loop: QA → fix → redeploy (rounds 3–6 and a privacy re-audit done and deployed, v1.0.5 released; QA6 P2s open)

## Phase 7 — Android ("ScamShield for Android", apps/android) — feature freeze Mon 18:00 PKT
- [x] 7.0 Toolchain (SDK on D:, JDK 21 for the build, WHPX, AVD ss_pixel_api36), Firebase Android app + google-services.json (gitignored), App Check debug token, verified SDK facts → docs/modules/android.md, android-builder agent
- [x] 7a Kotlin core port (heuristics, redact/unmask/containsPii, prompts, schemas) + TS↔Kotlin parity test over fixtures + cloud PII tripwire test
- [x] 7b Check screen: paste/share text → verdict slip (stamp, numbered underlined flags, next step, source tag + latency) → "Explain in detail" masked cloud second opinion, side-by-side
- [x] 7c Incoming SMS protection (RECEIVE_SMS → check → warning notification → verdict); tested with `adb emu sms send`
- [x] 7d Share target (text/plain + image/*), screenshot check with single-Bitmap input
- [x] 7e Notification listener (optional, off by default, clear privacy explanation)
- [x] 7f History (Room, local only), community board (Firestore read), report flow (masked write), family alerts (masked write to families/), settings (ask before cloud, large text), Under the hood
- [x] 7g Onboarding (what it does, permissions one at a time, model status)
- [x] 7g2 "Try it with a sample scam" (onboarding last step, Check, Under the hood): rotating invented fixture (fake prize / account blocked / family emergency) through the SAME pipeline as an incoming SMS, real warning notification labelled "Sample message"
- [x] 7h qa-reviewer on Android; fix P0/P1
- [x] 7i Signed release APK in a GitHub Release; "Get the Android app (APK)" on landing + /judges; README, SUBMISSION, architecture SVG show three surfaces

## Phase 8 — Speed pass (on-device checks, web + extension)
- [x] 8a Measure baseline (20-message real-Nano sample; p50/p90, accuracy)
- [x] 8b Try: warm session/model, short first-pass prompt + small schema (verdict/category/confidence) with a second pass for flags/advice, streaming into the UI, initialPrompts/prompt caching if supported, smarter stage-0 skipping — keep only changes with no accuracy loss and no safe→scam
- [ ] 8c Full 120 real-Nano eval once at the end (done: verdict on screen p50 6.1 s / p90 8.3 s, was 13.3 / 25.5; 0 safe→scam; docs/eval/phase8-speed.md); deploy + extension release v1.0.6

## Phase 9 — "Made for the people who get these scams" (after v1.0.7 is released and the web deployed). FEATURE FREEZE Mon 2026-11-30 16:00 PKT; stop wherever the freeze lands. QA (Sonnet) after each item, fix P0/P1; update README, SUBMISSION, /judges, screenshots after each.
- [x] 9.1 Urdu language mode (web, extension card + popup, Android): English/اردو switch, RTL (dir="rtl", lang="ur"), bundled Urdu font (Noto Nastaliq Urdu / Noto Naskh Arabic), all UI strings + fixed verdict/advice texts translated, English default, prompts/outputs unchanged; one strings file per surface; docs/URDU_REVIEW.md; Needs human: review Urdu strings
- [x] 9.1b URDU_REVIEW.md "PRIORITY — review these first" (~100–150 main-flow/video strings grouped by screen: stamps + subtitles, next steps, warning signs, main buttons, consent/privacy one-liners, Android notifications, extension popup + card; table English | Urdu | screen), rest as "secondary"; revise those to everyday spoken Urdu (میسج over پیغام where people say it; WhatsApp, link, OTP, CNIC, JazzCash stay English) consistently across core/web/extension/Android
- [ ] 9.1c Nastaliq clipping audit: rotated stamps, buttons, chips, notifications, extension card + popup, normal + large text, web 390 px + Android; fix with line-height/padding, never smaller fonts
- [x] 9.1d After Android Urdu passes QA: release v1.0.8 (same asset names scamshield-android.apk + scamshield-extension.zip), verify both latest/download links, README/SUBMISSION versions, deploy web, tell the human (installing on a real phone)
- [x] 9.2 Read this to me (web + extension done 4d8d054; Android 253b1fb): on every verdict (Web Speech API on web/extension, TextToSpeech on Android), English + Urdu; stamp, next step, warning signs; honest when no Urdu voice
- [x] 9.1e Real-phone P1 (shipped in v1.0.9): rules miss "you just won 10000rs … tell us the code sent to your whatsapp" → widen prize/AMOUNT, new whatsapp_code hard signal (+Urdu), ~250 red-team fixtures (redteam.json), Kotlin port + parity, regression test on both; then a lite APK (arm-only) release; then 9.2b immediately
- [ ] 9.2b [core + web done 2243177, gate CLOSED = evaluation only; Android port in progress] Learned first check: docs/eval/dataset/ + DATA.md (UCI SMS Spam Collection CC BY 4.0, Almeida & Hidalgo 2011; Mendeley SMS phishing only if licence allows; ~1,000 invented Pakistani-context messages written by hand-style generation, not Gemini: en / Urdu script / Roman Urdu, 0000 numbers, no real names/links); TF-IDF word+char n-grams → logistic regression trained offline, JSON weights < 500 KB, same inference in core (TS) + Android (Kotlin) with parity test; held-out test incl. all 120 fixtures; docs/eval/LEARNED.md (P/R/F1, safe→scam vs rules, failures); ship gate: blend only if it beats the rules with no extra safe→scam, else evaluation-only; optional few-shot for Nano only if the on-device eval shows it helps; "Learned check (on this device)" on Under the hood + source tag; describe as "public spam dataset + invented Pakistani examples"; local only
- [ ] 9.3 [core + web done e013aeb; extension + Android in progress] Ask family before you pay: scam/check-first verdicts share a short masked summary (share intent / navigator.share / wa.me) + existing masked family alert if linked; never the raw message
- [ ] 9.4 [core + RC v12 + web done 4f9dc6e; extension popup + Android in progress] Scam-wave alerts: Remote Config–driven banner (web, extension popup, Android) computed from masked community reports; FCM only if it fits the free tier cleanly, else in-app; documented
- [ ] 9.5 PWA: manifest, icons, service worker, offline check flow; with Nano fully offline, shown honestly
