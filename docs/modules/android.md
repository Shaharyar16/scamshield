# Module: android (ScamShield for Android)

`apps/android`: Kotlin, Jetpack Compose, Gradle KTS. It is the same product and the same privacy design as the web app and the extension, on the same Firebase project (`scamshield-drgth`).

The story for judges:
- On flagship phones, checks run on the phone with Gemini Nano (AICore, through the ML Kit Prompt API).
- On the budget phones most people in Pakistan use, Nano is not available. There, the app masks names, numbers and account details **on the phone** first, and then asks cloud Gemini.
- Both paths go through one Firebase AI Logic hybrid API.

## Verified SDK facts (checked 2026-11-29 against the official docs)

Sources:
- firebase.google.com/docs/ai-logic/hybrid/android/get-started
- …/hybrid/android/configuration-options
- …/hybrid/android/generate-structured-output
- developer.android.com/ai/hybrid
- developers.google.com/ml-kit/genai (device list)

Versions were cross-checked with Google Maven (`maven-metadata.xml`).

### Dependencies
The on-device SDK is **not** in the BoM. Pin it explicitly.

```kotlin
implementation("com.google.firebase:firebase-ai:18.2.0")              // latest stable on Maven
implementation("com.google.firebase:firebase-ai-ondevice:16.0.0-beta08") // latest; experimental
implementation("com.google.firebase:firebase-appcheck-debug:20.1.0")
ksp("com.google.firebase:firebase-ai-ksp-processor:17.0.0")            // for @Generable schemas
// plugins: com.google.gms.google-services (4.6.0), com.google.devtools.ksp, org.jetbrains.kotlin.plugin.serialization
```

- On-device inference needs firebase-ai 17.10.0 or later (BoM 34.10.0 or later).
- Latest BoM at the time of checking: 35.2.0.
- Latest AGP: 9.5.3.
- Latest Compose BoM: 2026.11.01.

### Model creation
The API is experimental. Opt in with `@OptIn(PublicPreviewAPI::class)`.

```kotlin
val model = Firebase.ai(backend = GenerativeBackend.googleAI())
  .generativeModel(
    modelName = "gemini-3.5-flash-lite",   // cloud model, required for PREFER_* and ONLY_IN_CLOUD
    generationConfig = generationConfig { … },                  // cloud-side config
    onDeviceConfig = OnDeviceConfig(mode = InferenceMode.ONLY_ON_DEVICE, maxOutputTokens = 256, temperature = …, topK = …, seed = …, candidateCount = 1, modelOption = …)
  )
```

- The config is fixed for the life of the instance. A different config needs a new `GenerativeModel`.

### Inference modes
| Mode | What it does |
|---|---|
| `PREFER_ON_DEVICE` | Uses on-device when it is available and supports the request. Otherwise it logs an error and falls back to the cloud. |
| `ONLY_ON_DEVICE` | Uses on-device when it is available and supports the request. Otherwise it throws. |
| `PREFER_IN_CLOUD` | Uses the cloud when online. Falls back to on-device only when offline. |
| `ONLY_IN_CLOUD` | Uses the cloud. Otherwise it throws. |

### Where inference ran
- `response.inferenceSource` is `InferenceSource.ON_DEVICE` or `IN_CLOUD`.
- For `generateObject`, read it from `result.response.inferenceSource`.

### Model status, download and warm-up (Kotlin only)
- `FirebaseAIOnDevice.checkStatus()` returns `OnDeviceModelStatus.UNAVAILABLE | DOWNLOADABLE | DOWNLOADING | AVAILABLE`.
  - **Deprecated in firebase-ai-ondevice 16.0.0-beta08** (compiler warning: "Use `GenerativeModel.OnDeviceExtension` from `firebase-ai` instead"). The app uses `model.onDeviceExtension?.checkStatus()` (`com.google.firebase.ai.OnDeviceModelStatus`, same four values; `onDeviceExtension` is null when there is no on-device SDK).
- `FirebaseAIOnDevice.download()` returns a `Flow<DownloadStatus>`: `DownloadStarted(bytesToDownload)`, `DownloadInProgress(totalBytesDownloaded)`, `DownloadCompleted`, `DownloadFailed`.
- The SDK never starts a download by itself.
- `onDeviceExtension?.warmUp()` loads the model into memory.
- AICore (a system service) owns the model. There is one model per device, shared by all apps.

