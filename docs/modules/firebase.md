# Module: firebase (project config, AI Logic, App Check, Auth, Firestore, Remote Config, Hosting)

## Project facts
| Item | Value |
|---|---|
| Project id | `scamshield-drgth` (`.firebaserc` → `default`) |
| Web app id | `1:329928957735:web:92d92ebce9092237c7d302` (one registration shared by web + extension) |
| AI Logic backend | Gemini Developer API (`GoogleAIBackend`), free tier. Enabled in console |
| Firestore | `(default)` in **asia-south1** (the first auto-created `nam5` DB was deleted) |
| Auth providers | Anonymous ✅, Google ✅ |
| App Check | Debug provider; debug token registered; **enforcement OFF** |
| Hosting | `https://scamshield-drgth.web.app`. **Not deployed yet** |
| SDK | `firebase@13.4.0` (`@firebase/ai` 3.1.0) |

## Files
| Path | Responsibility |
|---|---|
| `.firebaserc` | Project alias. Must hold a real id: a placeholder breaks every `firebase` CLI command and the Firebase MCP |
| `firebase.json` | Hosting (`apps/web/dist`, SPA rewrite `** → /index.html`, immutable cache on `/assets/**`), Firestore rules/indexes, Remote Config template |
| `firestore.rules` | Security rules (below) |
| `firestore.indexes.json` | Empty. Add composite indexes when community queries need them |
| `remoteconfig.template.json` | Parameters + defaults (below) |
| `.env.example` | Documents the `VITE_*` variables. Real values only in gitignored `apps/web/.env.local` and `apps/extension/.env.local` |
| `apps/web/src/lib/firebase.ts` | App init, App Check, anonymous auth, AI models, `onDeviceStatus()`, `adapters: ModelAdapters` |
| `apps/web/src/dev/setupChecks.ts` | Dev-only check: auth, on-device status, one real cloud call, Firestore allow/deny. Run in the page console: `(await import('/src/dev/setupChecks.ts')).runSetupChecks()` |
| `apps/web/src/lib/remoteConfig.ts` | **planned**: fetch + activate, typed getters, defaults mirrored from the template |
| `apps/web/src/lib/reports.ts` | **planned**: masked report write + community queries |
| `apps/extension/src/lib/firebase.ts` | **planned**: same adapters for the offscreen document |
| `scripts/seed-reports.ts` | **planned**: ~12 invented masked reports |

## Env vars (`VITE_*`, read via `import.meta.env`)
`VITE_FIREBASE_API_KEY, _AUTH_DOMAIN, _PROJECT_ID, _STORAGE_BUCKET, _MESSAGING_SENDER_ID, _APP_ID`, `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY` (empty for now), `VITE_APPCHECK_DEBUG` (`"true"` in dev and the extension), `VITE_APPCHECK_DEBUG_TOKEN` (registered UUID; **never commit, never ship in the hosted build**).

