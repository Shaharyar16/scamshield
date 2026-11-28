# Progress log

Newest entries at the bottom. One line per finished task: `YYYY-MM-DD HH:MM — task — result (commit sha)`.

## Status
- Phase: 0
- Hosted URL: (not deployed yet)
- On-device model on dev machine: (unknown)

## Log
- 2026-11-29 02:45 — Starter created: CLAUDE.md, plan, design references, core engine (heuristics, redaction, router, prompts, schemas) with passing tests, app skeletons, Firebase config.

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
  - Dev Chrome for DevTools MCP is launched by `scripts/dev-chrome.ps1` (persistent profile `D:\dev\chrome-mcp-profile`, port 9222) and the MCP connects via `--browserUrl`, because Chrome launched by the MCP gets automation flags (`--disable-component-update`, `--disable-background-networking`) that can block the Gemini Nano download. Project-local MCP override; user-level config untouched.

## Needs human
(Anything that needs a console click, a login, a key, or a physical device. Keep it short and actionable.)
- [ ] Firebase console → AI Services → AI Logic → Get started (Gemini Developer API), if not done during setup
- [ ] Register App Check debug tokens (web + extension) in Firebase console → App Check → Apps → Manage debug tokens
- [ ] (Optional) Create a reCAPTCHA Enterprise key for the hosted domain and put it in `.env.local`
- [ ] Record the demo video with a second phone sending fake scam texts to WhatsApp