### Structured output
- Supported both on-device and in the cloud, through `model.generateObject(schema, prompt)` and `response.getObject()`.
- **On-device and hybrid modes (`ONLY_ON_DEVICE`, `PREFER_ON_DEVICE`, `PREFER_IN_CLOUD`) require `@Generable`.** That means a Kotlin `@Serializable @Generable data class` with an **empty `companion object`**, processed by KSP, which generates `Type.firebaseAISchema()`.
  - Manual schemas and bare `enum class` annotations are not supported on-device.
  - Wrap enums in a data class.
  - `@Guide(description, minItems, maxItems, …)` describes fields.
  - Nullable fields and fields with defaults are optional.
- `ONLY_IN_CLOUD` also accepts manual `JsonSchema.obj(...)`, with the raw JSON in `response.response.text`.
- In the cloud, the SDK sets `responseMimeType = application/json` itself.

### Images
- On-device takes **one `Bitmap` plus text**.
- Image-only input, more than one image, non-Bitmap files and file URLs are not supported on-device. `ONLY_ON_DEVICE` throws on these.

### On-device limits
- Single-turn only: no chat and no tools.
- At most 4000 tokens per request in total. Keep output to 256 tokens or fewer.
- **Foreground only.**
  - The SMS receiver and the notification listener cannot run Nano while the app is in the background.
  - Background checks use stage 0. When the user allows it, they also use the masked cloud check. The full on-device check runs when the user opens the warning.
- Only English and Korean are validated. Urdu-script text goes to the masked cloud, as on the web.
- AICore enforces a per-app quota. Too many requests return `ErrorCode.BUSY`.
- Firebase AI monitoring shows nothing for on-device calls.

### Devices
- The Prompt API works only on the flagships listed on developers.google.com/ml-kit/genai#device-support: Pixel 9, 10 and 11, Galaxy S25 and S26, recent Xiaomi, OnePlus, OPPO and vivo flagships, and similar.
- **The emulator has no AICore model.** `checkStatus()` returns `UNAVAILABLE`, so the emulator demonstrates the budget-phone path: mask on the phone, then the cloud.
- The on-device path is coded and unit-tested with a fake adapter. Testing it on a real phone is a Needs human item.

### App Check
- Emulator and sideloaded builds use `DebugAppCheckProviderFactory`.
- Play Integrity is not usable for a sideloaded APK, because it requires installation from Google Play.
- We pre-seed a **registered** debug token, so a fresh install works without anyone reading logcat. The token comes from the gitignored `apps/android/appcheck-debug.properties`, through BuildConfig.
- Register a token with `node scripts/dev/android-appcheck-token.mjs`. It uses the local Firebase CLI login and the App Check REST API `projects/scamshield-drgth/apps/<androidAppId>/debugTokens`.
- The registered token is named "android-sideload-judging (revoke after judging)".
- **Revoke it after judging.**

## Privacy invariant on Android (same as CLAUDE.md)
- Raw text goes **only** to the `ONLY_ON_DEVICE` model, with these guards:
  - re-check `checkStatus() == AVAILABLE` right before the call;
  - only when the app is in the foreground;
  - reject the result unless `inferenceSource == ON_DEVICE`.
- `PREFER_ON_DEVICE` and `ONLY_IN_CLOUD` receive masked text only.
- Unmasking happens only on the phone.
- A tripwire unit test fails if any fixture PII string reaches the cloud adapter.
- Firestore receives only masked reports and family alerts, under the existing rules.

## Firebase registration
| Item | Value |
|---|---|
| Android app | "ScamShield Android" |
| Package | `com.scamshield.app` |
| App ID | `1:329928957735:android:59fa62f0b40d8f9bc7d302` |
| `google-services.json` | Gitignored |

To fetch `google-services.json`:

```
firebase apps:sdkconfig ANDROID 1:329928957735:android:59fa62f0b40d8f9bc7d302 --project scamshield-drgth -o apps/android/app/google-services.json
```

## Toolchain on the dev laptop (command line only)
- **SDK:** `D:\dev\android-sdk`, with:
  - cmdline-tools **19.0**;
  - platform-tools;
  - emulator 37.3;
  - platforms 36 and 37.0;
  - build-tools 37.0.0;
  - the `android-36;google_apis;x86_64` system image.
