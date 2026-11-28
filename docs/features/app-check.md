# Feature: App Check (web + extension)

Tier 1 (hackathon requirement 3). Owner: `web-builder` (web) and `extension-builder` (offscreen). Human steps under "Needs human" in `docs/PROGRESS.md`.

## 1. User story

As the ScamShield team, we want every Gemini and Firestore request to come from our real web app or extension, so nobody can drain the free Gemini quota with a script and the checker keeps working for the older relatives who rely on it. Users should never notice App Check, except for a calm message if verification fails.

## 2. Flow and UI states

Three build targets, one rule each:

| Target | Provider | Debug token |
|---|---|---|
| Web dev (`pnpm dev:web`, `import.meta.env.DEV`) | Debug provider | `VITE_APPCHECK_DEBUG_TOKEN` from `apps/web/.env.local` (registered in console) |
| Web hosted (`vite build --mode hosting`, deployed to `scamshield-drgth.web.app`) | `ReCaptchaEnterpriseProvider(VITE_RECAPTCHA_ENTERPRISE_SITE_KEY)`; fallback `ReCaptchaV3Provider(VITE_RECAPTCHA_V3_SITE_KEY)` if Enterprise can't be created without billing | **Never.** Build fails if a debug token is in `dist/` |
| Extension (offscreen document) | Debug provider (reCAPTCHA cannot run on `chrome-extension://`) | Dev builds: `VITE_APPCHECK_DEBUG_TOKEN` from `apps/extension/.env.local`. Release zip for judges: none by default (see Decisions below) |

Init order (web and offscreen): `initializeApp` → set `self.FIREBASE_APPCHECK_DEBUG_TOKEN` (debug targets only) → `initializeAppCheck(app, { provider, isTokenAutoRefreshEnabled: true })` → `getAuth` + `signInAnonymously` → `getAI(app, { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens: <see below> })`. App Check must be initialized before the first AI or Firestore call.

Hosted, before a site key exists (current situation): the hosted build initializes **no** App Check provider and logs one console warning "App Check is not configured for this build". Enforcement is off, so the app works; Under the hood (Tier 2) shows "App Check: not configured on this build". Remove this branch once the key is set.

Enforcement: stays **off** (monitoring) for Firebase AI Logic and Firestore through judging. Turning it on is a console change outside the plan: Needs human, and only after the hosted provider shows verified requests in the App Check metrics.

UI states (only visible on failure or on Under the hood):

| State | Where | Copy |
|---|---|---|
| OK | Under the hood row | "App Check: verified ({provider})" — provider shown as "reCAPTCHA Enterprise", "reCAPTCHA v3" or "Debug provider" |
| Not configured | Under the hood row | "App Check: not configured on this build" |
| Token fetch failed, enforcement off | Under the hood row only | "App Check: couldn't verify (requests still allowed)" |
| Request rejected by App Check (401/403 mentioning App Check, enforcement on) | `/check` and `/check/explain` error state; extension expanded card | Heading "We couldn't verify this app with Google", body "Please reload the page and try again. Nothing was sent." (web) / "Please restart Chrome and try again." (extension). For the hosted site, a browser extension blocking reCAPTCHA is a common cause: add "If you use an ad blocker, allow this site." |
| reCAPTCHA script blocked (hosted) | Same as token fetch failed | (no user-facing message unless enforcement is on) |

## 3. UI spec

- No new screens. The failure copy uses the existing `ErrorState` component (see `check-message.md`) and the extension's expanded-card error line.
- Under the hood (Tier 2) gets one row in its "System status" list: label "App Check", value text plus a 10px dot (green ok / ink-3 not configured / amber failed) — dot is never the only signal.
- reCAPTCHA v3/Enterprise badge: keep Google's badge visible (required by reCAPTCHA terms unless the attribution text is shown); place the text "This site is protected by reCAPTCHA and the Google Privacy Policy and Terms of Service apply." in the footer and hide the badge with `.grecaptcha-badge{visibility:hidden}` only if that text is present. Badge must not cover the `/check` buttons at 375px.

## 4. Data and API contracts

- New pure function `chooseAppCheckConfig(env)` in `apps/web/src/lib/appCheckConfig.ts` (unit-testable, no Firebase import):
```ts
type AppCheckChoice =
  | { kind: "debug"; token: string | true }
  | { kind: "recaptcha-enterprise"; siteKey: string }
  | { kind: "recaptcha-v3"; siteKey: string }
  | { kind: "none"; reason: "no-site-key" };
function chooseAppCheckConfig(env: { MODE: string; DEV: boolean; VITE_APPCHECK_DEBUG?: string; VITE_APPCHECK_DEBUG_TOKEN?: string;
  VITE_RECAPTCHA_ENTERPRISE_SITE_KEY?: string; VITE_RECAPTCHA_V3_SITE_KEY?: string; }): AppCheckChoice;
```
  Rules: `MODE === "hosting"` → never `debug` (enterprise key, else v3 key, else none). Otherwise `VITE_APPCHECK_DEBUG === "true"` → debug (token or `true`). Otherwise a site key if present, else none.
