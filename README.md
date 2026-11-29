# ScamShield

**Know it's a scam before you reply.** ScamShield checks WhatsApp Web and Gmail messages for scams **on your own laptop** with Gemini Nano. If a message needs a deeper look, it masks names, numbers and account details on the laptop first. Only then does cloud Gemini give a second opinion.

Built for Google's **#BuildHybridAI 2026** hackathon (Web/Chrome track) with **Firebase AI Logic hybrid inference**.

- **Hosted demo:** https://scamshield-drgth.web.app
- **Demo video:** coming soon
- **Chrome extension:** [download `scamshield-extension.zip`](https://github.com/Shaharyar16/scamshield/releases/latest/download/scamshield-extension.zip) (release v1.0.1), then follow [Try it](#try-it). You can try it on a hosted [practice chat](https://scamshield-drgth.web.app/try/chat.html).

![A fake BISP prize message checked on /check. A rotated red SCAM stamp, four red flags underlined and numbered in the message, and the line "Checked on this laptop in 19.2 s. Nothing was sent."](docs/screenshots/check-result-scam.png)

---

## Contents

- [Why](#why)
- [How it works](#how-it-works)
- [How Firebase AI Logic hybrid inference is used](#how-firebase-ai-logic-hybrid-inference-is-used)
- [Features](#features)
- [Privacy](#privacy)
- [Accuracy and performance](#accuracy-and-performance)
- [Try it](#try-it)
- [Set up and run locally](#set-up-and-run-locally)
- [Testing](#testing)
- [Security](#security)
- [Project structure](#project-structure)
- [Built during the hackathon](#built-during-the-hackathon)
- [Known limitations](#known-limitations)
- [License](#license)

## Why

In Pakistan and in many other places, ordinary people get scam messages every day on WhatsApp, by SMS and by email. Common ones are:

- fake BISP or prize-draw winnings that ask for a CNIC number and a "code";
- "your wallet account will be blocked" threats;
- courier "release fees";
- fake job offers;
- a relative "on a new number" who needs money urgently;
- edited payment screenshots.

Many of the people who get them are older relatives. They are not careless. The messages are written to rush them.

Most scam filters would have to read your private chats to help. ScamShield is built so that it doesn't need to:

- **The checking happens on the laptop.** Gemini Nano runs inside Chrome. A message read on the laptop never leaves it.
- **The cloud is a second opinion, not the default.** It is used only when it adds something, and it only ever sees masked text, such as `[PERSON_1]` and `[PHONE_1]`.
- **The answer is calm and plain.** It gives a verdict stamp, underlines the exact words that are warning signs, and ends with one next step.

## How it works

![Diagram of the ScamShield pipeline. Stage 0 rules on the laptop. Then a "Gemini Nano available?" check. Yes leads to ONLY_ON_DEVICE Gemini Nano on the raw text, with 0 bytes sent. If Nano doesn't answer in time, the check falls back to the rules-only quick check. No leads to masking on the laptop, then an "ask first" gate where the user sees the exact masked text and taps "Send the masked copy", then PREFER_ON_DEVICE with masked text only. Both lead to a verdict that says where it ran. An optional stage 2 masks the text, calls ONLY_IN_CLOUD Gemini, and unmasks the answer locally. Around the pipeline: the web app and the Chrome extension, App Check, Remote Config, and Firestore (masked reports only).](docs/architecture.svg)

Every message goes through up to three stages. The routing lives in one pure TypeScript package, [`packages/core`](packages/core). That package has no Firebase and no DOM code. The web app and the extension plug in the model adapters.

1. **Stage 0, quick look (no AI).** [`heuristics.ts`](packages/core/src/heuristics.ts) scores the text in milliseconds. It looks for links, money requests, urgency, CNIC or code requests, "new number" claims, prize words and fees, in English, Roman Urdu and Urdu script. Ordinary chat like "ok see you at 5" stops here as **Looks safe**, with `source: "rules"` and no model call. For everything else, the quick look shows straight away while the model reads the message.
2. **Stage 1, verdict.** If Gemini Nano is available, it reads the **raw** message on the laptop.
   - **Nano too slow:** if it doesn't answer within the on-device time limit (60 s by default), the check falls back to the quick check. Nothing is sent to the cloud automatically.
   - **Nano not available:** the message is **masked on the laptop first**. By default you then see the exact masked text and tap **Send the masked copy** before anything leaves. Only that masked text goes to a hybrid model.

   The result has a verdict (scam, check first, or looks safe), a confidence, a category, up to four red flags (exact quotes that the UI underlines), one next step, and the place it ran: `on-device`, `cloud` or `rules`, plus the latency.
3. **Stage 2, second opinion (optional).** This runs when you tap **Explain in detail**. It can also run on its own when Nano's confidence is below the Remote Config `escalation_threshold`, or when the message is in Urdu script (the on-device session is English text). On the web that only happens if you turn off "Ask me before using the cloud". The extension does it in the background when Nano is available. The text is masked, sent to cloud Gemini, and the real names and numbers are swapped back into the answer **on the laptop**.

The main entry points are `checkMessage()` and `secondOpinion()` in [`packages/core/src/router.ts`](packages/core/src/router.ts).

## How Firebase AI Logic hybrid inference is used

All model calls go through the Firebase AI Logic web SDK (`firebase/ai`, `firebase@13.4.0`, `@firebase/ai` 3.1.0), with the Gemini Developer API backend (`GoogleAIBackend`). The web adapters are in [`apps/web/src/lib/firebase.ts`](apps/web/src/lib/firebase.ts). The extension has the same adapters in [`apps/extension/src/lib/firebase.ts`](apps/extension/src/lib/firebase.ts), and runs them in an offscreen document.

We use three inference modes on purpose. Each one gets a different kind of text:

| Adapter | `InferenceMode` | What it receives | Why this mode |
|---|---|---|---|
| `runOnDevice` | `ONLY_ON_DEVICE` | **Raw text** (the only path that does) | The SDK throws instead of falling back to the cloud |
| `runHybrid` | `PREFER_ON_DEVICE` | **Masked text only** | It may silently run in the cloud, so it never sees raw text |
| `runCloud` | `ONLY_IN_CLOUD` | **Masked text only** | Second opinions |
| `runOnDeviceImage` | `ONLY_ON_DEVICE` with image input | A screenshot | Images can't be masked, so they have no cloud path at all |

**Why `ONLY_ON_DEVICE` for raw text, and not `PREFER_ON_DEVICE`?** We read the `@firebase/ai` source. `PREFER_ON_DEVICE` silently goes to the cloud whenever the SDK's own availability check or request check fails. That can happen between our check and the SDK's (a race), or when the options differ. So a pre-check can't promise that raw text stays local. The source also showed a second trap: if `LanguageModel` is undefined when the model is created, the SDK builds no on-device adapter, and even `ONLY_ON_DEVICE` requests go to the cloud. `runOnDevice` closes both gaps:

1. It calls `LanguageModel.availability()` again right before every call, with the **same `createOptions`** the SDK uses.
2. It creates the model lazily.
3. It **discards any response whose `response.inferenceSource` is not `InferenceSource.ON_DEVICE`** (`apps/web/src/lib/firebase.ts`, `adapters.runOnDevice`).

**Masking before anything can reach the cloud.** Before `runHybrid` or `runCloud`, core runs `maskText()` and then a `containsPii()` guard. If the guard finds a known value still in the text, the call throws `PrivacyViolation` and nothing is sent (`router.ts`, `checkMessage` and `secondOpinion`). On the web there is a second tripwire: [`apps/web/src/lib/trackedAdapters.ts`](apps/web/src/lib/trackedAdapters.ts) refuses any cloud-bound prompt that still holds a value the masker found.

**Structured output on both sides.** The same plain JSON Schemas ([`packages/core/src/schema.ts`](packages/core/src/schema.ts)) are used in both places:

- **On the device:** `onDeviceParams.promptOptions.responseConstraint` (Prompt API constrained decoding).
- **In the cloud:** `inCloudParams.generationConfig` with `responseMimeType: "application/json"` and `responseJsonSchema`.

**Provenance from the SDK.** For hybrid calls, `response.inferenceSource` decides the label. `on_device` shows a green **Checked on this laptop** tag, and `in_cloud` shows a blue **Cloud, masked** tag. The UI never guesses where a check ran. [Under the hood](https://scamshield-drgth.web.app/under-the-hood) logs, for every call:

- the adapter and SDK mode;
- `inferenceSource`;
- the latency;
- the bytes sent;
- the exact masked payload.

**Remote Config drives the routing** ([`remoteconfig.template.json`](remoteconfig.template.json), [`apps/web/src/lib/remoteConfig.ts`](apps/web/src/lib/remoteConfig.ts), [`apps/extension/src/offscreen/remoteConfig.ts`](apps/extension/src/offscreen/remoteConfig.ts)):

| Key | Default | Effect |
|---|---|---|
| `escalation_threshold` | `0.6` | Below this on-device confidence, get a cloud second opinion |
| `cloud_escalation_enabled` | `true` | Kill switch for every cloud call |
| `scam_keywords_extra` | `[]` | Extra stage-0 keywords (+0.15 each), with no release needed |
| `cloud_model_fast` / `cloud_model_deep` | `gemini-3.5-flash-lite` | Cloud model names for the masked hybrid verdict and the second opinion |
| `prompt_version` | `v4` | Shows when the prompts and the config are out of step |
| `community_enabled` | `true` | Shows or hides the community board and the report buttons |

The web app listens for real-time updates. For example, publishing `community_enabled=false` removed the nav item and the report button within about 10 seconds, with no reload (screenshots: `docs/screenshots/rc-before.png`, `rc-community-off.png`). If a cloud call hits the daily quota (HTTP 429), it is retried once with the fast model (`apps/web/src/lib/cloudFallback.ts`).

**App Check** is set up before any AI call:

- **Hosted web app:** the reCAPTCHA Enterprise provider (`ReCaptchaEnterpriseProvider`). App Check enforcement is **on** for Firebase AI Logic in this project.
- **Chrome extension:** the debug provider with a registered debug token, which the judges accept.
- **Build safety:** the hosted build never contains the debug token. [`scripts/check-no-secrets.mjs`](scripts/check-no-secrets.mjs) blocks a deploy that would ship it.

**Why so much care?** The project's one hard rule is that **no unmasked user text may ever reach a code path that can run in the cloud.** It is enforced in code (the mode choice, the availability re-check, the `inferenceSource` check, the masking guard and the web tripwire) and by tests (see [Testing](#testing)).

## Features

The label at the end of each line says where the work happens:

- **on-device:** Gemini Nano on the laptop.
- **masked cloud:** cloud Gemini, masked text only.
- **local:** plain code on the laptop, no model.

### Web app (https://scamshield-drgth.web.app)

**Tier 1: the core demo**

- **Check a message (`/check`):** paste a message and get a verdict slip with a stamp, red flags underlined and numbered, a confidence meter, one next step, and a tag showing where it ran plus the latency. It shows the instant quick look while Nano reads, and has loading, empty, error and offline states. *on-device (masked cloud if Nano isn't available)*
- **Second opinion (`/check/explain`):** puts "Stayed on your laptop" next to "Sent to Gemini", with the masked values shown as chips, then the cloud explanation, numbered steps and who to report to. Real names are swapped back in locally. *masked cloud*
- **Landing (`/`):** a stamped example, the three-step pipeline, the privacy promise and a live "try it" box.

**Tier 2: the full product**

- **Screenshot check (on `/check`):** checks a payment screenshot for signs of editing, with numbered pins on the image and an amber "Check first" stamp. *on-device only; images are never sent*
- **History (`/history`):** past checks with filters, search and "delete all". It stores masked previews only. *local (IndexedDB)*
- **Scams this week (`/community`):** a live Firestore board of masked reports: category, masked example, count, trend sparkline and where they arrive. It is seeded with 52 invented example reports, which are labelled as examples.
- **Report flow:** shows a masked preview, lets you hide any extra word, then writes to Firestore after you confirm. Security rules check the write.
- **Privacy and settings (`/privacy`):** what stays, what is sent only when needed, and what is never sent. Toggles: ask before using the cloud, use the cloud while Nano downloads, share masked reports, larger text.
- **Under the hood (`/under-the-hood`):** built for judges. It shows Nano's status, the App Check mode, live Remote Config values, and a log of every check: the furthest stage reached, the SDK mode, `inferenceSource`, latency, bytes sent and the masked payload. It also has "Try a sample" buttons.

**Tier 3: standout features**

- **Spot the scam (`/practice`):** a practice game for older relatives. Gemini Nano writes practice messages on the laptop. If it can't, a built-in set of 28 invented messages is used, and a round makes no network requests. *on-device*
- **Family circle (`/family`):** a guardian signs in with Google and links a family member's laptop with a code. When the extension on that laptop blocks a scam, a masked alert shows on the guardian's dashboard. The alert holds only the category and a masked snippet. **See an example dashboard** shows the dashboard without signing in.
- **Larger text:** a setting on `/privacy`.

### Chrome extension (Manifest V3)

The models run in an **offscreen document**, because the Prompt API isn't available in the MV3 service worker. Content scripts send each message to the service worker, which forwards it to the offscreen document.

- **WhatsApp Web warning card (Tier 1):** a MutationObserver finds new incoming messages. It selects them by role, aria and `data-*` attributes, not by obfuscated class names. A card is injected under scam and "check first" messages, inside a closed shadow root. Red flags are underlined in the chat, and links in scam messages are disabled. The card has **Why is this a scam?**, **Report** and **It's not a scam**. *on-device*
- **Popup (Tier 1):** messages checked today, scams caught, the on-device vs cloud split, per-site toggles and the model status. It has normal, empty, offline, downloading, unavailable, paused and error states.
- **Gmail warning card (Tier 2):** the same card, adapted to an opened email. Your own messages and the inbox list are not read. *on-device*
- **Welcome tab (Tier 2):** three steps: what ScamShield does, the Gemini Nano download with real progress, and choosing sites.
- **Link check (Tier 3):** point at a link on WhatsApp Web or Gmail for an instant risk read of the **domain only**. Risky links get a click guard. *local rules, plus an on-device read*
- **Family alerts and larger text (Tier 3):** you join a family circle from the welcome tab or the popup, and only masked alerts are sent. Larger text applies to the popup, the welcome tab and the in-page cards.

| Second opinion, masked side by side | WhatsApp Web card (local mock) |
|---|---|
| ![The explain page. Left: the original message with the name, phone number and account highlighted as "stayed on your laptop". Below it, the same text as sent to Gemini, with Person 1, Phone 1 and Account 1 chips. Right: Gemini's explanation and steps with the real values swapped back in.](docs/screenshots/explain-result.png) | ![A WhatsApp-style chat with a ScamShield card under a fake BISP prize message: a red SCAM stamp, the link struck through, and the buttons "Why is this a scam?", "Report" and "It's not a scam", tagged "Checked on this laptop".](docs/screenshots/ext-whatsapp-card-scam.png) |

| Under the hood | Scams this week |
|---|---|
| ![The Under the hood page: status cards for Gemini Nano, App Check, Remote Config and the session, the hybrid routing steps, and a log of recent checks with SDK mode, latency and bytes sent.](docs/screenshots/under-the-hood-1440.png) | ![The community board: masked example reports by category, with counts, trends and where they arrive.](docs/screenshots/community-1440.png) |

More screenshots are in [`docs/screenshots/`](docs/screenshots).

## Privacy

| | What | Where |
|---|---|---|
| **Stays on the laptop** | Every message Gemini Nano reads, every screenshot, your history, the per-check log, your settings | Chrome's Prompt API; IndexedDB, sessionStorage and localStorage in your browser; `chrome.storage` in the extension |
| **Sent only when needed, masked** | The masked text of a message when Nano isn't available or when a second opinion is needed. Placeholders like `[PERSON_1]`, `[PHONE_1]`, `[CNIC_1]`, `[ACCOUNT_1]` replace the details. Link domains stay visible as evidence. By default you see this masked text and confirm before it is sent | Gemini via Firebase AI Logic, with an App Check token |
| **Stored in the cloud** | Only reports you choose to share: category, masked text (up to 500 characters), site, language, an anonymous Firebase user id and a server timestamp. Family alerts hold a category and a masked snippet (up to 120 characters) | Firestore. [`firestore.rules`](firestore.rules) accepts only the exact field set and rejects text with 7+ digit runs (including spaced, dotted and Urdu digits) or email addresses |
| **Never sent** | Raw messages, chat history, contact lists. **Screenshots never leave the laptop**: images can't be masked, so the screenshot check has no cloud path at all | |

**Honest limits.**

- **Masking is rule-based, not a model.** It masks:
  - every phone, CNIC, card, IBAN and account number, and any run of 7 or more digits;
  - email addresses;
  - names it **recognises**: after greetings and sign-offs, after kinship words ("Ammi", "bhai", "Uncle"), in self-introductions, and from a list of common first names in Latin and Urdu script;
  - when Nano has run, the names Nano found too.

  An unusual name in an unusual position can be missed. The copy says "names we find are masked" for that reason. [`packages/core/src/names.ts`](packages/core/src/names.ts) lists the patterns.
- **Leftover names get a warning.** The confirm dialog points out capitalised words left in the masked text that might be names the detector missed. Each one has a **Hide it** button that masks it before sending. The report sheet has the same button.
- **"Ask me before using the cloud" is on by default.** We checked this on the hosted site.
  - **Web app:** every cloud call (a masked verdict when Gemini Nano isn't available, or **Explain in detail**) first shows the exact masked text. Nothing is sent until you tap **Send the masked copy** (or **Send it and explain**). You can turn this off on `/privacy`.
  - **Extension:** when Nano isn't available, it shows the same masked copy and waits for your tap. When Nano is available, tapping **Why is this a scam?** sends the masked text, and **See what was sent** shows exactly what left.
- **While a check is open, its text is kept in `sessionStorage` (this tab only),** so going back keeps your result. Under the hood and History store masked previews only.

## Accuracy and performance

All test messages are invented, and every number in them uses a `0000` block. **The rules were tuned on the same fixtures they are measured on, so real-world accuracy will be lower.**

**Fixtures:** 120 labelled messages: 54 scam, 15 suspicious, 51 safe. By language: 63 English, 33 Roman Urdu, 24 Urdu script. They cover every scam category above, plus tricky safe ones (genuine OTP notices, cash-on-delivery, family debts, Eid and mehndi invites).

**Stage 0, rules only** (`pnpm --filter @scamshield/core accuracy`):

| Measure | Result |
|---|---|
| Right direction (scams and suspicious flagged, safe not called a scam) | 120/120 (100%) |
| Exact label | 113/120 (94.2%); 7 scams read as "suspicious" |
| Safe called a scam | 0 |
| PII masking recall without the model | 60/60 labelled names and numbers masked |

Stage-0 confusion matrix (rows are the real label, columns the rules' verdict):

| | Scam | Suspicious | Safe |
|---|---|---|---|
| Scam | 47 | 7 | 0 |
| Suspicious | 0 | 15 | 0 |
| Safe | 0 | 0 | 51 |

**Real Gemini Nano through Firebase AI Logic** (`ONLY_ON_DEVICE`, measured with prompt v3; the shipped prompt is v4 and has not been re-measured yet; cloud paths blocked; [`scripts/dev/nano-eval.mjs`](scripts/dev/nano-eval.mjs); results in [`docs/eval/`](docs/eval)). The test laptop is CPU-only: 6 cores, 15.4 GB RAM, no usable GPU.

| Measure | Full run (all 120 fixtures) | Targeted re-run (the 26 the full run got wrong, after calibration fixes) |
|---|---|---|
| Right direction | 114/120 (95.0%) | 25/26 (was 21/26) |
| Exact label | 93/120 (77.5%) | 14/26 (was 0/26) |
| Safe called a scam | 5 | 0 (was 5) |
| Category right (scam and suspicious) | 44/54 (81.5%) | 3/4 |
| Answered on-device / by the rules | 110 / 10 | 26 / 0 |
| On-device latency, median / p90 | 16.6 s / 41.7 s | 15.7 s / 37.4 s |

Nano called 53 of the 54 scams "scam" and the last one "check first"; it missed none. Its weakness is over-flagging. In the full run, 9 of 15 "suspicious" messages and 5 genuine messages about money ("paid you back", "No payment is due", "card was used for Rs 1,250") came back as scam. Core now calibrates the model's verdict against the stage-0 evidence, and never moves a verdict up:
- a message that only reports money that already moved is not a scam;
- a genuine "never share this code" notice is at most "check first";
- a "scam" needs a real ask (money, a code, an ID, a fee, a link) or it becomes "check first".

Re-running only the 26 wrong fixtures removed every safe→scam, and 14 of the 26 now get the exact label. If we substitute those 26 results into the full run, we get about 119/120 right direction and 107/120 exact. That is a projection: the other 94 fixtures were not re-run, and Nano's answers vary from run to run. The rules and the calibration were tuned on these same fixtures, so expect lower numbers on real messages.

**Latency.** These numbers are from the test laptop and the hosted app:

| Path | Time | Notes |
|---|---|---|
| On-device, cold | 34.6 s | First call; a warm-up prompt with no user data runs when the message box gets focus |
| On-device, warm | about 17 s | The SDK opens a new session for each call |
| Stage 0 | milliseconds | The quick look shows instantly, then the model result replaces it |
| Masked cloud verdict (hosted, `gemini-3.5-flash-lite`) | about 2.0 s | |
| Second opinion | about 4.5 to 5.5 s | The first cold cloud call took about 13 s |

A laptop with a supported GPU should be much faster on-device. We did not have one to measure.

**Lighthouse** (hosted site, desktop and mobile): Accessibility 100, Best practices 100, SEO 100 on both `/` and `/check`. Performance was measured separately with DevTools traces; see [`docs/QA-round2-web.md`](docs/QA-round2-web.md).

## Try it

### Hosted web app (no install)

1. Open **https://scamshield-drgth.web.app/check** in **desktop Chrome 139 or newer**.
2. Tap an example ("BISP prize", "Account blocked", "Family emergency", "Courier fee", or the ordinary one), or paste your own message. Then press **Check this message**.
3. The top bar shows the model status:
   - **Gemini Nano ready:** the check runs on your laptop, with a green tag and "0 bytes sent".
   - **Downloading / not on this laptop:** Chrome downloads Gemini Nano the first time (about 4 GB on our test machine, and it can take a while). Meanwhile, ScamShield gives the instant quick look and offers a **masked** cloud check. You see exactly what will be sent and tap **Send the masked copy** first.
4. Press **Explain in detail**, check the masked copy, and confirm. You then see the masked side-by-side view and the cloud second opinion.
5. Open **Under the hood** (in the footer) to see every call's mode, `inferenceSource`, latency and masked payload. It also has one-click samples.

The Prompt API was exposed to web pages without flags in a fresh Chrome 158 profile during our testing. Whether Gemini Nano can run depends on Chrome's own hardware requirements.

### Chrome extension

1. Download [`scamshield-extension.zip`](https://github.com/Shaharyar16/scamshield/releases/latest/download/scamshield-extension.zip) from the latest [GitHub Release](https://github.com/Shaharyar16/scamshield/releases) (v1.0.1) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the unzipped folder (the one that contains `manifest.json`).
4. The welcome tab opens. Follow its three steps. Step 2 starts the Gemini Nano download if Chrome doesn't have it yet.
5. **Easiest test: the practice chat.** Open https://scamshield-drgth.web.app/try/chat.html. It is a **practice chat with invented messages, not WhatsApp**: a page on our site that copies WhatsApp Web's structure, so the extension runs on it. Use its buttons to "receive" example messages. Scam and "check first" messages get a card underneath, and ordinary ones don't. https://scamshield-drgth.web.app/try/email.html is the same idea for Gmail.
6. **For real:** open **WhatsApp Web** (https://web.whatsapp.com) or **Gmail** and have someone send you a message from the examples. New incoming messages are checked on the laptop.
   - **Gmail skips your own messages.** Emailing yourself won't trigger a check, so send the test email from a different address.

The extension's cloud features (second opinions, reports, family alerts) use an App Check debug token that is registered for the release build. If a build has no token, the extension still checks everything on the laptop, and cloud second opinions are switched off.

## Set up and run locally

**You need:** Node.js 22 or newer, pnpm 11 (`corepack enable`), desktop Chrome 139 or newer, the Firebase CLI (`npm i -g firebase-tools`), and a Firebase project.

```bash
git clone https://github.com/Shaharyar16/scamshield.git
cd scamshield
pnpm install
```

### 1. Firebase project

1. Create a Firebase project and register a **web app**. Point the CLI at it with `firebase use --add` (this repo's `.firebaserc` names our project, `scamshield-drgth`).
2. **AI Logic:** in the console, go to AI Services > AI Logic > Get started, and choose the **Gemini Developer API**.
3. **Authentication:** enable **Anonymous** (for reports) and **Google** (for Family circle). Add your hosting domain to the authorized domains.
4. **Firestore:** create the database (ours is in `asia-south1`), then deploy the rules with `firebase deploy --only firestore`.
5. **Remote Config:** `firebase deploy --only remoteconfig` publishes [`remoteconfig.template.json`](remoteconfig.template.json).
6. **App Check:**
   - **Local dev and the extension:** use the debug provider. Generate a UUID, put it in `VITE_APPCHECK_DEBUG_TOKEN`, and register it under App Check > your web app > Manage debug tokens.
   - **Hosted web:** create a reCAPTCHA Enterprise site key for your domains and register it as the web app's App Check provider.
   - You can then turn on enforcement for Firebase AI Logic.
7. Optional: seed the community board with invented masked reports. See [`scripts/seed-reports.ts`](scripts/seed-reports.ts) (`--check` validates them, `--firestore` prints documents to insert with admin credentials).

### 2. Environment

Copy [`.env.example`](.env.example) to **both** `apps/web/.env.local` and `apps/extension/.env.local` (both are gitignored). Fill in the values from `firebase apps:sdkconfig web <APP_ID>`:

```
VITE_FIREBASE_API_KEY=...            # plus AUTH_DOMAIN, PROJECT_ID, STORAGE_BUCKET, MESSAGING_SENDER_ID, APP_ID
VITE_RECAPTCHA_ENTERPRISE_SITE_KEY=  # hosted web build only
VITE_APPCHECK_DEBUG=true             # local dev and extension
VITE_APPCHECK_DEBUG_TOKEN=<registered UUID, never commit>
```

For a production web build, keep the debug token out of the bundle: create `apps/web/.env.production.local` with `VITE_APPCHECK_DEBUG=false` and an empty `VITE_APPCHECK_DEBUG_TOKEN`.

### 3. Run

```bash
pnpm dev:web          # web app at http://localhost:5173
```

```bash
pnpm --filter @scamshield/extension build       # production build to apps/extension/dist
# chrome://extensions > Developer mode > Load unpacked > apps/extension/dist
```

Try the extension without logging in to WhatsApp or Gmail, using local mock pages:

```bash
pnpm --filter @scamshield/extension build:dev   # also matches http://localhost:5199 mock pages
pnpm --filter @scamshield/extension serve:mock  # http://localhost:5199/whatsapp-mock.html and /gmail-mock.html
```

To deploy the hosted app: `pnpm ship`. It builds the web app, runs the secret check, and deploys hosting, the Firestore rules and Remote Config.

If `LanguageModel` is undefined in your Chrome, check `chrome://flags` for the Prompt API flags and `chrome://on-device-internals` for the model state. The screenshot check also needs Prompt API multimodal (image) input.

## Testing

```bash
pnpm typecheck        # TypeScript strict, all packages
pnpm test             # Vitest: core, web and extension (330+ tests)
pnpm check            # typecheck + test + build
pnpm e2e              # Playwright: the judge demo path + axe accessibility on every route
```

Test counts at submission time: core about 120, web about 100, extension about 120, plus 30 Playwright end-to-end tests. The exact numbers change as tests are added.

**Core engine** ([`packages/core/test`](packages/core/test), 100+ tests):

- `pnpm --filter @scamshield/core test` runs the tests with Vitest. `test:node` runs the same tests under plain Node, with no test framework.
- `pnpm --filter @scamshield/core accuracy` prints the stage-0 confusion matrix, precision and recall, and masking recall. It **exits 1 below 90% right-direction or on any PII leak.**
- **Privacy tests** (`privacy.test.ts`) run every fixture through mocked adapters in five situations:
  - Nano unavailable;
  - Nano unavailable, but the SDK still ran on the device;
  - Nano available, with model names;
  - Nano available, without model names;
  - Nano crashes mid-call.

  They **fail if any fixture's names, numbers or accounts appear in a `runHybrid` or `runCloud` prompt**, and they also check that `runOnDevice` is only used when Nano is available. More tests prove that screenshots and practice never touch a cloud adapter, that link checks send only the domain, and that reports and family alerts contain no fixture PII.

**Web app** (`apps/web/src/**/*.test.ts`):

- `trackedAdapters.test.ts`: the tripwire refuses unmasked prompts, and on-device calls record 0 bytes.
- `checkSession.test.ts`: no PII in cloud prompts or the log, and "ask first" makes no call until you confirm.
- Other tests cover Remote Config parsing (the defaults must equal the template), the quota fallback, history, reports, the community board and family documents.

**Extension** ([`apps/extension/test`](apps/extension/test)): these run against DOM fixtures built from the WhatsApp Web and Gmail structure (`test/fixtures/whatsapp-mock.html`, `gmail-mock.html`). They cover selectors, quoted replies, de-duplication, the link guard, the closed shadow root, card copy, popup states, the welcome steps, routing, link checks, reports and family alerts. They also check that the offscreen document sends no names or numbers when Nano is unavailable.

**End to end** ([`e2e/`](e2e), Playwright):

- `demo-path.spec.ts` walks the judge demo path: landing, try box, `/check`, second opinion, history, community, Under the hood. Gemini Nano is hidden, and every cloud model call is answered with canned JSON, so no quota is used. **Every request body sent to the cloud is checked for fixture PII.**
- `a11y.spec.ts` runs axe on every route at 1280 and 390 px.

**Firestore rules:** [`scripts/rules-tests/README.md`](scripts/rules-tests/README.md) lists 99 allow and deny cases. All of them passed against the Firestore emulator with `@firebase/rules-unit-testing`, and the README explains how to rerun them.

**Real-model evaluation (dev only):** [`scripts/dev/nano-eval.mjs`](scripts/dev/nano-eval.mjs) drives a real Chrome with Gemini Nano over the DevTools protocol. It runs the fixtures through the real web adapters with every Gemini endpoint blocked, and writes `docs/eval/nano-eval-<date>.json`.

**Secret check:** `node scripts/check-no-secrets.mjs` fails if a build contains an App Check debug token or other secrets.

## Security

[`docs/SECURITY.md`](docs/SECURITY.md) covers who we defend against and how, the known weaknesses, and a secret sweep. In short:

- **App Check:** reCAPTCHA Enterprise on the hosted site, and **enforced on Firebase AI Logic**. The extension release has its own debug token, which can be revoked on its own.
- **Firestore rules:** deny by default, with exact field sets and a "looks masked" check on public text. An audit found no major issues, and all 99 emulator test cases pass.
- **Hosting:** a Content Security Policy plus `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` and `Cross-Origin-Opener-Policy`.
- **Extension:** only the `storage` and `offscreen` permissions. Host access is limited to WhatsApp Web, Gmail and the practice pages. It has no `externally_connectable`, and it escapes every string before building card HTML.
- **Model output:** prompt-injection defences. Answers must match a schema, red-flag quotes must really appear in the message, and phone numbers or links that the model invents are removed.

## Project structure

```
packages/core/          Detection engine. Pure TypeScript, zero runtime dependencies, no DOM, no Firebase
  src/heuristics.ts       Stage 0 rules (English, Roman Urdu, Urdu script)
  src/redact.ts, names.ts Masking and unmasking (CNIC, +92 phones, accounts, cards, IBAN, emails, names)
  src/router.ts           The hybrid pipeline: checkMessage, secondOpinion, escalation, calibration
  src/schema.ts, prompts.ts  JSON schemas and prompts (on-device and cloud)
  src/screenshot.ts, links.ts, practice.ts, family.ts, report.ts, community.ts
  test/                   120 invented fixtures and 100+ tests
apps/web/               React 19 + Vite web app (Firebase Hosting)
  src/lib/firebase.ts     Firebase AI Logic adapters, App Check, anonymous auth
  src/lib/remoteConfig.ts Live Remote Config
  src/pages/              /, /check, /check/explain, /history, /community, /privacy, /under-the-hood, /practice, /family
apps/extension/         Chrome MV3 extension (Vite + CRXJS)
  src/content/            WhatsApp Web and Gmail content scripts, warning card, link check
  src/background/         Service worker: routing, daily counters
  src/offscreen/          Offscreen document: Firebase AI Logic, Remote Config, reports, family alerts
  src/popup/, src/welcome/
e2e/                    Playwright demo-path and axe accessibility tests
docs/                   Plan, progress log, module docs, feature specs, design references, screenshots, eval results, SECURITY.md
firestore.rules, remoteconfig.template.json, firebase.json
scripts/                Seed reports, secret check, rules test cases, dev helpers
```

Design: Bitter and Fira Sans (self-hosted), a paper-and-ink palette, and one loud element, the verdict stamp. Green means on-device and blue means cloud, masked. The reference screens are in [`docs/design/`](docs/design).

## Built during the hackathon

Everything in this repository was built during the hackathon, Nov 28 to 30, 2026. The commit history shows each step. The first commit (`7974516`) is the starting point: the project brief, design reference screens, a first core engine and empty app skeletons, plus the Apache-2.0 license and dependency upgrades. After that:

- **Firebase setup and SDK verification:**
  - Linked the project, enabled AI Logic (Gemini Developer API), anonymous auth and Firestore in `asia-south1`.
  - Checked every `firebase/ai` API name against the 13.4.0 typings and source.
  - Found the `PREFER_ON_DEVICE` fallback behaviour and moved raw text to `ONLY_ON_DEVICE`, with the availability and `inferenceSource` guards.
- **Core engine:**
  - Grew from a few tests to 100+ tests and 120 invented fixtures in English, Roman Urdu and Urdu script.
  - Added local name detection (made stronger after QA found missed names), the 7+ digit catch-all mask, calibration against false alarms, language reconciliation, an on-device time limit with a rules fallback, and stripping of model-invented phone numbers and short codes.
  - Added the Tier 2 and 3 logic (screenshots, links, practice, family alerts, reports, community aggregation).
  - Built a real-Gemini-Nano evaluation harness: a full 120-fixture run, then a targeted re-run after the calibration fixes.
- **Web app:**
  - The shell and shared components.
  - `/check` and `/check/explain` with real hybrid inference end to end.
  - The landing page with a live try box.
  - Under the hood, Privacy, Scams this week (live Firestore, 52 example reports), History (IndexedDB), the report flow, live Remote Config, the Gemini quota fallback, Spot the scam and Family circle (with an example dashboard).
  - The on-device screenshot check.
  - "Ask before using the cloud" on by default, with residual-name warnings and **Hide it**.
  - Full larger-text mode.
- **Chrome extension:**
  - An offscreen document running Firebase AI Logic (we checked that the Prompt API is exposed there).
  - The WhatsApp Web card and the popup.
  - The welcome tab, the Gmail card, link hover checks, live Remote Config, larger text, family alerts and the report flow.
  - Release packaging (v1.0.1 zip on GitHub Releases) and hosted practice pages for trying it.
- **Security and hosting:**
  - Hardened and audited Firestore rules (99 emulator cases).
  - reCAPTCHA Enterprise App Check with AI Logic enforcement on.
  - CSP and security headers ([`docs/SECURITY.md`](docs/SECURITY.md)).
  - The hosted deploy built from a clean worktree, with a secret check.
- **Quality:**
  - Playwright end-to-end tests for the demo path, with PII checks on every cloud request.
  - axe accessibility tests on every route.
  - Lighthouse 100 for accessibility, best practices and SEO on `/` and `/check`.
  - Two independent QA rounds ([`docs/QA.md`](docs/QA.md), [`docs/QA-round2-web.md`](docs/QA-round2-web.md)) with screenshots at 1440 and 390 px. Their findings were fed back into the build.

## Known limitations

- **Real WhatsApp Web and Gmail:** the content scripts were checked against pages that copy WhatsApp Web's and Gmail's structure (the local mocks and the hosted practice pages), with real Gemini Nano, but not yet against a live logged-in WhatsApp Web or Gmail session. Their markup can change.
- **First-time Nano download:** we haven't yet tested the first Gemini Nano download in a fresh Chrome profile (the development profile already had the model).
- **Slow on a CPU-only laptop:** on-device checks take about 17 s warm and 35 s cold. The instant quick look covers the wait, but it is still slow.
- **Over-flagging:** Nano tends to flag "suspicious" messages as scams. Calibration removed the safe→scam cases in the targeted re-run, but the full set hasn't been re-run with the shipped prompt v4 (see [Accuracy and performance](#accuracy-and-performance)).
- **Urdu script uses the cloud:** the on-device session is English text, so Urdu-script messages get a masked cloud second opinion. Roman Urdu stays on-device.
- **Cloud quota:** the free tier of the Gemini Developer API has a small daily quota. Cloud model names live in Remote Config and fall back to `gemini-3.5-flash-lite` on HTTP 429, but a busy day can still use it up. On-device checks are not affected.
- **Masking:** masking is rule-based and can miss an unusual name (see [Privacy](#privacy)).
- **Family circle:** the live guardian side needs Google sign-in. The example dashboard needs none.
- **Practice:** on-device generation of practice messages may fall back to the built-in set, depending on the laptop.
- **Separate settings:** the web app and the extension keep their own settings and history. They don't sync.

## License

Copyright 2026 Shaharyar Zia

Licensed under the [Apache License, Version 2.0](LICENSE).