- **Why cmdline-tools 19.0:** 23.0's `sdkmanager` hands off to the new "Android CLI". That bundles a JRE whose `prefs.dll` is blocked by Windows Application Control on this laptop. 19.0 is the classic Java tool, and it runs on JDK 21.
- **User env vars:**
  - `ANDROID_HOME` and `ANDROID_SDK_ROOT`: `D:\dev\android-sdk`;
  - `ANDROID_USER_HOME` and `ANDROID_EMULATOR_HOME`: `D:\dev\android-user`;
  - `ANDROID_AVD_HOME`: `D:\dev\android-user\avd`;
  - PATH additions: `platform-tools`, `emulator`, `cmdline-tools\latest\bin`.
- **JDK:** Temurin 21 at `D:\dev\jdk21`, for the Android build only, set with `org.gradle.java.home`. The global `JAVA_HOME` stays JDK 26. `GRADLE_USER_HOME` is `D:\dev\gradle`.
- **Acceleration:** WHPX is installed and usable (`emulator -accel-check`).
- **AVD `ss_pixel_api36`:** a Pixel 7 profile with 2048 MB RAM, 2 cores, a 4 GB data partition and fast boot. Start it with:

  ```
  emulator -avd ss_pixel_api36 -no-window -no-audio -no-boot-anim -gpu swiftshader_indirect
  ```

  Stop it with `adb emu kill`.
- **RAM rules:** one emulator at a time; check that 2 GB or more is free before booting; at most one subagent while the emulator runs; run `gradlew --stop` after a long block of work.

## Project layout (Phase 7a)
| Path | What it is |
|---|---|
| `settings.gradle.kts`, `build.gradle.kts`, `gradle/libs.versions.toml` | Two modules, `:core` and `:app`; every version is in the catalog |
| `gradle.properties` | `org.gradle.java.home=D:/dev/jdk21`, `-Xmx2g`, Kotlin daemon 1 GB, parallel, configuration cache, build cache |
| `local.properties` (gitignored) | `sdk.dir=D\:\\dev\\android-sdk` |
| `core/` | Pure Kotlin/JVM port of `packages/core`, package `com.scamshield.core`. No `android.*`, no Firebase. Deps: kotlinx-serialization-json, kotlinx-coroutines-core |
| `core/src/main/kotlin/com/scamshield/core/` | `JsRegex.kt` (see below), `Types.kt`, `Heuristics.kt`, `LinkLists.kt`, `Links.kt` (rules part of links.ts), `Names.kt`, `Redact.kt`, `Sanitize.kt`, `Labels.kt` (verdict, signal and placeholder copy), `Prompts.kt`, `Schema.kt`, `Router.kt`. Same function names as the TS (`analyzeHeuristics`, `maskText`, `checkMessage`, `secondOpinion`, `calibrateVerdict`, `reconcileFlags`, ...) |
| `core/src/test/` | `ParityTest` (golden replay), `PrivacyTripwireTest`, `TestSupport.kt`; `resources/parity/golden.json` |
| `app/` | `com.scamshield.app`: `ScamShieldApp` (Firebase + App Check), `AppCheckSetup`, `MainActivity` (themed placeholder), `ui/theme/Theme.kt` (tokens), `ai/Schemas.kt` (`@Generable`), `ai/FirebaseModels.kt` (the three models + `ModelAdapters`); `src/test/.../SchemaParityTest` |
| `tools/parity-golden.ts`, `tools/check-parity.mjs` | Golden generator (runs the TS core) and staleness check |

Versions chosen (2026-11-29):
- Gradle **9.9.3** (wrapper, SHA-256 pinned). AGP **9.5.3**, which has Kotlin built in (no `org.jetbrains.kotlin.android` plugin). Kotlin **2.4.21** (the KGP version comes from `kotlin.jvm` with `apply false` in the root; the compose and serialization plugins use the same version). KSP **2.3.14**. google-services **4.6.0**.
- Compose BoM **2026.09.00** (Compose 1.12.1). Firebase BoM 35.2.0 (auth, firestore and config are in the catalog, not used yet). firebase-ai 18.2.0, firebase-ai-ondevice 16.0.0-beta08, firebase-ai-ksp-processor 17.0.0, firebase-appcheck-debug 20.1.0.
- compileSdk and targetSdk **37** (platform `android-37.0`). minSdk **26** (firebase-ai-ondevice needs 26). Java and Kotlin target 17.
- Compose BoM 2026.11.01 (Compose 1.13) needs compileSdk **37.1** (AAR metadata). Only 37.0 is installed, so the BoM is pinned to 2026.09.00 (minCompileSdk 37.0). Installing `platforms;android-37.1` would allow the newer BoM.
- `gradlew testDebugUnitTest` also runs `:core:test` (core registers a `testDebugUnitTest` alias task).

