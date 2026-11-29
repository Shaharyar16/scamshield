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
node apps/android/tools/check-parity.mjs                                # exit 1 if any golden (incl. scamwave, learned) or the model copy is stale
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
- Not ported yet: the TS Phase 8 streamed early verdict (`runOnDeviceStream`, `onEarlyResult`, `earlyVerdictFields`, `partial`), which was uncommitted work in `packages/core` on 2026-11-29. `modelCanChangeVerdict` (skip stage 1 for reassurance-only text) **is** ported. Also not ported: practice and the link-check copy (screenshot, report, family and community are ported, see 7d and 7f part 2).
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

Flow: "Check this message" shows the stage-0 quick look at once (`rulesOnlyVerdict`), then core `checkMessage` runs through `TrackedAdapters`. With Nano unavailable and "Ask before sending" on (the default then), core returns rules-only (`cloud_not_allowed`) without calling anything, and the quick verdict is shown with one primary button, "Check with Gemini in the cloud (masked)" (QA7: the sheet never opens by itself, for typed, shared, warning and sample checks alike, as on the web). That button opens the consent sheet with `maskText(text, detectNames(text), hidden)`: the exact text core would send. "Explain in detail" is hidden while that button shows (web `canAskCloud`). "Send the masked copy" re-runs with `userConfirmed`; "Don't send" keeps the quick check. Residual capitalised words (`residualNameRisk`) can be hidden from the sheet. A 429 on the hybrid call becomes the "cloud limit" (daily) or "busy" banner on the kept quick result; no automatic retry, and Explain is disabled after a daily-limit hit. Offline: quick check only, no sheet. "Explain in detail" asks again unless the identical masked text was already approved, then `secondOpinion` (ONLY_IN_CLOUD) masks with the check's names + hidden words and unmasks on the phone. `shouldEscalate` starts it automatically (never when asking is on).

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

## Incoming SMS protection (Phase 7c)
| Path | What it is |
|---|---|
| `sms/SmsTriage.kt` | Pure: `triageSms(text)` = stage 0 only (`analyzeHeuristics`, skipped for ordinary chat, then `rulesVerdict`). Scam / check first gives `SmsWarning(verdict, category, title, text)`, otherwise null. `smsWarningCopy` (plain words per category, "may be" for check first, always ends "Tap to see why."). `maskedSenderLabel` ("From a number ending in 82" / "From a named sender") |
| `sms/SmsProtection.kt` | `SmsReceiver` (manifest, `SMS_RECEIVED`, `android:permission="BROADCAST_SMS"`; joins multipart PDUs per sender via `Telephony.Sms.Intents.getMessagesFromIntent`), `SmsProtection.handle` / `build` / `contentIntent`, channel `scam_warnings` "Scam warnings" (IMPORTANCE_HIGH) |
| `sms/PendingSmsStore.kt` | The warned text, keyed by a random UUID: memory plus one file in `noBackupFilesDir/pending_sms/` (app-private, allowBackup off). Removed when opened; 24 h expiry, at most 20; ids are checked against a UUID regex before any file access |
| `sms/SmsSettings.kt` | SharedPreferences `scamshield_sms` (synchronous reads for the receiver): the switch and today's / total counts (checked, warned). `SmsSettingUi` for the row |

- **Background = stage 0 only.** No model (Nano is foreground-only), no network. On the 120 fixtures: 54/54 scam and 15/15 suspicious warn; 51/51 safe stay silent.
- **Notification:** title and text come from the category only (for example "This looks like a fake prize message" / "Don’t share any code or pay a fee. Tap to see why."); the sub-text is the masked sender label. `VISIBILITY_PRIVATE`, with a public version titled "ScamShield found a message to check" (no text, no digits). Stamp red for scam, amber for check first. Never the message, never the number.
- **Tap:** `PendingIntent.getActivity` (explicit `MainActivity`, `FLAG_IMMUTABLE`, action `com.scamshield.app.action.CHECK_SMS`; the id is the only extra). `MainActivity` takes the text from the store and calls `checkShared`: the full foreground pipeline (Nano when available; otherwise the masked hybrid with the usual ask-first sheet). An unknown or reused id shows "That warning was already opened or is too old. Nothing was sent."
- **Setting:** a "Check incoming text messages" row under "Ask before sending to the cloud" (hidden without telephony). Turning it on first shows one note ("Before you turn this on … Your phone will ask you next …"), then `RequestMultiplePermissions` asks for `RECEIVE_SMS` (+ `POST_NOTIFICATIONS` on API 33+). It is on only when everything is granted. If refused: an amber note and "Open phone settings". Re-checked in `onResume`. Turning it off clears the store. When on: "Today: N text messages checked on this phone, M warnings."
- The receiver does nothing, not even counting, unless the switch is on and `RECEIVE_SMS` is granted.
- Debug builds: `adb shell am start -n com.scamshield.app/.MainActivity --ez sms_protection true` flips the switch (the permissions are still needed: `pm grant`).

