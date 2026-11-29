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

## Status
- Setup done (Part 1): toolchain, AVD, Firebase app, App Check debug token, docs verified.
- App: not started.