## Firebase AI Logic: verified API (firebase@13.4.0 typings + source, 2026-11-29)
- `getAI(app, { backend: new GoogleAIBackend() })`, then `getGenerativeModel(ai, HybridParams)`.
- `InferenceMode`: `PREFER_ON_DEVICE "prefer_on_device"`, `ONLY_ON_DEVICE "only_on_device"`, `ONLY_IN_CLOUD "only_in_cloud"`, `PREFER_IN_CLOUD "prefer_in_cloud"`.
- `HybridParams { mode, onDeviceParams?: { createOptions?: LanguageModelCreateOptions, promptOptions?: { responseConstraint } }, inCloudParams?: ModelParams }`. With `mode` set, any other top-level key is ignored (a warning is logged).
- `createOptions`: `{ expectedInputs?: [{type:"text"|"image"|"audio", languages?}], expectedOutputs?, monitor?, signal?, initialPrompts? }`. The SDK default is image + English text input. **Ours overrides it to text-only `en`.**
- Cloud structured output: `generationConfig: { responseMimeType: "application/json", responseJsonSchema: <plain JSON Schema> }`. Then omit `responseSchema` (the core schemas are plain JSON Schema). On-device structured output: `promptOptions.responseConstraint` = the same schema.
- `result.response.inferenceSource`: `InferenceSource.ON_DEVICE "on_device"` | `IN_CLOUD "in_cloud"`. Used for provenance.
- `model.initializeDeviceModel(onDownloadProgress?: (0..1) => void)` triggers the Nano download with progress. **It must run after a user gesture**, or a required download errors. Raw alternative: `createOptions.monitor(m => m.addEventListener("downloadprogress", e => e.loaded))`.
- Default hybrid cloud model: `gemini-3.5-flash-lite` (`DEFAULT_HYBRID_IN_CLOUD_MODEL`). We use `CLOUD_MODEL_FAST = "gemini-3.5-flash-lite"` (hybrid stage 1) and `CLOUD_MODEL_DEEP = "gemini-3.5-flash"` (second opinion). The latter was **verified by a real call**: valid schema JSON in about 13 s cold.
- Mode logic from SDK source (`callCloudOrDevice` + `ChromeAdapterImpl.isAvailable`):
  - `PREFER_ON_DEVICE`: on-device only if `LanguageModel.availability(createOptions) === "available"` **and** the request is compatible (non-empty, no `functionResponse`, images only `image/jpeg`/`image/png`). Otherwise it **silently goes to the cloud**. If the on-device call starts and throws, it does not fall back; it rethrows. This is why raw text only uses `ONLY_ON_DEVICE`.
  - `ONLY_ON_DEVICE`: throws `API_NOT_ENABLED` if `"unavailable"`, throws `UNSUPPORTED` if incompatible. If `downloadable`/`downloading`, it waits on the SDK's own download promise, then tries.
  - `PREFER_IN_CLOUD`: falls back to the device on `FETCH_ERROR` / `ERROR` / `API_NOT_ENABLED` errors.
  - `ONLY_IN_CLOUD`: always cloud.

### Our adapters (`lib/firebase.ts`)
| Model | Mode | Cloud model | Used by |
|---|---|---|---|
| `onDeviceModel(schema)` | `ONLY_ON_DEVICE` | n/a | `runOnDevice` (raw text) |
| `hybridModel(schema)` | `PREFER_ON_DEVICE` | `gemini-3.5-flash-lite` | `runHybrid` (masked) |
| `cloudModel(schema)` | `ONLY_IN_CLOUD` | `gemini-3.5-flash` | `runCloud` (masked) |
Models are cached per schema object (`WeakMap`). `onDeviceStatus()` calls `LanguageModel.availability(onDeviceCreate)` with the same options the SDK uses and returns `unavailable|downloadable|downloading|available`. Errors or a missing API count as `unavailable`.

## App Check
- `initializeAppCheck` runs at import time, before any AI call. If `VITE_APPCHECK_DEBUG === "true"` **or there is no site key**, it sets `self.FIREBASE_APPCHECK_DEBUG_TOKEN = VITE_APPCHECK_DEBUG_TOKEN || true`. The provider is `ReCaptchaEnterpriseProvider(siteKey)` if a key exists, else a `CustomProvider` that rejects (never called in debug mode).
- The extension uses the debug provider (judges accept debug tokens).
- **Needs human:** a reCAPTCHA key (Enterprise, or v3 if Enterprise needs billing) for `scamshield-drgth.web.app` / `.firebaseapp.com`, registered in App Check. If v3 is used, switch to `ReCaptchaV3Provider` (verify the name in the docs).

## Auth
- `export const ready = signInAnonymously(auth)`. Await `ready` before any Firestore write. It currently **swallows errors** (logs a warning), so check `auth.currentUser` before writing.
- Google sign-in (Tier 3 family circle): `signInWithPopup` + `GoogleAuthProvider` on the web (verify). Link it to the anonymous user (`linkWithPopup`) to keep the uid. In the extension, OAuth popups don't work from offscreen/content scripts. Do family linking on the web app.