## Share target and screenshot check (Phase 7d)
| Path | What it is |
|---|---|
| `shot/ShareInput.kt` | `ACTION_SEND` → `Text` / `Image(uri)` (`EXTRA_STREAM` or ClipData; **content:// only**, never file://) / `Unsupported` (other types, empty) / null (not a share) |
| `shot/ImageLoading.kt` | Bounds first, power-of-two `inSampleSize`, then `createScaledBitmap` to long side ≤ 1024 px, ARGB_8888 software bitmap; over 200 MP is refused. Read through the granted content URI, no storage permission |
| `shot/ScreenshotController.kt` | Pure, generic over the image type. Nano AVAILABLE and `isOnDeviceImageAvailable()`: core `checkScreenshot` (ONLY_ON_DEVICE) → RESULT. Otherwise (or `ScreenshotUnavailable` at call time): `TextReader` (ML Kit) → the words go to `CheckController.useScreenshotText` (EDITING, editable). No words → NO_TEXT. Timeout, parse error or `OnDeviceSourceMismatch` → ERROR with "Try again", "Read the words instead", "Type it instead" (a mismatched source is never retried automatically) |
| `shot/MlKitTextReader.kt` | `com.google.mlkit:text-recognition` **16.0.1** (latest on Google Maven; bundled Latin model) |
| `check/ScreenshotText.kt` | Android only: `looksLikePaymentReceipt` (an amount plus "successful/sent/paid/transaction…"). `paymentScreenshotFloor`: safe becomes check first / fake payment, core's impossible time/date are added as underlined flags, screenshot advice. A scam is never lowered |
| `ui/ScreenshotScreen.kt` | 06-screenshot.html in one column: picture, amber "Check first" stamp (Looks edited / Can’t confirm / No edits found), numbered findings (ink numbers on amber circles, for contrast), "Do this instead", "Checked on this phone", "It never left your phone" |
| `core/.../Screenshot.kt` | Port of `screenshot.ts`: `normalizeBox`, `hasImpossibleTime/Date` (+ `…Match` for quotes), `plausibleFinding`, `normalizeScreenshot`, `screenshotStamp`, `checkScreenshot`, `OnDeviceImageAdapter<I>` (it has no cloud method). `screenshotPrompt()` is in `Prompts.kt`; `SCREENSHOT_FIELDS` in `Schema.kt` |

- `FirebaseModels` implements `OnDeviceImageAdapter<Bitmap>`: the same foreground and `checkStatus() == AVAILABLE` guard, then `generateObject(ScreenshotOutput.firebaseAISchema(), content { image(bitmap); text(prompt) })`. The Kotlin DSL names are `image`/`text`; `addImage`/`addText` are only the JVM names. It reports `inferenceSource`, and core rejects anything but ON_DEVICE. `ScreenshotOutput.area` is a String because a Kotlin enum can't have a constant called `name`; core maps unknown areas to "other".
- Entry points: share an image into the app, or tap "Check a screenshot" (system photo picker, no permission) under the message box.
- OCR path: the thumbnail and "We read the words in your screenshot on this phone. The picture is never sent." sit above the editable words. "Check this message" runs the normal pipeline (stage 0, then the masked hybrid with consent). The picture is dropped from memory when the user moves on.
- Parity: `node --experimental-strip-types apps/android/tools/screenshot-golden.ts [--check]` writes `core/src/test/resources/parity/screenshot-golden.json`. `ScreenshotParityTest` (10 tests) replays the prompt, stamps, 26 time/date strings, 14 findings, 15 boxes and 8 raw objects, and checks the on-device-only contract.
- The debug APK is now about 62 MB, because of the ML Kit OCR native library for 4 ABIs (about 11 MB each). An App Bundle (or `abiFilters`) cuts a phone's download to one ABI.

## Message notifications (Phase 7e)
| Path | What it is |
|---|---|
| `notif/NotifTriage.kt` | Pure. `MessagingApps` allowlist: WhatsApp (`com.whatsapp`), WhatsApp Business (`com.whatsapp.w4b`), Google Messages, Samsung Messages, Telegram (+ `.web`), Signal, Facebook Messenger (`com.facebook.orca`), imo (`com.imo.android.imoim`); `com.android.shell` only when `allowShell` (debug builds). `PostedMessage`/`StyledMessage`, `messageTexts` (MessagingStyle: the newest 3 messages from others, the user's own replies skipped; else InboxStyle last line, else `EXTRA_BIG_TEXT`, else `EXTRA_TEXT`; 8,000-char cap). `RecentMessages` (process-wide, SHA-256 hashes + times only, 10 min, 256 max). `NotificationChecker.onPosted` returns a `NotifOutcome` (OFF, NOT_ALLOWED, IGNORED, NO_TEXT, DUPLICATE, SAFE, WARNED, ALREADY_WARNED) |
| `notif/NotifProtection.kt` | `MessageNotificationListener` (NotificationListenerService; reads nothing when the switch is off, calls `requestUnbind()` on connect if off; `requestRebind` when turned on), `NotifProtection.posted(pkg, Notification)` (group summary / ongoing / foreground flags, `NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification`), `handle`, `accessSettingsIntent` (API 30+: `ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS` with our component, straight to ScamShield's switch), `NotifSettings` (SharedPreferences `scamshield_notif`: switch + today's counts; `isActive` = switch AND `getEnabledListenerPackages` contains us), `NotifSettingUi` |
| `check/ErrorLog.kt` | Pure sink for caught errors; `ScamShieldApp` points it at `Log.w` in **debug builds only**. The former silent catches (image decode, screenshot controller, check and second-opinion failures, pending store) log there |

- **Background = stage 0 only** (`triageSms`, the same rules as SMS). The warning is the same "Scam warnings" notification as SMS (`SmsProtection.postWarning`, tag `notif`): category words only, `VISIBILITY_PRIVATE`, public version "ScamShield found a message to check", sub-text "From WhatsApp" (the app name, never the sender). Tap: `ACTION_CHECK_SMS` with only the store id, then the full foreground check (Nano, or the masked hybrid with the ask-first sheet).
- **Ignored:** apps not on the list, group summaries, ongoing / foreground-service notifications, ScamShield's own, empty text.
- **Duplicates:** key = package + whitespace-normalised text (apps re-post the whole conversation on every new message, so only the new message is checked). **SMS + Google Messages:** the SMS receiver and the listener each claim a "warned" key for the text; whichever comes second is suppressed (`ALREADY_WARNED`), so one SMS gives one warning in either arrival order. Two identical SMS still warn twice, as before.
- **Setting:** "Check message notifications (WhatsApp and others)" under the SMS row (shown on every device). Turning it on shows "Before you turn this on": what it reads (new message notifications from the listed apps only, not old chats), what stays on the phone (everything; only "Explain in detail" on an opened warning sends a masked copy), how to stop it, and that the phone opens "Notification access" next. "Open notification access" requests POST_NOTIFICATIONS (13+) if needed, then opens the system screen. `onResume` shows the real state: on only with access; "Notification access is still off ..." (amber, with a button) when the user came back without allowing it; "Notifications from ScamShield are blocked ..." when warnings can't show; when switched off but access is still granted, a quiet line says ScamShield reads nothing and links to the access screen. Off by default.
- Debug: `adb shell cmd notification allow_listener com.scamshield.app/com.scamshield.app.notif.MessageNotificationListener`, `--ez notif_protection true`, then `adb shell "cmd notification post -S messaging --conversation 'X' --message 'X:<text>' <tag> 'New message'"` or `-S bigtext <tag> '<text>'`. Logcat tag `ScamShield.Notif` prints each outcome (debug builds only).

## Image sharing fix (2026-11-29)
- **Root cause of "We couldn't open that picture" with `adb shell am start -a SEND --eu android.intent.extra.STREAM ... --grant-read-uri-permission`:** `am start` hands the intent straight to the system and skips `Intent.migrateExtraStreamToClipData()`, which `Instrumentation.execStartActivity` runs for every real app. The grant flag covers only `data` and ClipData, so the `EXTRA_STREAM` URI was never granted and `openInputStream` threw `SecurityException: com.scamshield.app has no access to content://media/external/images/media/<id>`. The app swallowed it (`runCatching`), so nothing was logged.
- **Not an app bug.** Proven on the emulator three ways: (1) the same shell intent with `-d <uri>` added (so the grant applies) decodes fine; (2) "Check a screenshot" with the system photo picker reads and OCRs the picture; (3) a real share from the Files app (long-press, Share, "Check with ScamShield") works. Errors are now logged in debug builds (`ScamShield.Image`, `ScamShield.Shot`, `ScamShield.Check`).
- Shell test recipe: `am start -a android.intent.action.SEND -t image/png -d content://media/external/images/media/<id> --eu android.intent.extra.STREAM content://media/external/images/media/<id> --grant-read-uri-permission -n com.scamshield.app/.MainActivity`.
- **Copy fix:** the screenshot screen's subtitle follows the path (`screenshotSubtitle(phase, nano)`): "Gemini Nano looks at it on this phone ..." only while Nano handles the picture (CHECKING, RESULT, ERROR, or PREPARING with Nano AVAILABLE); otherwise "We read the words in your screenshot on this phone. The picture is never sent."
- Debug keystore: Gradle signs with `%ANDROID_USER_HOME%\debug.keystore` (`D:\dev\android-user`) when that variable is set, else `~/.android/debug.keystore`. Earlier installs were signed with the latter, so it was copied to `D:\dev\android-user` to keep one signature (otherwise `INSTALL_FAILED_UPDATE_INCOMPATIBLE`).

## Navigation, History, Privacy, Under the hood (Phase 7f part 1)
| Path | What it is |
|---|---|
| `ui/AppState.kt` | `Tab` (Check, History, Privacy, More), `NavState` (tab, open record, hood, delete-all dialog), `HistoryUi`, `PrefsUi`, `NanoDownloadUi` |
| `ui/Navigation.kt` | `BottomBar` (4 cells, icon + label always shown, 64 dp, `Role.Tab`, label font scale capped at 1.6 so four labels fit), `PageTitle`, `ChipGroup` (radio chips, 48 dp), `DeleteAllDialog` ("Keep them" is the safe choice), `LinkRow` |
| `ui/AppUi.kt` | `CheckApp` now hosts the tabs. The bar hides while the keyboard is up; the screen area consumes the nav-bar inset. Back: sheet → shot → explain → record → hood → Check tab → exit. Share, SMS and notification taps call `vm.goCheck()` |
| `history/HistoryDb.kt` | Room 2.8.5 (`androidx.room`, KSP): `CheckRecord` entity (table `checks`), `HistoryDao` (`observeAll` newest first, `save` = upsert + `trimTo(200)` in one transaction, `delete`, `deleteAll`), `HistoryDatabase` (`history.db`, app-private, `allowBackup=false`) |
| `history/HistoryMapping.kt` | Pure: `CheckOrigin` (typed, shared, sms, notification, screenshot), `buildRecord(HistoryInput)`, `backgroundRecord` (SMS / notification warnings), `buildScreenshotRecord` (Nano path), `scrubLongDigits`, readers (`flags`, `calls`, `toResult`, `route`), `HistoryFilter` + `filtered` + `matches`, `formatWhen`, `formatBytes` |
| `history/HistoryRepository.kt` | `HistorySink` (fire and forget) + the Room repository (IO scope; failures go to ErrorLog, never break a check) |
| `ui/HistoryScreen.kt` | "Your past checks": search, "Show filters" (Verdict / Where checked / Came from), count + "Delete all history", rows (mini stamp, category, masked snippet with placeholder chips, "Today, 16:26 · Text message", source tag; one TalkBack sentence per row), empty / filtered-empty / search-empty / deleted states. `HistoryDetail`: read-only slip (stamp, headline, meter, numbered reasons, source tag), second-opinion title, the masked message, "Delete this check" |
| `ui/PrivacyScreen.kt` | 08-privacy.html in one column: Stays on this phone / Sent only when needed / Never sent, then "Your choices": Ask before the cloud, text messages (7c), message notifications (7e), Larger text, Share masked scam reports; `NanoStatusBlock` (ready / downloading % with progress semantics / "Download Gemini Nano" / not on this phone); "Your history" + "Delete my history" (opens History with the confirm dialog) |
| `ui/HoodScreen.kt` | `MoreScreen` (Under the hood link, version, font licence line). `HoodScreen`: plain legend (Quick check, `ONLY_ON_DEVICE`, `PREFER_ON_DEVICE`, `ONLY_IN_CLOUD`), "This phone" (Nano status, cloud model, backend, ask setting, threshold, prompt version, app version, online), "Where checks ran" split bar, and the last 25 checks: route tag, "Scam: Hybrid, went to the cloud (masked)", masked snippet, 3-step pipeline (reached / skipped with the reason), one monospace line per SDK call (`runHybrid · PREFER_ON_DEVICE · ran IN_CLOUD · 1.6 s · 1.5 KB`), quick-check signs, time and bytes, the exact masked payload (CloudBox) or "Stayed on this phone" |
| `check/Tracking.kt` | `TrackedAdapters` now keeps a `CallTrace` per call (adapter, `ModeTag`, SDK `inferenceSource`, ms, bytes of masked prompt that may have left; never the prompt). Raw on-device prompts count 0 bytes |
| `platform/Platform.kt` | `DataStoreSettings(DataStore)`: + `large_text` (default off), `share_reports` (default off since QA7) |
| `ui/theme/Theme.kt` | `ScamShieldTheme(largeText)`: `LocalDensity` with `appFontScale(system, large)` = system × 1.2 (stacks with the phone's own size; Android's non-linear font scaling still applies to big sizes) |

- **History stores masked text only (decision).** `buildRecord` masks the message with core `maskText(text, names, hidden)` (the check's names + hidden words), re-checks it with `containsPii`, and scrubs any remaining 7+ digit run (`[number hidden]`). If the check fails, the message is not kept at all ("The message itself was not kept, …"). Flag quotes are masked with the same map and kept only if they are part of the masked message; reasons, advice and the second-opinion title are masked the same way or dropped. No raw text, no prompts, no pictures. Like the web, search cannot find a person's name (the copy says so).
- **One row per check.** A re-run after consent, "Explain in detail" (stage 2, `ONLY_IN_CLOUD` call appended) and "Stop waiting" update the same row. Background SMS / notification warnings write a stage-0 row (masked, only for warned messages; ordinary texts are never written); its id is the pending-store id, which the warning's intent already carries, so opening the warning updates that row. The intent now carries `EXTRA_ORIGIN` ("sms" / "notification"), no text.
- Retention: newest 200 (`HISTORY_LIMIT`). "Delete all history" clears the table.
- `HybridText.source` (Kotlin-only, optional): the SDK's `inferenceSource` for the PREFER_ON_DEVICE call, so Under the hood shows what the SDK reported. Parity unaffected.
- `FirebaseModels.downloadNano()` = `onDeviceModel.onDeviceExtension?.download()` (`Flow<DownloadStatus>`: `DownloadStarted(bytesToDownload)`, `DownloadInProgress(totalBytesDownloaded)`, `DownloadCompleted`, `DownloadFailed(exception)`; verified with `javap` on firebase-ai 18.2.0). The VM collects it and re-reads the status when done. Code path only: the emulator reports UNAVAILABLE.
- The check screen no longer holds the switches; one line under the empty slip says what is on and links to Privacy ("Change this in Privacy"). The consent sheet says "You can turn this question off on the Privacy tab."

## Scams this week, report flow, family alerts, Remote Config (Phase 7f part 2)
| Path | What it is |
|---|---|
| `core/.../Report.kt`, `Family.kt`, `Community.kt` | Ports of `report.ts`, `family.ts`, `community.ts` (+ `SITE_LABEL`, `COMMUNITY_LABEL`): `buildReport`, `toReportFields`, `reportProblem`, `REPORT_DOC_KEYS`, `reportDoc` (the exact 6-key document); `buildFamilyAlert`, `isValidDeviceLabel`, `alertHeadline`, `alertTimePhrase`, `normalizeJoinCode`, `formatJoinCode`, `ALERT_DOC_KEYS`, `alertDoc` (the exact 9-key document); `trendFor`, `sitePercents`, `aggregateReports`, `reportLiteFrom`, `sparklinePoints` |
| `tools/community-golden.ts` → `core/src/test/resources/parity/community-golden.json` | TS golden: every fixture's report draft + Firestore report document + family alert documents (web and whatsapp sites), the rules' field checks, labels, join codes, headlines, time phrases, trends, percents, 7 aggregations (the spec's seeds + 90 generated reports, 3 time zones), `reportLiteFrom`, sparklines. `CommunityParityTest` (11 tests) compares byte for byte; uid and timestamps are markers. `node --experimental-strip-types apps/android/tools/community-golden.ts [--check]`; `tools/check-parity.mjs` now checks all three goldens |
| `app/.../remote/RemoteValues.kt`, `RemoteConfigSource.kt` | Pure keys / defaults (= `remoteconfig.template.json`, unit-tested by reading the file) / parsing (same rules as the web: invalid → default, never throws); `toCheckConfig`. Android: `FirebaseRemoteConfig` (javap-checked, firebase-config 24.0.1): `setDefaultsAsync`, `fetchAndActivate` at launch (min interval 60 s debug, 3600 s release), `addOnConfigUpdateListener` → `activate`. `RemoteSnapshot` = raw values, source per key, fetch status, real-time flag. `CheckController.applyConfig` takes threshold / cloud switch / extra keywords from the next check on |
| `app/.../community/CommunityBoard.kt`, `CommunityFirestore.kt` | `CommunityController` (pure; LOADING, READY, offline-with-data banner, OFFLINE_EMPTY, ERROR, OFF; filters All / WhatsApp / SMS / Email / Roman Urdu; aggregation via core). `FirestoreCommunitySource`: the web's query (`createdAt >= now - 14 d`, `orderBy createdAt desc`, `limit 500`, `MetadataChanges.INCLUDE`), listening only while the board is open. `FirebaseSession`: anonymous sign-in on first use. `FirestoreReportWriter` (`document().set(reportDoc(...))`, 20 s timeout → offline). `PrefsReportedHashes` (SHA-256 of the masked text, max 200) |
| `app/.../community/ReportFlow.kt` | Pure report state machine. `ReportSource.Live` (raw text in memory → core `buildReport` with the check's names + hidden words) or `.Past` (a History row's masked text; a hidden word becomes the next `[PERSON_n]`). Before the one write: `toReportFields` (the rules' checks incl. `looksMaskedForUpload`) and `safeToUpload` (`looksMaskedForUpload`, `containsPii` with the map, and `redact()` must find no number, account, card, CNIC or email left). Sharing off → "Sharing reports is turned off." + "Open privacy settings"; Remote Config community off → no button and `open` does nothing. Copy = report-flow.md section 2 |
| `app/.../family/FamilyAlerts.kt`, `FamilyController.kt`, `FamilyFirestore.kt` | Same behaviour as the extension: `FamilyState` (SharedPreferences `scamshield_family`); throttle `mayAlert` (1 per category per 10 min, 20 per day, never twice for one message; id = SHA-256 of the whitespace-normalised text); `FamilyAlertSender.onScam` (paused / not linked = nothing built or sent; core `buildFamilyAlert` on the phone; `caughtAt` = now − 2 s like the web); join (code → get `joinCodes/{code}` → consent → label → one `update`: `members arrayUnion(uid)`, `labels.<uid>`, `lastJoinCode`), pause, leave (`arrayRemove` + `FieldValue.delete()`) |
| `ui/CommunityScreen.kt`, `ReportSheet.kt` (+ `SsTextField`), `FamilyScreen.kt` | Board at phone width (block per scam: Bitter title + subtitle, masked example with chips, count + trend words, Canvas sparkline with a TalkBack description; "Where they arrive" bars; seed footnote; "Got one we haven't seen?"). Report bottom sheet (blue masked box, legend, kind / where / language, "Anything else to hide?", status notice, "Share this report" / "Don't share"; success, already shared, refused, sharing off). Family: code, consent (example "Ammi’s phone flagged a fake prize message at 10:42"), joined with the switch "Send a masked alert to my family when ScamShield catches a scam", leave confirm |
| Wiring | More: "Scams this week" (hidden when `community_enabled` is false), "Family circle" (Not linked / Sending alerts to X / Paused), Under the hood. "Report this scam" on the check slip (scam / check first) and on History rows. The board's "Report a scam" goes to Check with a hint and opens the preview after the next non-safe result. `CheckController(onScamCaught = …)` fires on every finished scam answer; `SmsProtection.postWarning` fires for background SMS / notification scam warnings. Under the hood: cloud model (fast), second-opinion model (deep), live threshold, and a "Remote Config" card (status, last fetch, real-time, each key with value and source, prompt-version note: the app's `PROMPT_VERSION` always wins). `FirebaseModels` reads `cloud_model_fast` / `cloud_model_deep` (one cached `GenerativeModel` per name; deep falls back to fast on a 429) |

**Decisions**
- **Report `site`** (rules: whatsapp | gmail | sms | web | other): a text message (origin `sms`) is `sms`, set automatically. Typed, shared, screenshot words and checks opened from a notification can come from anywhere, so the user picks with the web's chips (WhatsApp / SMS / Email / A website / Somewhere else); nothing preselected, "Share" disabled until chosen (History does not keep which app a notification came from).
- **Alert `site`** (rules: whatsapp | gmail | web only): a background warning on a WhatsApp / WhatsApp Business notification is `whatsapp`; everything else on the phone (SMS, other messaging apps, typed, shared, screenshots, foreground checks) is `web`, the rules' catch-all. The web dashboard labels `web` as "ScamShield website" (`SITE_NAME` in apps/web/src/lib/familyDocs.ts); relabelling it "ScamShield app" there would read better (outside apps/android). `action` is always `flagged` (Android never blocks inside another app). Rules unchanged.
- History rows have no `language` column: a past-row report takes the language from core `analyzeHeuristics(masked).language`; the row is not marked "reported" (Room schema unchanged).
- Offline alerts rely on Firestore's own persisted write queue (no app queue). Paused = nothing built.
- Bug found in the live run and fixed: `Task<Void>.awaitTask()` resumes with null, so `withTimeoutOrNull { …awaitTask() } ?: OFFLINE` reported a successful join as "offline". Join and leave now use `awaitTask(); true`.

Tests: app `ReportFlowTest` (6: preview = exact write with the 6 keys; SMS fixed vs chips; every fixture masked, no PII in the payload, ≥ 110 shareable; refused when not masked (long number, email, CNIC, a map value); sharing off / turned off mid-preview / community off → no write; duplicate, offline, denied (not remembered), hide a word), `FamilyAlertsTest` (6: every scam fixture → 9-key masked alert with no number PII, 54 sent, names masked when known; throttling; paused / not linked / not scam; site mapping; check screen → exactly one alert, also after Explain; join flow), `RemoteConfigDefaultsTest` (3: defaults = the template file; bad values fall back; changing a value changes behaviour), `CommunityBoardTest` (2). Core `CommunityParityTest` (11, incl. a Firestore tripwire over every fixture).

## First-run onboarding (Phase 7g)
| Path | What it is |
|---|---|
| `onboarding/Onboarding.kt` | Pure (no android.*). `OnbStep` (WHAT 1, NANO 2, SMS 3, NOTIF 3, DONE 4: step 3 asks one permission at a time; SMS is skipped without telephony), `OnboardingStore`, `OnboardingUi` (`loaded`, `visible`, `step`, `fromMore`), `OnboardingController` (`load`, `bypass`, `openFromMore`, `reset`, `next`, `back`, `finish`), `smsPermState` / `notifPermState` (ASK / ON / DENIED; ASK / ON / ACCESS_MISSING / CANNOT_WARN, read from the real `SmsSettingUi` / `NotifSettingUi`), `OnbCopy` |
| `onboarding/LaunchRouting.kt` | `isCheckIntent(intent)`: `ACTION_CHECK_SMS` (SMS and notification warning taps) or any share (`ShareInput.from != null`) |
| `ui/OnboardingScreen.kt` | Header (seal mark, "Skip for now" on steps 1-3, "Step n of 4" text + four 4 dp segments hidden from TalkBack), scrolling step body with a per-step `paneTitle` (TalkBack announces "Step 2 of 4. …"), fixed bottom row: Back (not on step 1 of a first launch) + Next / "Not now" (while a permission is being asked) / "Check a message" (Done). No slide between steps |
| `platform/Platform.kt` | DataStore key `onboarding_done` (`DataStoreSettings.onboardingDone`, default false) |
| `ui/AppUi.kt` | `CheckApp(onboarding = …)`: plain paper until the flag is read (no flash of Check), then onboarding instead of the tabs. `SealMark` and `LeadParagraph` are now shared; `NanoProgress` (PrivacyScreen.kt) is shared by Privacy and step 2 |

- **Steps.** 1: H1 "ScamShield checks your messages for scams, on this phone first.", the stamped example (fixture-like invented BISP text + the big `VerdictStamp` "Scam / Fake prize message", one TalkBack item), three rows (phone, cloud, lock). 2: live status from `onDeviceExtension.checkStatus()` (via `CheckController.nano`): AVAILABLE "Checks run on this phone"; DOWNLOADABLE "Download Gemini Nano" (the 7f-1 `vm.downloadNano()`, progress %, "Try again" after a failure); DOWNLOADING progress (re-reads the status every 3 s while AICore downloads one started elsewhere); UNAVAILABLE "This phone can’t run Gemini Nano" + "ScamShield masks names and numbers on the phone first, then asks Gemini in the cloud — only when you say so." + the "Ask before sending to the cloud" switch (on by default there). 3a "Warn me about scam text messages": "Turn on text message warnings" = the 7c path (`vm.smsToggle(true)`; when permissions are missing, `RequestMultiplePermissions` for RECEIVE_SMS + POST_NOTIFICATIONS), then the real state (on / refused + "Open phone settings"). 3b "Check WhatsApp and other message notifications": the 7e explanation (what it reads / what stays; "How to stop it" points to the Privacy tab), "Open notification access" = the 7e `onNotifContinue` path; `onResume` re-reads, so the card shows "…are on." or "Notification access is still off …" after coming back. 4: "You’re all set." + a summary (Gemini Nano, Ask before, text message warnings, notification checks, as words) + "You can change any of this later on the Privacy tab." + "Check a message".
- **Routing.** First normal launch: step 1. "Skip for now" (any step) and "Check a message" save `onboarding_done = true` and open Check. Back goes one step back; on step 1 of a first launch it leaves the app (still unfinished, shown again next launch); opened from More → "How ScamShield works", Back on step 1 closes it. **Deep links:** `MainActivity` calls `onboarding.bypass()` for `isCheckIntent` in `onCreate` (also after process death, when the new ViewModel has not loaded yet) and `onNewIntent`: the check opens at once, onboarding is hidden but **not** marked done, so the next normal launch shows it.
- **Debug:** `adb shell am start -n com.scamshield.app/.MainActivity --ez reset_onboarding true` (debug builds; the release `DebugTools.resetOnboarding` returns false) forgets "done" and opens step 1.
- Onboarding reads no messages and calls no model: only `checkStatus()` and, on the user's tap, AICore's download.
- Tests: `OnboardingTest` (13, Robolectric): first launch shows step 1 after the flag is read; later launches skip it; Next/Back order with one permission at a time; no telephony skips SMS; reopened from More and Back closes; Skip on every step is saved and not shown on a relaunch; `onboarding_done` persisted in DataStore across a restart; debug reset; deep link before the flag is read → never shown, not done, shown on the next launch; deep link while open; `isCheckIntent` (warning tap, text share, image share vs launcher / debug extra / null); permission states; a Compose walk with fake SMS / notification states (unavailable copy + Ask switch on, asking → refused → on, access missing → on, summary, Skip → saved and Check is back).
- Emulator walk (2026-11-29, after `pm clear`, nothing pre-granted): `docs/screenshots/android/onboarding-1.png` (what it does), `onboarding-2.png` (UNAVAILABLE + Ask switch on), `onboarding-3.png` (after allowing both system dialogs: "Text message warnings are on."), `onboarding-4.png` (Done summary). Also checked: Back from step 2 to 1; "Open notification access" opened the system detail screen, coming back without it showed "still off", after `cmd notification allow_listener` it showed "…are on."; "Check a message" → Check; relaunch → no onboarding; More → "How ScamShield works" → step 1, Back closes; debug reset; a cold text share and a cold `ACTION_CHECK_SMS` both went straight to the check, and the next launcher start showed step 1; Skip → Check; font scale 2.0: header, Back and "Check a message" (wrapped) stay on screen.

## Try it with a sample scam (Phase 7g2)
| Path | What it is |
|---|---|
| `sample/SampleScam.kt` | Pure. `SAMPLE_SCAMS` (fixtures s01 fake prize, s03 account blocked, s04 family emergency, copied verbatim; the test checks they still equal the repo fixtures), `SampleRotation` (in order, wraps, position in SharedPreferences `scamshield_sample`), `SampleCopy`, `sampleRoute`, `SampleSender` (tap → ask POST_NOTIFICATIONS / post / open directly) |
| `sample/SamplePrefs.kt` | `PrefsSampleIndexStore` |
| `sms/SmsProtection.kt` | `sendSample(context, text)`: the same `triageSms` (stage 0) → `postWarning` (pending store, masked History row via `backgroundRecord`, the real "Scam warnings" notification, tag `sample`), origin `sample`. `canShowWarnings` (app notifications on and the channel not set to none). `backgroundScamCaught` (pure): no family hook for `sample` |
| `history/HistoryMapping.kt` | `CheckOrigin.SAMPLE` ("sample", label "Sample"): History rows, the "Came from" filter chip, Under the hood |
| UI | Check: quiet "Try it with a sample scam" + helper line under "Check a screenshot" (only while the box is empty). Onboarding step 4: a secondary ghost button in the body (also finishes onboarding). Under the hood: under the legend. The opened check and the explain screen show the amber banner "Sample message — not a real text" |

- **Same pipeline as an SMS, not a shortcut:** triage, pending store id in the intent (`ACTION_CHECK_SMS`, `EXTRA_ORIGIN=sample`), History row, tap → `MainActivity` → `checkShared(text, SAMPLE, recordId)` (the full foreground check: Nano, or the masked hybrid with the ask-first sheet).
- **Deliberate differences:** title prefix "Sample: " and sub-text "Sample message" on both the private and the public (lock-screen) version; not counted in the SMS stats; no SMS/notification dedupe claim; works with "Check incoming text messages" off and without RECEIVE_SMS.
- **Never shared:** no family alert (`backgroundScamCaught` returns null, `CheckController.notifyScam` skips SAMPLE, and `FamilyAlertSender.onScam` returns `AlertOutcome.SAMPLE`), no community report (`ReportFlow.open` and `confirm` refuse SAMPLE; the "Report this scam" button is hidden on the slip and on History rows).
- **Permission:** Android 13+ without POST_NOTIFICATIONS: the one-line notice "To show you the sample warning, ScamShield needs to send notifications." and the system dialog. Refused, or notifications/channel blocked: the check opens directly (still a sample, with the banner). Posted: notice "A sample warning is in your notifications. Open it to see the full check."
- Tests: `SampleScamTest` (6): rotation order + persistence + fixture copies; every sample through the SMS pipeline with the switch off and no RECEIVE_SMS (labels in both versions, no PII, tap intent, store, not counted); the sample warning equals a real SMS warning plus the prefix; no family alert (background, sender, check screen incl. Explain) and no report (Live and Past); History origin "Sample"; permission refused / blocked → opens directly.

## Judge build (Phase 7i)
- Build type `judge` (`initWith(release)`): **not debuggable**, R8 minify + resource shrinking on, the release source set's no-op `DebugTools` (no fake cloud, no debug intents, no `ErrorLog` output), `BuildConfig.APPCHECK_DEBUG_TOKEN` = the registered sideload token from the gitignored `appcheck-debug.properties`. Only this build type carries it; `release` still gets an empty token.
- App Check: `DebugAppCheckProviderFactory`. The SDK ignores the string resource in a non-debuggable app (javap-verified: it logs "SECURITY WARNING … Ignoring token" and falls through), but it reads the SharedPreferences secret regardless of debuggable, so `AppCheckSetup` now seeds (3) whenever the token is non-empty.
- Signing: signing config `sideload` = the standard Android debug keystore (`%ANDROID_USER_HOME%\debug.keystore`, alias `androiddebugkey`, password `android`; public values). **Debug-signed, for sideloading only.** It is the same key as the dev debug APK on this laptop (apksigner: `CN=Android Debug`, cert SHA-256 `83cfe595…e30a`), so `adb install -r` across them works; uninstall first for a clean judge state.
- versionCode 9 / versionName 1.0.9 (defaultConfig, all builds and both flavors; lite adds "-lite"; 1.0.7 was the first judge build). Label "ScamShield" (lite: "ScamShield Lite").
- `proguard-rules.pro`: keep `com.scamshield.**` and `com.google.firebase.ai.**` (kotlinx.serialization parsing of model JSON, `@Generable` schemas). Room, Firestore, ML Kit and serialization ship their own consumer rules.
- Command:
  ```
  apps/android/gradlew.bat :app:judgeApk     # → apps/android/release/scamshield-android.apk (gitignored)
  ```
  `preJudgeBuild` fails with "The judge build needs the registered App Check debug token: create apps/android/appcheck-debug.properties …" when the token file is missing or empty. Debug builds still build without it.
- The token is in the APK in plain text (in `BuildConfig`, in the dex), like the extension zip. Anyone with the APK can use it until it is revoked. **Revoke it after judging.**

## Lite flavor (Play Protect, 2026-11-29)

Play Protect's "enhanced fraud protection" blocks apps installed from a browser, a chat or a file manager when they declare RECEIVE_SMS / READ_SMS, a notification listener or an accessibility service. Judges and relatives hit this with the full APK. So there are two product flavors (dimension `edition`):

| | `full` | `lite` |
|---|---|---|
| Package | `com.scamshield.app` | `com.scamshield.app.lite` (`applicationIdSuffix`) |
| Version | 1.0.9 (9) | 1.0.9-lite (9) |
| Label | ScamShield | ScamShield Lite (`src/lite/res/values/strings.xml`) |
| RECEIVE_SMS, `uses-feature telephony`, `SmsReceiver`, `MessageNotificationListener` | declared in `src/full/AndroidManifest.xml` | not declared |
| `BuildConfig.INCOMING_CHECKS` / `Edition.incomingChecks` | true | false |
| Judge APK | `release/scamshield-android.apk` | `release/scamshield-android-lite.apk` (arm/arm64 only) |

- `src/main/AndroidManifest.xml` has none of the SMS or listener entries any more; `src/full/AndroidManifest.xml` adds them. The classes stay in `main` (tests use them). They are never declared in lite, so the system never starts them.
- In lite, `SmsSettingUi.available` and `NotifSettingUi.available` are false. The view model's toggles and `MainActivity`'s permission and notification-access launches return early. Privacy shows one plain line in place of both switches: "Warnings for incoming texts are in the full version (install it from a computer)." (`privacy.liteIncoming`, en + ur). Onboarding has 3 steps (WHAT, NANO, DONE; `OnboardingUi.stepCount` / `stepNumber`), Done uses `onb.doneBodyLite` and has no SMS or notification summary rows. Everything else is the same, including the sample scam, which uses a normal notification and only needs POST_NOTIFICATIONS.
- Lite merged manifest (aapt2, judge and debug): INTERNET, ACCESS_NETWORK_STATE, POST_NOTIFICATIONS, `com.google.android.apps.aicore.service.BIND_SERVICE`, `com.google.android.providers.gsf.permission.READ_GSERVICES`, and the app's own `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`. The only receivers and services come from libraries (Firebase, ML Kit, Room, datatransport, profileinstaller, credentials, gms auth revocation).
- Guards:
  - the Gradle task `verifyLite<BuildType>NoIncomingAccess` reads the merged manifest and fails on any of 12 forbidden entries. `assembleLite*` and `testLite*UnitTest` depend on it, and it writes `app/build/reports/lite-manifest/<variant>.txt`;
  - `src/testLite/.../LiteManifestTest` checks the same through Robolectric's PackageManager, plus `INCOMING_CHECKS == false` and the `.lite` id;
  - `src/testFull/.../FullManifestTest` checks that the full build keeps them;
  - `LiteEditionUiTest` (both flavors) covers the Privacy line in en and ur, both switches still present in full, the 3-step onboarding and the Done step.
- **Why a separate package id:** a lite install never replaces, upgrades or downgrades an installed full app. There is no signature clash (`INSTALL_FAILED_UPDATE_INCOMPATIBLE` when the two APKs were signed by different laptops), no permission downgrade on an existing install, and no versionCode tie. Both can be installed side by side, each with its own data. The cost is a Firebase registration:
  1. `firebase apps:create ANDROID "ScamShield Android Lite" --package-name com.scamshield.app.lite --project scamshield-drgth` (note the new app id).
  2. `firebase apps:sdkconfig ANDROID <liteAppId> --project scamshield-drgth -o apps/android/app/src/lite/google-services.json`. That path is gitignored (`apps/android/app/src/*/google-services.json`), and the google-services plugin prefers it for lite variants.
  3. Register the **same** debug token value for the lite app id: POST `projects/scamshield-drgth/apps/<liteAppId>/debugTokens` with the token from `appcheck-debug.properties`. This is the same call as `scripts/dev/android-appcheck-token.mjs`, which today has the full app id hard-coded and exits when the properties file exists. The build uses one `APPCHECK_DEBUG_TOKEN` for both flavors.
  - Until step 2 is done, `src/lite/google-services.json` is a **local stand-in**: the full app's config with the package renamed. Lite builds then talk to Firebase as the full app id (App Check and AI calls work as long as the API key has no Android-app restriction). Replace it after registering.
- ABI: the lite judge APK leaves out `lib/x86/**` and `lib/x86_64/**` (ML Kit text recognition's native library, about 11 MB per ABI before compression) through `packaging.jniLibs.excludes` on that variant only. Lite debug keeps every ABI for the x86_64 emulator. Installing the lite judge APK on the emulator relies on the image's ARM translation; use a real phone or the lite debug APK there.
- Commands:
  ```
  apps/android/gradlew.bat :app:judgeApk        # both → release/scamshield-android.apk + release/scamshield-android-lite.apk
  apps/android/gradlew.bat :app:judgeLiteApk    # (or judgeFullApk) one of them
  apps/android/gradlew.bat testFullDebugUnitTest testLiteDebugUnitTest assembleFullDebug assembleLiteDebug
  apps/android/gradlew.bat testDebugUnitTest    # still works: both flavors + :core
  ```

## Stage-0 rules RT1 port (core commit 0f69f27)

- `Heuristics.kt`: the widened `AMOUNT` and `PAY_VERB`; `YOU_WON` / `YOU_WON_QUOTE` / `WON_AMOUNT` / `AAP_JEETE`; `PRIZE_STRONG(_UR)` with `PRIZE_WEAK_WEIGHT = 0.15`; the `whatsapp_code` signal (`findCodeAsk`, `CODE_ASKS` in TS order, `UR_CODE_ASK` / `UR_CODE_WHATSAPP`, `SAFETY_NOTICE` / `CODE_HANDOVER` / `CODE_CONTEXT` / `negatedBefore` skips, folded with `credential_ask`, weight 0.30, safety_notice off, reassurance blocked). Also its membership in HARD_EVIDENCE / STRONG_SIGNALS (and `MUST_SHOW_SIGNALS` / `FLOOR_SECRET_SIGNALS` in `Router.kt`), the `credential_ask` exclusions (map pin, wifi password) and the new `upfront_fee` / `investment` / `job_easy_money` forms. All regex sources are copied verbatim and built with `jsRegex()`; Java's bounded lookbehinds accept every new one.
- Labels: `whatsapp_code` in `SIGNAL_LABEL` (en) and the Urdu `SIGNAL_LABEL` + note.
- The parity golden now also has a `redteam` section: for all 271 messages of `packages/core/test/fixtures/redteam.json`, the heuristics with and without keywords, the rules verdict, stage 0, rules-only, names and masking. `ParityTest` replays them (271 messages, 1,897 fields). It also has the exact real-phone regression (`prize` + `whatsapp_code`, score 0.6, scam, fake_prize, the underlines "you just won 10000rs" and "tell us the code") and a few skip cases. `PrivacyTripwireTest.redTeam_nanoUnavailable_hybridAndCloudNeverSeePii` covers the 24 red-team messages with PII.

## Urdu language mode (Phase 9.1)
| Path | What it is |
|---|---|
| `core/.../I18n.kt` | Port of `packages/core/src/i18n.ts`: `UiLang` (`EN`/`UR`, `wire`, `rtl`, `nativeName`), `CORE_STRINGS` (group → key → text; English built from the existing Labels/Family/Community maps, Urdu copied from the TS table), `CORE_UR_NOTES`, `UiLabels` + `labelsFor(lang)` with the same functions as TS (stamp, category, confidence, next step, signal, site, language, community, screenshot stamp/area, `formatLatency`/`formatLatencyIn`, placeholder label/aria, `splitMasked`, category phrase, Urdu passive `alertHeadline` with feminine verb agreement). English = the old functions, unchanged |
| `tools/i18n-golden.ts` → `core/src/test/resources/parity/i18n-golden.json`; `I18nParityTest` | Whole `CORE_STRINGS` in both languages + every `labelsFor` function over every category, verdict, 15 confidence steps, every signal id (+ keyword/unknown), site, language, area, edit signal, 29 latency samples, 18 mask tokens, 6 masked texts, 4 device labels × categories × actions × time phrases. Byte-identical (1,500+ values). In `check-parity.mjs` |
| `app/.../i18n/Strings.kt` | **The one strings file**: `object Strings { val EN = linkedMapOf("area.key" to "text", …); val UR = linkedMapOf(…); val UR_NOTES = linkedMapOf(…) }`. 656 keys per language, one entry per line, `{slot}` placeholders, no Kotlin templates. English is the pre-9.1 copy verbatim (one deliberate change: the More screen font credit now names Noto Nastaliq Urdu). Urdu reuses the web/extension wording (“لیپ ٹاپ” → “فون”) |
| `app/.../i18n/AppLang.kt` | `AppLang` (Compose snapshot state; English default), `tr(key, "slot" to v)`, `trIn(lang, …)`, `L` (= `labelsFor(AppLang.current)`), `ltr(s)`. In Urdu every slot value is wrapped in FSI…PDI (U+2068/2069) and `ltr()` in LRI…PDI, so numbers, times, URLs and codes keep their order inside RTL text; English output has no marks |
| `platform/Platform.kt` | DataStore `ui_lang` (`"en"`/`"ur"`), `DataStoreSettings.uiLang` / `setUiLang` |
| `ScamShieldApp.onCreate` | Reads `ui_lang` once (runBlocking, before the first frame or notification) and follows changes, so the SMS receiver and the notification listener warn in the chosen language even from a cold start |
| `ui/theme/Theme.kt` | `NastaliqUrdu` (`res/font/noto_nastaliq_urdu.ttf`, the variable wght 400–700 file from google/fonts `ofl/notonastaliqurdu`, OFL in `assets/licenses/`), `TextStyle.urdu()` (Nastaliq, ExtraBold/Black → Bold, line height **2.0×** size, no letter spacing), `SsType.*` getters switch per language, `SsType.Latin.*` (digits in circles, codes), `SsType.content`/`contentMeta` (the user's message and masked copies: Fira Sans, own direction), `TextStyle.forContent(text)` (model output inside the Urdu UI goes back to Bitter/Fira, LTR by content), `ScamShieldTheme` provides `LocalLayoutDirection.Rtl` in Urdu. All sizes stay sp (font scale + Larger text still apply) |
| `ui/Navigation.kt` `LanguageSwitch` | “English \| اردو”, each in its own script and font, two 52 dp radio buttons, TalkBack labels; at the top of Privacy and of onboarding step 1. `CheckActions.onLanguage` → `CheckViewModel.setLanguage` (sets `AppLang` at once, then saves) |

- Live switch: every composable reads strings through `tr()`/`L`/`SsType`, all backed by the snapshot state, so the whole app recomposes right to left without a restart or Activity recreation. Strings already computed into ViewModel state (a notice set before the switch) stay in the old language until the next action.
- Notifications: `SmsTriage` warning copy (`warn.<category>.scam|check|text`), sub-text (“From …”), the lock-screen public title, the sample prefix and the channel name/description come from `Strings`; `ensureChannel` renames the existing `scam_warnings_v2` channel when the language changed (sound/importance untouched). Family-alert site detection strips the isolates before looking for “WhatsApp”.
- History keeps English markers in the database (`NOT_KEPT`, `SCREENSHOT_SNIPPET`, screenshot stamp lines) and shows them translated (`Copy.NOT_KEPT`, `stampSmallInUiLang`). `formatWhen` has Urdu (“آج، 10:42”, Urdu month names, Western digits).
- Mirrored icons: `SsIcons.Back` and `Chevron` (`autoMirror`). Mask chips use a no-break space in Urdu (“شخص 1” never splits).
- Not translated on purpose: model outputs (red-flag reasons, advice, second-opinion text: shown LTR in Fira), the invented sample/example messages, Under the hood's technical tokens (adapter, mode, RC keys and values, `inferenceSource`), the system screen name “Notification access”, the debug-only fake-cloud note, log messages. Core's English-only `trendFor` text is not shown any more (the app builds the trend words from `Trend` + counts, same thresholds).
- TalkBack: content descriptions are translated; there is no `LocaleSpan`, so Urdu is spoken by whatever TTS voice the phone has.
- QA round 8b fixes (Urdu): rule-made warning signs are shown in Urdu via `localFlagReason()` in `AppLang.kt` (same idea as web `verdictLabels.ts`: core's English sentence → signal id → `labelsFor(lang).signalLabel`; model words unchanged). The top-bar Nano tag is one line and falls back to a short label (`tag.*Short`) when the full one does not fit beside the wordmark (`FittingTag` in `AppUi.kt`, measured with `rememberTextMeasurer`). Urdu 12-hour times use day parts (`urduDayPart`: صبح 4–11, دوپہر 12–15, شام 16–18, رات 19–3). Urdu strings quote with « ». Urdu percentages are "{p} فیصد". Under the hood rows stack label above value in Urdu, technical values go through `ltr()`. `Modifier.headlineInset()` gives Urdu h1s 8 dp × font scale of start room for the Nastaliq flourish.
- **9.1c Nastaliq clipping audit (2026-11-30, JVM only):** `UrduClipAuditTest` (`-Pscreenshots`) renders Check (empty + scam-wave banner; scam with stamp + Ask family), the consent sheet, History (filters open), Privacy, More, Family, Under the hood in Urdu at 360 dp wide, font scale 1.0 / Larger text (1.2) / Larger text on a 1.3 phone (1.56), and fails on any text cut by height or ellipsis, or Nastaliq lines under 1.7x size (renders in `app/build/urdu-audit/`, 7 in `docs/screenshots/android-ur-clip-*.png`). Found and fixed: the top-bar Nano tag ended "…Nano" at 1.56 (Urdu: the short label now wraps, the bar grows); History filter chips were exactly one Nastaliq line tall at 1.56, so ک/گ touched the edge (Urdu: 4 dp vertical padding). English unchanged. No in-app notification preview exists, so notification text was not rendered.
- Found in TS (not fixed, core is not ours): English `signalLabel("constructor")` returns `Object.prototype.constructor` (lookup without `hasOwnProperty`); unreachable from heuristics. The golden leaves such ids out.

## Read this to me (Phase 9.2)
| Path | What it is |
|---|---|
| `core/.../Spoken.kt` | Port of `packages/core/src/spoken.ts`: `SPOKEN_STRINGS` (en + ur), `SPOKEN_UR_NOTES`, `speakableText` (mask tokens read as "a name" / "ایک نام", never brackets), `spokenSummary(SpokenInput, lang, SpokenOptions(online, names))` (stamp in words, small stamp line, category, next step, detail, "Warning signs:" + "One: …", "What to do:" + steps; `online` = every caller line masked with `maskText` + known names first), `VoiceLike` / `pickVoice` / `voiceSpeaks`. JS `"{n}: {text}".replace(...)` semantics kept on purpose (`$$`, `$&`, `` $` ``, `$'` in a line are expanded exactly as in TS, see QA note below) |
| `tools/spoken-golden.ts` → `core/src/test/resources/parity/spoken-golden.json`; `SpokenParityTest` (5) | SPOKEN_STRINGS + notes, speakableText, ~1,060 summaries (every verdict × category × 9 confidence steps in en + ur, overrides, sentence ends, `$` lines, screenshots × every edit signal, second-opinion steps, numbers past ten, every fixture read by an online voice with and without names, fixed texts masked), 26 pickVoice cases. Byte-identical. In `check-parity.mjs` (5 goldens) |
| `app/.../read/ReadAloud.kt` | `SpeechEngine` (the TextToSpeech parts used), `AndroidSpeechEngine` (binds lazily on the first tap; voices without `KEY_FEATURE_NOT_INSTALLED`; `setVoice`, else `isLanguageAvailable` + `setLanguage` over `READ_LOCALES` (ur-PK then ur; en-PK, en-IN, en-GB, en-US); `QUEUE_ADD`, one utterance per sentence; listener events posted to the main thread), `ReadAloudController` (one reader for the app, Compose state `ReadAloudUi(supported, reading, missing, onlineFor)`; rate 0.9; stop / stopFor / resetFor on a language switch / release), `isOnDeviceVoice` |
| `app/.../ui/ReadAloudButton.kt` | `LocalReadAloud` (MainActivity provides it; null = no button), `ReadAloud(owner, names, build)` ghost button "Read this to me" / "Stop reading" (speaker / stop icons), online note, no-voice note (`Notice` PLAIN) with "Read in English instead" (if an English voice exists) and "Open speech settings" (`com.android.settings.TTS_SETTINGS`, else Settings). `checkSpeech` (slip: payment stamp line / "Quick check" / default, heading in that language via `headlineFor(r, lang)`, shown flags via `localFlagReason`), `screenshotSpeech` (Check first + edit signal, heading, findings "finding. why", "Do this instead"), `opinionSpeech` (Gemini's title, explanation, steps as shown) |
| Screens | Under the heading on the Check slip (not on "Not checked yet"), the screenshot result and the second-opinion answer. Stops when that part leaves composition (new check, Check another, tab or screen change) and when the UI language changes. `MainActivity.onDestroy` releases TTS. Manifest `<queries>` for `android.intent.action.TTS_SERVICE` (package visibility; no engine = no button) |
| Strings | `read.button`, `read.stop`, `read.online`, `read.noUrdu`, `read.noVoice`, `read.inEnglish`, `read.openSettings` in `Strings.EN` / `UR` (web Urdu wording, "browser"/"device" → "phone"), 3 reviewer notes |

- **Privacy gotcha (found on the emulator):** Google TTS lists a generic `<lang>-language` voice (e.g. `ur-PK-language`, feature `legacySetLanguageVoice`) with `isNetworkConnectionRequired == false`, but while the language pack is not downloaded it dispatches to the server voice (`TTS dispatch: ur-pk-x-cfn-server`). So `isOnDeviceVoice` counts a voice as on the phone only when it needs no network, has no `networkTts` feature and its name does not end in `-language`, `-network` or `-server`; everything else is "online" (lines masked first + the note). pickVoice then prefers `ur-pk-x-cfn-local` / `en-us-x-iob-local`.
- Debug builds log `ScamShield.Read` lines: the candidate voices (name, on phone/online, features), the chosen voice and each utterance (`say ur 3/7: …`). Release builds log nothing.
- `spoken.ts` `fillNumbered` now uses replacer functions (core commit 0f69f27), so a "$" in a reason is read literally; `Spoken.kt` inserts the text literally too (`jsReplaceFirstLiteral`).

## Ask family, scam-wave banner, learned check (Phases 9.3, 9.4, 9.2b)
| Path | What it is |
|---|---|
| `core/.../AskFamily.kt` | Port of `askFamily.ts`: `ASK_FAMILY_STRINGS` (en + ur), `ASK_FAMILY_UR_NOTES`, `canAskFamily`, `buildAskFamilyMessage(message, verdict, category, names, lang, hidden)` (maskText, then `[link]`, then `[Person 1]` labels, JS whitespace collapse, `truncateMasked(160)`; throws `PrivacyViolation` like TS), `encodeUriComponent` (JS semantics), `whatsappShareUrl`. `AskFamilyParityTest` (4): strings, 850 golden cases byte-identical, share URLs, tripwire (every fixture + red-team message, scam and check first, en + ur: no `pii`, no `http(s)://`) |
| `core/.../ScamWave.kt` | Port of `scamWave.ts`: `ScamWaveConfig`, `SCAM_WAVE_DEFAULTS`, `SCAM_WAVE_STRINGS`, `scamWaveConfigFrom(enabled: Any?, minReports: Any?, category: String?)` (JS `parseFloat`, `/^(1|true|yes|on)$/i`), `pickScamWave(rows or summary, cfg)`, `scamWaveText`, `scamWaveDismissKey` (floorDiv, Monday weeks). `tools/scamwave-golden.ts` writes `parity/scamwave-golden.json` (441 cases: 18 RC inputs; 10 report sets x 3 time zones x 9 configs through `aggregateReports` then pick; every category x 4 counts x 2 languages; 78 dismiss keys incl. pre-1970 and week edges). `ScamWaveParityTest` (5) |
| `core/.../Learned.kt` | Port of `learned.ts` (contract in its header): `normalizeForLearned`, `learnedTokens`, `learnedFeatures`, `learnedBucket` (FNV-1a with Int wrap), `learnedCounts`, `learnedScoreWith` (StrictMath log/exp/sqrt, ascending buckets), `parseLearnedModel` (hand-rolled for the two int arrays: no JSON tree), lazy `LEARNED_MODEL` from the resource `com/scamshield/core/learned-model.json`, `LEARNED_THRESHOLD`, `LEARNED_SHIPS` (false), `blendLearned`. `Router.kt`: `checkMessage` = stages + `applyLearned` (4 dp score, flagged, used, top; a lift only when the blend is on, the source is RULES and the verdict safe), `CheckOptions.learnedBlend`, `CheckResult.learned` / `LearnedInfo` |
| `tools/learned-golden.ts` | Copies `packages/core/src/learned/model.json` to the core resource and `packages/core/test/golden/learned.json` to `parity/learned-golden.json` (byte copies), writes `parity/learned-attach-golden.json` (391 messages: `applyLearned` with the blend off, and on a safe stage-0 result with the blend off and on). `--check` fails on any stale copy. `LearnedParityTest` (4): model = TS copy and gate closed; 407 entries (tokens, bucket count, score within 1e-6, top n-grams text/kind/weight within 1e-6); attach equal; `checkMessage` attaches `learned` on every fixture / red-team path and never changes the verdict |
| `app/.../check/AskFamilyShare.kt`, `ui/AskFamilyAndWave.kt` | `askFamilyMessageFor(state, result, lang, unchecked)` (null on safe, not checked yet, or `PrivacyViolation`); `askFamilyIntent` = `Intent.createChooser(ACTION_SEND text/plain, EXTRA_TEXT = the masked message, EXTRA_SUBJECT = SHARE_TITLE, chooser title = BUTTON)`; `AskFamilyButton` (ghost, share icon) on the Check slip under "Explain in detail" for Scam / Check first (typed, shared, SMS / notification / sample warnings all open this slip). `ScamWaveBanner`: surface, 1 dp line, 3 dp amber edge on the reading side, title (heading), body + next step, "See scams this week" (opens the board) and "Hide this for a week"; Check screen, editing phase only, above the message box |
| `app/.../community/ScamWaveController.kt` | Pure: one read of the board's 14-day query (`CommunitySource.observe`, stops at the first server snapshot or a failure; a 20 s timeout keeps the cached pick), then `aggregateReports(now, local tz)` and `pickScamWave`. Off, or `community_enabled` false: nothing is read. Offline: only a forced category shows. `WaveDismissStore` = DataStore `scam_wave_hidden` (the dismiss key). Reads again on reconnect after a failure |
| `app/.../remote/RemoteValues.kt` | `scam_wave_enabled` / `scam_wave_min_reports` / `scam_wave_category` in `REMOTE_KEYS` + `REMOTE_DEFAULTS` (= template v12), `RemoteValues.scamWave` via core `scamWaveConfigFrom`. Under the hood lists them with the other keys |
| `app/.../history/HistoryDb.kt` | Room **v2**: nullable `learnedScore REAL`, `learnedUsed INTEGER` (`MIGRATION_1_2`, two `ALTER TABLE`s). Only the 4 dp score and the flag are kept; the top n-grams (raw text) are never stored. Under the hood row: "Learned check (on this device): score 0.87, not used for the verdict" (`hood.learned*`, en + ur) |

- Debug builds: `adb shell am start -n com.scamshield.app/.MainActivity --es wave courier_fee` forces a wave like `scam_wave_category` (`--es wave auto` clears it). Release builds ignore it.
- Decision: "Ask family" also shows on an opened sample (the usual judge path to a scam result). It is the user's own share, nothing automatic, and the text is masked and invented.
- APK: about +100 KB compressed for the model (292 KB raw). The model loads lazily on the first check.
- Tests: core `AskFamilyParityTest` (4), `ScamWaveParityTest` (5), `LearnedParityTest` (4). App `ScamWaveControllerTest` (5: rising pick with its count; RC off / on / threshold / community off; forced category offline; cached pick on a server timeout; hide for a week survives a restart and ends the next Monday), `AskFamilyAndWaveUiTest` (6, Robolectric: the share sheet gets exactly core's masked text, never the raw message; scam / check first only, en + ur; banner links and Urdu; the Under the hood line without n-grams), `HistoryMigrationTest` (2: a real v1 database opens with its rows; rows keep only the score), `RemoteConfigDefaultsTest` updated. Roborazzi: `docs/screenshots/android-{wave,askfamily}-{en,ur}.png` (`:app:testFullDebugUnitTest -Pscreenshots --tests "*WaveAndFamilyShotsTest*"`).

## Status
- **9.3 + 9.4 + 9.2b ported (2026-11-30; JVM + Roborazzi only, emulator not booted, zero cloud calls):** `check-parity.mjs` current (8 generators); core 63 tests, app full 198 / lite 199 (19 screenshot tests skipped without `-Pscreenshots`), 0 failures; `assembleFullDebug` + `assembleLiteDebug` green. Not verified on a device: the real share sheet (WhatsApp as a target), the banner with live Firestore reports and a Remote Config change, the Room v1 to v2 migration on an installed 1.0.9, the model's load time on a phone.
- **9.2 Read this to me (2026-11-29; zero real cloud calls, fake cloud for the one second opinion):** core `Spoken.kt` + `SpokenParityTest` (5, byte-identical to TS), `ReadAloud.kt`, `ReadAloudButton.kt`, button on the Check slip, screenshot result and Explain answer, 7 keys × 2 languages. New app tests: `ReadAloudControllerTest` (13, fake TTS: core sentences in order, one utterance each, on-device voice over network, rate 0.9, debug line per utterance, ends by itself, stop + late done ignored, one reader at a time, no Urdu voice → note + English + settings, no voice at all, ur-PK → ur `setLanguage` fallback, online-only voice hears no fixture PII + note, generic `-language` voice is online, no engine = never binds, start failure hides, stop while binding, refused/error utterance, release) and `ReadAloudUiTest` (6, Robolectric Compose on the real Check slip: reads what it shows then Stop reading, a new check stops it, Urdu no-voice note → settings → Read in English instead, Urdu voice reads Urdu, screenshot + second-opinion speech incl. re-masking for an online voice, hidden with no engine / no reader).
- Emulator (Google TTS 20241125): Urdu UI, s01-style invented scam → "یہ مجھے پڑھ کر سنائیں" → 7 Urdu sentences on `ur-pk-x-cfn-local` (engine: `ur-pk-x-cfn-seanet-embedded`), button back to normal when done (`docs/screenshots/android/read-aloud-urdu.png`); leaving for Privacy mid-reading stopped it after 4 of 7; English: 8 sentences on `en-us-x-iob-local` (embedded); Explain answer (fake cloud): 9 sentences incl. "What to do:" steps. Before the `isOnDeviceVoice` fix the first Urdu tap used `ur-PK-language`, which went to Google's server voice (only fixed core sentences were in it: stamp, category, the canned next step and Urdu rule labels; no message text or names) and made Google TTS download the ur-PK pack. The no-Urdu-voice note did not occur on the emulator (Google TTS has Urdu), so no `read-aloud-no-urdu-voice.png`; that path is covered by `ReadAloudUiTest`.
- Not verified: a phone with no TTS engine; TalkBack speaking at the same time as the reader; an online-only Urdu voice on a real phone (the masked path is unit-tested).
- **QA round 8b fixes + 1.0.8 (2026-11-29; zero real cloud calls, fake cloud on):** both P1s and P2-01..08 (details in `docs/QA.md`; evidence `docs/screenshots/android/qa8b-p1-0{1,2}-fixed.png`). New `LocalFlagReasonTest` (4), Urdu time asserts in `HistoryFilterTest`. P2-09 (cloud second-opinion language) open: neither web nor Android passes the UI language to the cloud prompt; changing it is a core prompt change.
- **9.1 Urdu language mode built (2026-11-29; zero cloud calls, emulator not booted):** core `I18n.kt` + `I18nParityTest` (byte-identical to TS), `Strings.kt` (656 keys × 2), RTL, Nastaliq, language switch (Privacy, onboarding step 1), Urdu notifications + channel name. `gradlew testDebugUnitTest assembleDebug` green: 191 tests (15 screenshot tests skipped without `-Pscreenshots`), 0 failures; `check-parity.mjs` current (4 goldens). New tests: `I18nParityTest` (5), `StringsTest` (7: completeness both ways, slots, Urdu script/Western digits/no arrows or emoji, every `tr()` key exists, every key used, English default + unchanged sample, Urdu isolates), `UrduUiTest` (4, Robolectric: RTL live, the Privacy switch re-renders the app in Urdu with Nastaliq at 2× line height, an SMS warning in Urdu incl. lock-screen version and renamed channel with no message text, English default). Roborazzi: `docs/screenshots/android/urdu-{check-scam,consent,privacy,onboarding-1}.png`. APK: +~0.45 MB (font 690 KB raw, 361 KB compressed). Needs: emulator check, a native Urdu reader's review of `Strings.UR`.
- **QA round 7 fixes (2026-11-29; zero real cloud calls, fake cloud on):** all six P1s and P2-03/05/06/08/11 (details and evidence in `docs/QA.md`, screenshots `docs/screenshots/android/qa7-p1-0{1..6}-fixed.png`). Check screen scrolls to the top on every new phase/result; the sheet never opens by itself (button first); one primary action on a quick-only slip; "Report this scam" for scams only ("Report this message" for check first, slip and History); a ready second opinion replaces the quick-check-only box/tag and the "0 bytes" claim; `SsSwitch` (dark outline + thumb when off, visible On/Off); honest "Never sent" copy + footnote; Privacy title; History delete with an Undo bar (`history/DeleteWithUndo.kt`); 12/24-hour times (`use24Hour()`); warning channel `scam_warnings_v2` (HIGH, default sound, vibration; old `scam_warnings` deleted; dumpsys: no SILENT flag, `mSoundNotificationKey` = the warning); "Share masked scam reports" default off. Tests: new `CheckSlipTest` (4, Robolectric Compose), `CheckControllerTest.openedWarningsSharesAndSamplesShowTheVerdictBeforeAnyCloudQuestion`, `HistoryDaoTest.deleteOneThenUndoRestoresTheSameRow`, 12-hour asserts in `HistoryFilterTest`; consent tests now call `askCloud()`; settings default test flipped. App 136 tests (11 screenshot tests skipped), 0 failures; core parity + tripwire green.
- **7g2 + 7i done (2026-11-29):** "Try it with a sample scam" and the judge build. `gradlew testDebugUnitTest assembleDebug` and `:app:judgeApk` green: 165 tests (app 130 incl. 11 screenshot tests skipped without `-Pscreenshots`, core 35), 0 failures; +6 in `SampleScamTest`. Bug fixed on the way: an opened SMS / notification / sample warning rewrote its History row with `createdAt = 0` ("1 Jan 1970", sorted last); `check()` now stamps the open time (regression assert in `SampleScamTest`).
- Emulator, debug build (fake cloud): Check → "Try it with a sample scam" → notification (dumpsys: tag `sample`, channel `scam_warnings`, title "Sample: This looks like a fake prize message", subText "Sample message", `vis=PRIVATE`), `docs/screenshots/android/sample-notification.png`; tap → consent sheet → fake cloud → banner + SCAM, no "Report this scam" (`sample-opened.png`).
- Emulator, judge APK (uninstall, install, `flags=[HAS_CODE ALLOW_CLEAR_USER_DATA]`, no DEBUGGABLE, versionName 1.0.7, no "Test build" note): onboarding 1→4; step 4 "Try it with a sample scam" → POST_NOTIFICATIONS dialog → "Don’t allow" → the sample opened directly (banner, consent → Don’t send); a typed invented "wallet BLOCKED … 0300 0000318" scam → consent sheet showing "Dear [Person 1] … [Phone 1]" → **one real masked cloud call: SCAM, Fake "account blocked" message, "Cloud, masked", 4.3 s** (`judge-cloud-result.png`; logcat: no App Check error, only the usual "Please sign in" Auth-token warning from AI Logic); "Try it with a sample scam" from Check → dialog → Allow → "Sample: …account blocked…" warning (rotation: s01 then s03) → tap → banner, consent → Don’t send; History: both samples "sample, quick check" with today's time, the typed one "checked in the cloud, masked"; Under the hood shows the sample link. R8 build ran every path above without a crash. Then the debug APK was reinstalled (RECEIVE_SMS + POST_NOTIFICATIONS granted, SMS switch on, onboarding skipped; notification-listener access was not re-granted).
- APK grep (judge): google-services values in `resources.arsc` (API key, app id: normal); the App Check token string **is in plain text in `classes.dex`** (BuildConfig), like the extension zip; no fake-cloud classes (only the `fakeCloudNote` field accessors).
- Not verified: the second opinion ("Explain in detail") under R8 with a real cloud answer (kept to one real call; covered by the keep rules); the public lock-screen version on a real locked screen (unit-tested).
- **7g done (2026-11-29; zero Gemini calls):** first-run onboarding (4 steps, skippable, Back, DataStore `onboarding_done`, deep links bypass it without finishing it, More → "How ScamShield works", debug `--ez reset_onboarding true`). `gradlew testDebugUnitTest assembleDebug` green: 159 tests (11 screenshot tests skipped without `-Pscreenshots`), 0 failures; parity, screenshot/community parity and the privacy tripwire green. Emulator walk done (see the 7g section). Not verified: the DOWNLOADABLE / DOWNLOADING / AVAILABLE states on a real Nano phone (the emulator is UNAVAILABLE; code path only, reusing the 7f-1 download code); TalkBack spoken output (semantics only). Existing installs see onboarding once after updating.
- **7f part 2 done (2026-11-29; zero Gemini cloud calls, fake cloud on):** Scams this week, report flow, family alerts, Remote Config. `gradlew testDebugUnitTest assembleDebug` green (0 failures; 11 screenshot tests skipped without `-Pscreenshots`); all three parity goldens current. Live on the emulator against the deployed rules: the board loaded the real reports (`community.png`); one report shared from an invented shared message with "WhatsApp" chosen (`report-preview.png`) → `reports/QbdtpXt9x5dI1gpz5snp`, exactly the 6 keys; joined a test family made with the Firebase MCP (code `ANDR7T`, label "Test phone", `family-joined.png`); `adb emu sms send` of an invented "wallet BLOCKED" text → background warning + `families/test-android-7f2/alerts/360w3oojTMzHGdLHPK0a` (9 keys, masked snippet, site web, action flagged, source rules); Under the hood shows "Fetch: success · real-time updates on" and every key. Cleanup needed: that report, that alert, `families/test-android-7f2`, `joinCodes/ANDR7T` (the emulator's anonymous uid is a member of the test family until it is deleted).
- Not verified live (unit-tested only): reporting from a History row, the board's offline states, leaving a family, a real Remote Config change.
- **7f part 1 done (2026-11-29; zero real cloud calls, fake cloud on):** bottom bar, History (Room), Privacy, More + Under the hood, Larger text, Share masked reports (persisted only), Nano download path. `gradlew testDebugUnitTest assembleDebug` green: app 94 run (+11 screenshot tests skipped), core 24, parity golden current. New tests: `HistoryDaoTest` (5: order + upsert, 205 → 200, delete one / all, repository, every fixture's row read back column by column from SQLite with no PII), `HistoryPrivacyTest` (10: every fixture × 3 paths — masked hybrid + explain, Nano with an answer that repeats the PII in reasons and advice, ask-first + consent — no fixture PII or 7+ digit run stored and one row per check; trace and exact payload; on-device row = 0 bytes; consent updates the same row; SMS / notification origins; stop waiting; background warning rows + opening updates them; screenshot row; unmaskable text; scrub and snippet), `HistoryFilterTest` (3), `SettingsAndLargeTextTest` (3: defaults + persistence across a restart, 1.2x factor, theme font scale in Compose). `SmsReceiverTest` now allows `EXTRA_ORIGIN` next to the id.
- Emulator (ss_pixel_api36, fake cloud): typed scam (consent → masked cloud: "Congratulations [Person 1] … [Phone 1] …" in History), shared safe (quick check, "Shared"), SMS scam via `adb emu sms send` → warning → tap → consent → one "Text message" row updated to cloud; Under the hood shows `runHybrid · PREFER_ON_DEVICE · ran IN_CLOUD`; Larger text on → check slip bigger; turned off again. Screenshots: `history-list`, `settings-privacy`, `under-the-hood`, `check-large-text`.
- Known: the Robolectric run prints `Exception in thread "SDK 36 Main Thread"` once at executor start (no test fails; not traced). Roborazzi screenshots (`-Pscreenshots`) were not re-rendered: check-empty would now show the bottom bar and the Privacy line instead of the switches.
- Part 2 notes (done in 7f part 2): `shareReports` is in `DataStoreSettings.shareReports` / `PrefsUi.shareReports`; the report flow can read a past check's masked text from `CheckRecord.maskedText` (already masked, re-check with `looksMaskedForUpload`). More is ready for "Scams this week" and "Family" rows (`LinkRow`). Remote Config is still `CheckConfig()` defaults (Under the hood reads the threshold from it).
- Setup done (Part 1): toolchain, AVD, Firebase app, App Check debug token, docs verified.
- **7a done (2026-11-29):** Gradle project; `:core` Kotlin port with parity (120/120 fixtures, 2,520/2,520 fields) and the privacy tripwire (12 tests); app shell (Firebase, App Check debug provider with the pre-seeded token, themed placeholder screen); Firebase adapter skeleton. `gradlew testDebugUnitTest assembleDebug` is green (18 unit tests). Not run on the emulator yet.
- **7b built (2026-11-29, not run on the emulator yet):** check screen (empty, checking with quick look and elapsed seconds, scam / check first / safe, quick-check-only reasons, error, privacy refusal, offline, cloud limit), consent sheet, Explain in detail, share-to-check, DataStore setting, fonts, stamp, debug fake cloud. `gradlew testDebugUnitTest assembleDebug` green: 18 new `CheckControllerTest` tests (quick look then upgrade, Nano unavailable masked hybrid, ask default + decline sends nothing, accept sends exactly the preview, hide a word, 429 daily/busy, explain masked + unmask locally, explain 429, offline, ordinary chat, stop waiting, setting persisted, shared text, app-level fixture tripwire through check + explain, fake cloud schema-valid for all fixtures, fake modes never reach the real cloud, error classification) + 4 schema + 2 parity + 12 tripwire. Zero real cloud calls were made. 8 Roborazzi screenshots.
- Deviations from the web: the "What to do" box is not repeated (the headline is the one next step, as on the web after QA3); the explain boxes come before the answer (web QA4); "Report this scam" and "It's not a scam" are not on Android yet; the top-bar tag says "No Gemini Nano" (the empty state explains in full); Remote Config is not wired (template defaults in `CheckConfig`).
- Next: emulator check of 7b (fake cloud, then one real masked call), then Remote Config, history, SMS/notification checks.
- **7c and 7d built (2026-11-29; not run on the emulator yet; zero real cloud calls):** SMS receiver → stage 0 → private warning notification → tap → full check; the settings switch with its note before the permission dialog; local counts. Share target for `image/*`, downscaling, the Nano screenshot check (a fake on-device adapter in tests), and the ML Kit OCR fallback into the message pipeline with the payment floor; `ScreenshotScreen`. `gradlew testDebugUnitTest assembleDebug` is green. App: 49 tests ran, plus 11 screenshot tests skipped without `-Pscreenshots`. Core: 24 (parity 2, tripwire 12, screenshot parity 10). New tests:
  - `SmsTriageTest` (4, all fixtures);
  - `SmsReceiverTest` (6): real 3GPP PDUs including multipart, the lock-screen version, the PendingIntent, off or no permission → nothing, counts, store ids;
  - `ShareAndImageTest` (7);
  - `ScreenshotFlowTest` (9): OCR, no words, Nano, Nano gone at call time, a cloud-sourced answer rejected, retry, every fixture as screenshot words (no PII and no image in any cloud prompt), reflection (only `runOnDeviceImage` takes a Bitmap), the payment floor;
  - `SchemaParityTest`: +1.
- Screenshots: `sms-notification-settings`, `screenshot-ocr-result`, `screenshot-nano-result`. The 8 earlier ones were re-rendered: check-empty now shows "Check a screenshot" and the SMS row.
- Needs the emulator or a human: SMS via `adb emu sms send`, how the notification and lock screen look, sharing a real image, ML Kit on a device, and the Nano image path on a Nano phone.
- **Emulator check of 7d sharing + 7e built (2026-11-29; zero real cloud calls, fake cloud on):** image-share failure diagnosed (shell grant, see above) and the real paths verified; screenshot subtitle fixed; OCR, then the words, masked consent, fake cloud, "Check first / Looks edited" with the impossible time 14:72. 7e notification listener built and verified: explanation before the system screen; "still off" after coming back without access; on after `allow_listener`; a scam + a safe message via `cmd notification post` gave exactly one warning (dumpsys); a repost was DUPLICATE; a bigtext scam warned; a real SMS with both checks on gave one warning (SMS receiver) while the Messages notification was `ALREADY_WARNED`; tapping a notification warning opened the full check. `gradlew testDebugUnitTest assembleDebug` green: app 63 run (+11 screenshot tests skipped), core 24. New tests: `NotificationListenerTest` (11: allowlist, ignored kinds, MessagingStyle/BigText/Inbox/plain extraction from real Notifications, reposts and expiry, SMS and notification in both orders, the SMS receiver skipping, every fixture's stage-0 decision with no PII in the warning, off = nothing, end-to-end private warning + tap intent + counts, off / no access end to end) and `ScreenshotCopyTest` (2).
- Screenshots (emulator): `share-image-ocr`, `share-image-checked`, `notif-listener-settings`, `notif-warning`.
- Needs a human: real WhatsApp / Telegram notifications on a phone (their MessagingStyle layout), and a Nano phone.