### JS regex compatibility (`JsRegex.kt`)
Every rule regex is copied **verbatim** from the TS source into a Kotlin raw string and built with `jsRegex(source, flags)`. It rewrites JS semantics into explicit Java patterns, so the JVM tests and the phone (Android's ICU regex makes `\d`, `\w` and `\b` Unicode-aware) behave like V8:
- `\d` → `[0-9]`, `\w` → `[A-Za-z0-9_]`, `\s` → the JS whitespace set, `\b` → an ASCII word-boundary lookaround;
- `$` → `\z` (Java's `$` also matches before a final line break), `.` → `[^\n\r\u2028\u2029]`;
- `[` and `&` are escaped inside classes; flag `i` → `CASE_INSENSITIVE | UNICODE_CASE`.
- JS `trim()` is `jsTrim()` (JS whitespace set). `Number(x.toFixed(2))` is `BigDecimal(x).setScale(2, HALF_UP)`.
- Known theoretical gap: JS non-`u` regexes count UTF-16 code units in `{0,40}`-style quantifiers, Java counts code points. This only differs for emoji or other astral characters inside such a span. No fixture has any.

### Parity and tripwire
```
node --experimental-strip-types apps/android/tools/parity-golden.ts    # regenerate core/src/test/resources/parity/golden.json
node apps/android/tools/check-parity.mjs                                # exit 1 if the golden is stale vs packages/core
apps/android/gradlew.bat testDebugUnitTest assembleDebug                # ParityTest + PrivacyTripwireTest + app tests + APK
```
- The golden holds, for all 120 fixtures:
  - stage 0 (score, signals, needsModel, script, language, matches, candidates with spans), the same with Remote Config keywords, rulesVerdict, stage0Verdict, rulesOnlyVerdict;
  - detectNames, maskText, maskText with names and a hidden word, plain redact (masked text, map and counts, in order), residualNameRisk, looksMaskedForUpload, containsPii, unmask, truncateMasked;
  - findLinks + analyzeLink, stripUnverifiedContacts, tidySentence;
  - three router scenarios with recorded mock replies: Nano unavailable → masked hybrid; Nano available → on-device verdict (calibration, flag reconciliation, names, shouldEscalate); second opinion (unmasking, contact stripping). The exact prompts sent are compared too.
  - 21 fields × 120 fixtures = 2,520 values, all identical.
- `PrivacyTripwireTest` (12 tests) runs every fixture through the Kotlin router with fake adapters. It fails if any fixture PII string, or any run of 7+ digits, reaches `runHybrid` or `runCloud`. Paths: Nano unavailable; unavailable + hidden words; hybrid ran on-device anyway; Nano available (with and without model names); Nano throws mid-call (one retry, then masked hybrid); low-confidence auto-escalation; explicit "Explain" (refused without confirmation, refused when Remote Config is off); `runOnDevice` answering with source `IN_CLOUD` or `UNKNOWN` (rejected, never retried, masked fallback); on-device timeout (rules-only; masked only when the app opts in); short safe chats (no model call).
- Android addition to the adapter contract: `runOnDevice` returns `OnDeviceText(text, source)`. Core uses the answer only when `source == ON_DEVICE`. Any other source is never retried (raw text), and the check falls through to the masked path (or rules-only when the cloud is not allowed).
- Not ported yet: the TS Phase 8 streamed early verdict (`runOnDeviceStream`, `onEarlyResult`, `earlyVerdictFields`, `partial`), which was uncommitted work in `packages/core` on 2026-11-29. `modelCanChangeVerdict` (skip stage 1 for reassurance-only text) **is** ported. Also not ported: screenshot, practice, family, report, community and the link-check copy (pure helpers; port them when the Android feature needs them).
- Finding (TS behaviour, mirrored): a word the user chooses to hide that also appears in a link domain (`Leopards` in `leopards-pk.live`) stays visible inside `[link: …]`. `containsPii` then throws `PrivacyViolation` and nothing is sent (fixtures s19, s45). Safe, but the check fails instead of masking. Worth a core fix.

### App Check debug secret (verified with `javap` on firebase-appcheck-debug 20.1.0)
`DebugAppCheckProvider` resolves its secret in this order:
1. an `InternalDebugSecretProvider` component;
2. the string resource `firebase_app_check_debug_token` (declared empty in the library), used **only when the app is debuggable** (a release build logs a security warning and ignores it);
3. SharedPreferences `com.google.firebase.appcheck.debug.store.<FirebaseApp.persistenceKey>`, key `com.google.firebase.appcheck.debug.DEBUG_SECRET` (`StorageHelper`);
4. a random UUID, saved to (3) and logged.

The debug build sets (2) with `resValue` from `appcheck-debug.properties` (`APPCHECK_DEBUG_TOKEN`, also in `BuildConfig`). `AppCheckSetup` also pre-seeds (3) before installing `DebugAppCheckProviderFactory`. Release builds get an empty token. A missing properties file still builds, with an empty token.

### Firebase adapter skeleton (`app/.../ai/FirebaseModels.kt`)
- Three lazily created models on `Firebase.ai(backend = GenerativeBackend.googleAI())`, cloud model `gemini-3.5-flash-lite`: ONLY_ON_DEVICE (`maxOutputTokens = 256`), PREFER_ON_DEVICE, ONLY_IN_CLOUD.
- `runOnDevice` checks, right before the call, that the app is in the foreground (`ProcessLifecycleOwner` at least STARTED) and that `checkStatus() == AVAILABLE`; otherwise it throws `OnDeviceUnavailable`. It reports `response.inferenceSource`.
- Structured output uses `generateObject(Type.firebaseAISchema(), prompt)`. The object is re-encoded as JSON with the TS field names and parsed by core. `SchemaParityTest` checks the field names and enum values against core.
- It compiles but is not called yet (no cloud calls in 7a).


## Check screen and second opinion (Phase 7b)
| Path | What it is |
|---|---|
| `app/src/main/res/font/` | Bitter 700/800/900 (static instances of `Bitter[wght].ttf`, made with fontTools) and Fira Sans 400/500/600, from github.com/google/fonts. OFL texts and notes in `app/src/main/assets/licenses/` |
| `ui/theme/Theme.kt` | Colour tokens from base.css (plus the mockups' one-off amber/cloud/pii values), `Bitter`/`FiraSans` families, `SsType` scale (body 17 sp, message 18 sp, meta 15 sp; all sp, so it follows the font scale) |
| `ui/components/Stamp.kt` | `VerdictStamp`: -7 degrees, 4 dp border + 2 dp outline 5 dp out, uppercase Bitter Black, generated ink-grain mask (DstIn), 180 ms land once; skipped when `ANIMATOR_DURATION_SCALE == 0` ("Remove animations"). Big word capped at 1.15x font scale so "Check first" fits |
| `ui/components/Components.kt`, `Messages.kt`, `Icons.kt` | Buttons (52 dp), tags, meter (progress semantics), notices, `BandedText` (draws flag underlines, PII highlight and placeholder chips from the text layout), `FlaggedMessage` (numbers match the list), `MaskedText`, `PiiText`, line icons (laptop became a phone) |
| `ui/AppUi.kt`, `ui/CheckScreen.kt`, `ui/ExplainScreen.kt` | Root (`CheckApp`), top bar with Nano status, consent sheet (drawn in-window with a scrim; underlying content hidden from TalkBack; Back closes it), "Ask before sending to the cloud" switch row, the check screen states and the explain screen |
| `check/CheckController.kt` | Pure-Kotlin state machine (no android.*): quick look, upgrade, consent, stop waiting, errors, explain. Interfaces `SettingsStore`, `DeviceEnvironment`, `CheckConfig` (RC template defaults) |
| `check/CheckState.kt`, `Copy.kt`, `Tracking.kt` | UI state; phone copy (web wording, "laptop" -> "phone"), `headlineFor`, `formatSwapFooter`, `reportStepsFor`; `TrackedAdapters` (stage events + last cloud error), `classifyCloudError` (429 daily vs busy, same regexes as the web + `QuotaExceededException` by name) |
| `check/CheckViewModel.kt`, `platform/Platform.kt` | ViewModel host; DataStore settings (`ask_before_cloud`, unset = ON unless Nano is AVAILABLE); `AndroidEnvironment` (Nano status via `onDeviceExtension.checkStatus()`, connectivity callback) |
| `src/debug/.../debugtools/` | `DebugTools` + `FakeCloudAdapters`/`FakeCloud`: debug-only fake cloud (see below). `src/release/.../DebugTools.kt` is a no-op: release builds have no fake code at all |
| `MainActivity` | `singleTop`; `ACTION_SEND` `text/plain` intent filter ("Check with ScamShield") starts a fresh check with the shared text |

Flow: "Check this message" shows the stage-0 quick look at once (`rulesOnlyVerdict`), then core `checkMessage` runs through `TrackedAdapters`. With Nano unavailable and "Ask before sending" on (the default then), core returns rules-only (`cloud_not_allowed`) without calling anything, and the consent sheet opens with `maskText(text, detectNames(text), hidden)`: the exact text core would send. "Send the masked copy" re-runs with `userConfirmed`; "Don't send" keeps the quick check. Residual capitalised words (`residualNameRisk`) can be hidden from the sheet. A 429 on the hybrid call becomes the "cloud limit" (daily) or "busy" banner on the kept quick result; no automatic retry, and Explain is disabled after a daily-limit hit. Offline: quick check only, no sheet. "Explain in detail" asks again unless the identical masked text was already approved, then `secondOpinion` (ONLY_IN_CLOUD) masks with the check's names + hidden words and unmasks on the phone. `shouldEscalate` starts it automatically (never when asking is on).

### Fake cloud (debug builds only)
Default in debug: **on** (canned, schema-valid answers built from the masked prompt; 1.6 s / 2.2 s delays; placeholders come back and are unmasked locally). A note on the check screen says so. ONLY_ON_DEVICE calls are never faked. The choice is remembered (SharedPreferences `scamshield_debug_tools`).
```
adb shell am start -n com.scamshield.app/.MainActivity --es fake_cloud off    # real Firebase AI Logic cloud (spends quota)
adb shell am start -n com.scamshield.app/.MainActivity --es fake_cloud on     # canned answers (default)
adb shell am start -n com.scamshield.app/.MainActivity --es fake_cloud limit  # every cloud call fails with a 429 daily limit
adb shell am start -n com.scamshield.app/.MainActivity --es fake_cloud busy   # every cloud call fails with a 429 per-minute limit
```
Release builds: always the real cloud (the release source set has no fake).

### Screenshots (JVM, no emulator)
Robolectric 4.18.1 (native graphics, `@Config(sdk = [36])`, plain `Application` so Firebase isn't started) + Roborazzi 1.79.0 (library only, no Gradle plugin). States come from the real `CheckController` with fake adapters.
```
apps/android/gradlew.bat :app:testDebugUnitTest -Pscreenshots --tests "*ScreenshotTest*"
```
writes `docs/screenshots/android/{check-empty,check-checking,check-scam,check-checkfirst,check-safe,consent-sheet,explain-result,cloud-limit}.png` (411 x 891 dp at xhdpi; explain-result is the full page, 411 x 1900 dp). Without `-Pscreenshots` the class is skipped.

## Status
- Setup done (Part 1): toolchain, AVD, Firebase app, App Check debug token, docs verified.
- **7a done (2026-11-29):** Gradle project; `:core` Kotlin port with parity (120/120 fixtures, 2,520/2,520 fields) and the privacy tripwire (12 tests); app shell (Firebase, App Check debug provider with the pre-seeded token, themed placeholder screen); Firebase adapter skeleton. `gradlew testDebugUnitTest assembleDebug` is green (18 unit tests). Not run on the emulator yet.
- **7b built (2026-11-29, not run on the emulator yet):** check screen (empty, checking with quick look and elapsed seconds, scam / check first / safe, quick-check-only reasons, error, privacy refusal, offline, cloud limit), consent sheet, Explain in detail, share-to-check, DataStore setting, fonts, stamp, debug fake cloud. `gradlew testDebugUnitTest assembleDebug` green: 18 new `CheckControllerTest` tests (quick look then upgrade, Nano unavailable masked hybrid, ask default + decline sends nothing, accept sends exactly the preview, hide a word, 429 daily/busy, explain masked + unmask locally, explain 429, offline, ordinary chat, stop waiting, setting persisted, shared text, app-level fixture tripwire through check + explain, fake cloud schema-valid for all fixtures, fake modes never reach the real cloud, error classification) + 4 schema + 2 parity + 12 tripwire. Zero real cloud calls were made. 8 Roborazzi screenshots.
- Deviations from the web: the "What to do" box is not repeated (the headline is the one next step, as on the web after QA3); the explain boxes come before the answer (web QA4); "Report this scam" and "It's not a scam" are not on Android yet; the top-bar tag says "No Gemini Nano" (the empty state explains in full); Remote Config is not wired (template defaults in `CheckConfig`).
- Next: emulator check of 7b (fake cloud, then one real masked call), then Remote Config, history, SMS/notification checks.
