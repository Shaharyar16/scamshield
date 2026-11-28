# Progress log

Newest entries at the bottom. One line per finished task: `YYYY-MM-DD HH:MM — task — result (commit sha)`.

## Status
- Phase: 0 done → starting 0.5 (context docs)
- Firebase project: `scamshield-drgth` (Firestore `(default)` in asia-south1, web app `1:329928957735:web:92d92ebce9092237c7d302`)
- Repo: https://github.com/Shaharyar16/scamshield (public, Apache-2.0 detected)
- Hosted URL: **https://scamshield-drgth.web.app** (live; App Check reCAPTCHA Enterprise, AI Logic enforced)
- On-device model on dev machine: Gemini Nano **downloading** in `D:\dev\chrome-mcp-profile` (flags `prompt-api`=Enabled Multilingual, `prompt-api-multimodal-input`=Enabled). Laptop: 15.4 GB RAM, 6 cores, iGPU 0.5 GB → CPU path.

## Log
- 2026-11-29 02:45 — Starter created: CLAUDE.md, plan, design references, core engine (heuristics, redaction, router, prompts, schemas) with passing tests, app skeletons, Firebase config.
- 2026-11-29 03:30 — Phase 0 pre-flight: tools OK, frontend-design plugin installed, DevTools MCP → persistent D: profile, Nano download started, powercfg no-sleep on AC + lid=do nothing.
- 2026-11-29 03:40 — LICENSE (Apache-2.0), deps upgraded, starter review fixes, repo created + pushed (7974516).
- 2026-11-29 04:20 — Firebase project `scamshield-drgth`, web app registered, `.env.local` written (web + extension), Firestore asia-south1, rules deployed (fd73cde).
- 2026-11-29 04:45 — Verified in browser (DevTools MCP, localhost:5173) via `apps/web/src/dev/setupChecks.ts`: anonymous sign-in ✅ (isAnonymous), real cloud call through Firebase AI Logic `ONLY_IN_CLOUD` `gemini-3.5-flash` returned valid schema JSON ✅ (~13 s first call), Firestore rules: masked report create ✅ allowed, report with 11-digit number ✅ rejected. Core tests 8/8, typecheck + build pass. Test doc deleted.
- 2026-11-29 06:00–07:50 — Core 79 fixtures/100 tests + calibration (7422410); web shell (e7e5330); /check + /check/explain real hybrid (b263014); extension foundation (3a9c1be) + WhatsApp card/popup on mock (49ec440); rules hardened (bbcc28b); 12 seed reports; Hosting live with reCAPTCHA Enterprise App Check, AI Logic enforced — hosted masked cloud check verified 2.0 s / 186 bytes.