- `apps/web/src/lib/firebase.ts` uses it (replaces the current `appCheckDebug = … || !siteKey` line, which turns debug mode on in any build without a site key). Exports `appCheckStatus(): Promise<{ provider: AppCheckChoice["kind"]; ok: boolean }>` using `getToken(appCheck, false)` inside try/catch; never returns or logs the token.
- Extension: `apps/extension/src/offscreen/firebase.ts` does the same with a fixed choice: `{ kind: "debug", token }` if `VITE_APPCHECK_DEBUG_TOKEN` is set, otherwise `{ kind: "none" }`. Do not use `token: true` in the extension (it generates and prints a new unregistered token on every install). Reports `{ provider, ok }` in the `ss/status` response (`extension-popup.md`).
- Limited-use tokens: `AIOptions.useLimitedUseAppCheckTokens` exists in @firebase/ai 3.1.0. Set `true` on the hosted web build only when a reCAPTCHA provider is active (replay protection); `false` for debug/none. Verify one real call still succeeds with it on.
- Env vars (document in `.env.example`; values only in gitignored files):
  - `VITE_APPCHECK_DEBUG`, `VITE_APPCHECK_DEBUG_TOKEN` — `.env.local` only.
  - `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY`, `VITE_RECAPTCHA_V3_SITE_KEY` — `apps/web/.env.hosting.local` (gitignored by `.env.*.local`). Site keys are public identifiers but still kept out of git for consistency.
- Build guard `scripts/check-no-debug-token.mjs`: reads `VITE_APPCHECK_DEBUG_TOKEN` from `apps/web/.env.local` and `apps/extension/.env.local` (if present) and scans the target `dist/` for that value and for any UUID assigned near `FIREBASE_APPCHECK_DEBUG_TOKEN`; exits 1 on a hit. Wire it: `apps/web` script `build:hosting` = `tsc -p tsconfig.json && vite build --mode hosting && node ../../scripts/check-no-debug-token.mjs apps/web/dist`, and `firebase.json` `hosting.predeploy` runs `pnpm --filter @scamshield/web build:hosting`.
- Remote Config / Firestore: no new params. Firestore and AI Logic attach App Check tokens automatically once initialized.

Decisions to log in PROGRESS.md (made by this spec):
- Hosted provider: reCAPTCHA Enterprise first (matches CLAUDE.md); if creating the Enterprise key requires enabling billing (forbidden autonomously), use reCAPTCHA v3 (`ReCaptchaV3Provider`) — both are supported Firebase App Check web providers.
- Extension release zip for judges ships without a debug token (App Check initialized but `none`; enforcement off so it works). Alternative needing a human: register a separate "judges" debug token, bake it only into the release zip, revoke after judging.

Needs human:
1. Create the reCAPTCHA key for `scamshield-drgth.web.app` and `scamshield-drgth.firebaseapp.com` (plus `localhost` for testing), register it under Firebase console → App Check → the web app, and put the site key in `apps/web/.env.hosting.local`.
2. Optional, later: enable enforcement for AI Logic + Firestore after metrics show verified traffic.

## 5. Privacy notes

- App Check tokens are attestation, not personal data; they are never logged, shown in UI, stored in `localStorage`/`chrome.storage`, or included in reports.
- Debug tokens are secrets: never committed, never in the hosted bundle, never in screenshots (Under the hood shows the provider name only).
- reCAPTCHA loads Google scripts on the hosted site only; the extension loads no remote code (MV3).
- App Check does not change what message content is sent: masking rules from CLAUDE.md apply unchanged.

## 6. Acceptance criteria

1. [ ] `chooseAppCheckConfig` unit tests pass for every row of the targets table, including "hosting never returns debug".
2. [ ] Web dev: a real cloud call succeeds and App Check metrics in the console show verified requests from the debug token.
3. [ ] `pnpm --filter @scamshield/web build:hosting` with a debug token present in `.env.local` produces a `dist/` without that token; the guard fails when a token is planted in `dist/` on purpose.
4. [ ] Hosted build with no site key: no `FIREBASE_APPCHECK_DEBUG_TOKEN` assignment in the bundle, one console warning, app works.
5. [ ] Hosted build with a site key: reCAPTCHA provider active, `appCheckStatus()` → `ok: true`, real `/check` cloud call succeeds.
6. [ ] Extension offscreen initializes App Check before the first AI call; `ss/status` reports the provider; popup and content scripts do not initialize Firebase.
7. [ ] `git grep -nE "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"` over tracked files finds no debug token.
8. [ ] Failure copy appears when a mocked 403 App Check error is returned.

## 7. Test cases

- Unit: `chooseAppCheckConfig({ MODE:"development", DEV:true, VITE_APPCHECK_DEBUG:"true", VITE_APPCHECK_DEBUG_TOKEN:"t" })` → `{kind:"debug", token:"t"}`.
- Unit: `{ MODE:"hosting", DEV:false, VITE_APPCHECK_DEBUG:"true", VITE_APPCHECK_DEBUG_TOKEN:"t" }` → `{kind:"none"}` (debug ignored in hosting).
- Unit: hosting + enterprise key → enterprise; hosting + only v3 key → v3; both → enterprise.
- Unit: guard script on a temp dir containing `const x="<token>"` → exit code 1; clean dir → 0.
- Component: `/check` with mocked adapters throwing `{ status: 403, message: "App Check token is invalid" }` → "We couldn't verify this app with Google".
- **Privacy:** `appCheckStatus()` result object has no `token` field; spy on `console.*` during init in hosting mode → no token string printed.
- **Privacy (repo):** CI-style check in `pnpm test` for the web app: read `.gitignore` and assert `.env.local` and `.env.*.local` are listed.
- Manual: DevTools on the hosted site → Network → `exchangeRecaptchaEnterpriseToken` (or V3) returns 200; screenshot of App Check metrics in console for the README.

## 8. Status

Not started.
Notes: dev debug token already registered (Phase 0); hosted site key is Needs human; current `firebase.ts` enables debug mode whenever no site key exists, which would ship the debug token in a hosted build — fix with `chooseAppCheckConfig`.