## Firestore data model and rules (`firestore.rules`)
| Path | Fields | Who |
|---|---|---|
| `reports/{id}` | `category` (one of 9 categories, **no `none`**), `maskedText` (string ≤500 chars, no run of 7+ digits), `site ∈ whatsapp\|gmail\|sms\|web\|other`, `language` (unvalidated), `createdAt == request.time` (use `serverTimestamp()`), `uid == auth.uid` | **read: anyone** (even signed-out). **create: signed in**, exact key set (`hasOnly`). **update/delete: never** |
| `families/{familyId}` | `members: uid[]` (+ anything) | read/update: members. create: if the creator's uid is in `members` |
| `families/{id}/alerts/{alertId}` | `category`, `maskedSnippet` (same `looksMasked`), `createdAt == request.time` (+ anything) | read/create: members (via `get()` on the parent). update/delete: never |
| everything else | n/a | denied |
Verified: a masked report was allowed; a report with `03110000482` was rejected.
**Weaknesses (fix before Tier 3 or the security pass):**
- `looksMasked` only rejects runs of 7+ digits. Grouped numbers pass: `0110 2233 4455`, `4111 1111 1111 1111`, `0300 000 0123`. Emails, names and IBAN-with-spaces aren't checked. The client-side `redact` + `containsPii` is the real guard. Consider also rejecting `\d{4}[ -]\d{4}` and `@`.
- `families` update is unrestricted for members (anyone in it can rewrite `members`). Create lets you add arbitrary uids. Join-by-code is impossible because a non-member can't add themselves. It needs an `invites/{code}` doc or a rule that allows `members` to grow by exactly `request.auth.uid` when a valid code matches.
- `alerts` has no `hasOnly` key list and no sender uid. `reports.language` is not validated.

## Remote Config (`remoteconfig.template.json`)
| Key | Type | Default | Maps to |
|---|---|---|---|
| `escalation_threshold` | NUMBER | `0.6` | `CheckOptions.escalationThreshold` |
| `cloud_escalation_enabled` | BOOLEAN | `true` | `CheckOptions.cloudEscalationEnabled` |
| `scam_keywords_extra` | JSON | `[]` | `CheckOptions.extraKeywords` (stage 0, +0.15 each) |
| `prompt_version` | STRING | `v1` | compare with core `PROMPT_VERSION` |
| `community_enabled` | BOOLEAN | `true` | show or hide `/community` |
Client (planned, verify names): `getRemoteConfig(app)`, `remoteConfig.defaultConfig = {...}`, `settings.minimumFetchIntervalMillis` (short in dev), `fetchAndActivate`, `getValue(rc, key).asNumber()/asBoolean()/asString()`. Always fall back to the template defaults offline.

## Commands (run from the repo root, where `.firebaserc` lives)
- `firebase deploy --only firestore` (rules + indexes) · `firebase deploy --only hosting` · `firebase deploy --only remoteconfig`.
- The root `package.json` has a `deploy` script (web build + `hosting,firestore`). **Run it as `pnpm run deploy`**: plain `pnpm deploy` is pnpm's built-in command.
- The Firebase MCP tools (`firebase_get_environment`, `firestore_*`, `remoteconfig_*`, `firebase_validate_security_rules`) work once `.firebaserc` is valid.

## Gotchas
- **The debug token would be embedded in a hosted build.** Vite loads `.env.local` in production mode too, so `vite build` inlines `VITE_APPCHECK_DEBUG_TOKEN` and debug mode into `dist`. Before deploying, build with those unset (e.g. `apps/web/.env.production.local` setting `VITE_APPCHECK_DEBUG=false` and an empty `VITE_APPCHECK_DEBUG_TOKEN`). Then grep `apps/web/dist` for the token. Also note `!siteKey` alone turns debug mode on.
- **ONLY_ON_DEVICE is only safe if `LanguageModel` exists when the model is created.** `chromeAdapterFactory` returns `undefined` when `window.LanguageModel` is missing, and `callCloudOrDevice` with no adapter **goes to the cloud even in ONLY_ON_DEVICE**, using the default `gemini-3.5-flash-lite`. Today `runOnDevice` is only reached after `isOnDeviceAvailable()` returned true, but the adapter itself has no guard. Add `if (typeof LanguageModel === "undefined") throw` inside `runOnDevice`, and optionally assert `inferenceSource === ON_DEVICE`.
- On-device `createOptions` are text-only English. The screenshot check needs a separate model with `expectedInputs: [{type:"image"}, {type:"text", languages:["en"]}]`, and its availability must be checked with those same options. Roman Urdu is Latin script, so the `en` session is used. Urdu script escalates via `language`.
- DevTools-MCP-attached tabs report `LanguageModel.availability() = "unavailable"`, while normal tabs on the same origin report `downloading`. That's a tooling quirk. Verify on-device in a normal tab or over raw CDP.
- Whether the web Prompt API needs a flag or origin trial in judges' Chrome is unverified. The dev profile has `prompt-api` enabled. Extensions have the Prompt API shipped (Chrome 138+).
- The first cloud call is slow (~13 s cold). Show a designed loading state, not a spinner-only wait.
- Firestore is in asia-south1. Region can't be changed without deleting the DB.