## Decisions
(Record every decision made without the human: what, why, alternatives.)
- 2026-11-29 — **Starter review fixes (Phase 0):**
  - Upgraded all deps to latest that work together: firebase 13.4.0 (@firebase/ai 3.1.0), TypeScript 7.0.2, Vite 8.4, Vitest 5.1, React 19.3, react-router 8.5, @crxjs/vite-plugin 3.0 (supports Vite 8), @types/chrome 0.3.9. `packageManager` → pnpm@11.28.3, engines node ≥22 (needed for `--experimental-strip-types` runner).
  - pnpm 11 blocks unapproved build scripts: approved `esbuild`, `protobufjs`; denied `@firebase/util` (not needed) → `allowBuilds` in pnpm-workspace.yaml.
  - `packages/core`: Vitest found no suite (test file uses global `it`) → added `vitest.config.ts` with `globals: true`. Node runner still works.
  - **Privacy hole fixed:** verified in @firebase/ai source that `PREFER_ON_DEVICE` falls back to cloud whenever the SDK's own `availability(createOptions)` or `isOnDeviceRequest()` check fails — our own pre-check can't guarantee the call stays local. Added `runOnDevice` adapter using `InferenceMode.ONLY_ON_DEVICE` (SDK throws instead of falling back): it is the only path that receives raw text. `runHybrid` (`PREFER_ON_DEVICE`) now only ever receives masked text (on-device unavailable, or on-device threw). New test covers the mid-call failure case. Alternative (trust `PREFER_ON_DEVICE` + pre-check) rejected: TOCTOU and option mismatch.
  - `firebase.ts`: removed `as never` casts (all names verified against typings); cloud structured output via `responseJsonSchema` (plain JSON Schema = core schemas) + `responseMimeType`; `inferenceSource === InferenceSource.ON_DEVICE` for provenance; availability check uses the same `createOptions` as the SDK; models cached per schema; App Check uses `CustomProvider` placeholder in debug mode instead of a fake reCAPTCHA key "debug-only".
  - Cloud model names: SDK default hybrid cloud model is `gemini-3.5-flash-lite` (starter had 2.5 names) → fast path `gemini-3.5-flash-lite`, second opinion `gemini-3.5-flash`. To be confirmed by a real call.
  - Extension `vite.config.ts`: JSON import needs `with { type: "json" }` (Vite 8 native config loader warning).
  - `.firebaserc` placeholder `REPLACE_WITH_PROJECT_ID` broke every `firebase` CLI command (incl. `firebase login`) and the Firebase MCP → emptied until the real project exists.
  - Hosted App Check: no reCAPTCHA key yet (creating one needs a console login and possibly billing) → hosted build runs with App Check **off** (enforcement is off anyway) instead of shipping the debug token; `apps/web/.env.production.local` blanks the token and `scripts/check-no-secrets.mjs` blocks deploys that contain it. Code supports reCAPTCHA Enterprise as soon as `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY` is set.
  - Verified (probe extension): Prompt API exposed in extension service worker, offscreen document and extension pages. Web Prompt API exposed without flags in a fresh Chrome 158 profile.
  - **On-device measured (05:30):** Nano `available` in dev profile (weights 4.07 GB). Real `ONLY_ON_DEVICE` call via Firebase AI Logic on this CPU-only laptop: 34.6 s cold, 17.1 s warm; both verdicts correct ("scam"), quotes honest, family-emergency example labelled on-device. Category on the BISP example was wrong (account_blocked vs fake_prize) → prompt tuning. SDK `ChromeAdapter.generateContent` creates a NEW LanguageModel session per call (destroys the old) → can't reuse sessions through the SDK. UX decision: show the stage-0 quick look instantly as a preliminary result, then upgrade it when Nano answers; an honest "Reading it on this laptop…" state with elapsed seconds; warm up the model with a tiny on-device call when the message box gets focus; keep prompts short; consider `generateContentStream` for progress. Helper: `node scripts/dev/tab-eval.mjs <file-with-expression>` runs an expression in a normal (non-MCP) localhost:5173 tab where on-device works.
  - Spec decisions (Phase 0.5): no web↔extension `externally_connectable` bridge for now (web app and extension keep separate local settings/history; large text passes via `?text=large` on links) — simpler, fewer permissions. Seed reports for the community board are inserted with the Firebase MCP (admin path, `seed: true`, backdated `createdAt`) because client rules require `createdAt == request.time`. Screenshots never go to the cloud. Gmail selectors and Remote Config realtime API must be verified live.
  - **07:45 App Check, hosted:** first hosted deploy failed AI calls with 401 "Firebase App Check token is invalid" — the console had set AI Logic (`firebaseml.googleapis.com`) to ENFORCED during setup (Firestore/Auth unenforced). Instead of un-enforcing, enabled the reCAPTCHA Enterprise API (no billing prompt), created SCORE site key `6LdmijcuAAAAAASNpWghsPc0PSKil-EBIm20bDyv` (public; allowed domains scamshield-drgth.web.app, .firebaseapp.com, localhost) and registered it as the web app's App Check reCAPTCHA Enterprise provider via the App Check REST API using the Firebase CLI login. Hosted build now: reCAPTCHA Enterprise token → App Check exchange 200 → AI Logic 200, enforcement ON. Dev and extension keep the registered debug token.
  - **Hosting cache:** index.html was served with max-age=3600 so browsers kept old builds after deploys → `**` no-cache + `/assets/**` immutable (RE2 has no lookahead, so two glob rules; verified headers).
  - Deploys are built from a clean worktree of `origin/main` at `D:\dev\scamshield-deploy` (env files copied in) so other agents' in-progress files never ship.
  - Firestore: `firebase deploy` auto-created the DB in `nam5`; deleted (empty) and recreated in `asia-south1` (nearest to Pakistan).
  - App Check debug token generated locally (UUID) and stored only in the gitignored `.env.local` files as `VITE_APPCHECK_DEBUG_TOKEN`; human registered it in the console.
  - Dev Chrome for DevTools MCP is launched by `scripts/dev-chrome.ps1` (persistent profile `D:\dev\chrome-mcp-profile`, port 9222) and the MCP connects via `--browserUrl`, because Chrome launched by the MCP gets automation flags (`--disable-component-update`, `--disable-background-networking`) that can block the Gemini Nano download. Project-local MCP override; user-level config untouched.

## Needs human
(Anything that needs a console click, a login, a key, or a physical device. Keep it short and actionable.)
- [x] Firebase console → AI Services → AI Logic → Get started (Gemini Developer API) — done 2026-11-29
- [x] Register App Check debug token (shared by web dev + extension) — done 2026-11-29
- [x] ~~Hosted App Check provider~~ — done overnight without billing (see Decisions 07:45).
- [ ] **Extension release zip + App Check:** a public zip would expose whatever debug token it contains. Before publishing the zip in GitHub Releases for judges, register a *separate* debug token just for it (App Check → ScamShield Web → Manage debug tokens) so it can be revoked after judging. (The overnight build will use a placeholder and document the step.)
- [ ] Record the demo video with a second phone sending fake scam texts to WhatsApp
