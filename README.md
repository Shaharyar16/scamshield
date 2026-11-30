# ScamShield

**Know it's a scam before you reply.** ScamShield checks WhatsApp Web and Gmail messages for scams **on your own laptop** with Gemini Nano. If a message needs a deeper look, it masks names, numbers and account details on the laptop first. Only then does cloud Gemini give a second opinion.

Built for Google's **#BuildHybridAI 2026** hackathon (Web/Chrome track) with **Firebase AI Logic hybrid inference**. One Firebase project and one privacy design run on **three surfaces**: the web app, the Chrome extension, and an Android app.

- **Judges, start here:** https://scamshield-drgth.web.app/judges is a guided tour (steps 1 to 3 take 2 minutes) that works with or without Gemini Nano.
- **Hosted demo:** https://scamshield-drgth.web.app
- **Chrome extension:** [download `scamshield-extension.zip`](https://github.com/Shaharyar16/scamshield/releases/latest/download/scamshield-extension.zip) (v1.0.13), then follow [Try it](#try-it). You don't need a WhatsApp or Gmail account: it runs on a hosted [practice chat](https://scamshield-drgth.web.app/try/chat.html) and [practice inbox](https://scamshield-drgth.web.app/try/email.html).
- **Android app:** [download `scamshield-android-lite.apk`](https://github.com/Shaharyar16/scamshield/releases/latest/download/scamshield-android-lite.apk) (v1.0.13, Android 8+). It installs straight from a phone browser and checks anything you paste or share to it. The [full version](https://github.com/Shaharyar16/scamshield/releases/latest/download/scamshield-android.apk) also warns about incoming scam texts; it installs from a computer (see [Android app](#android-app)). On phones with Gemini Nano the check runs on the phone; on budget phones without Nano it masks names and numbers on the phone first, then asks cloud Gemini.
- **Demo video:** the link is on the Devpost page.

![A fake BISP prize message checked on /check. A rotated red SCAM stamp, four warning signs underlined and numbered in the message (a prize, a CNIC request, a code request, a deadline), one next step ("Delete it. A real prize or payment never asks you for a fee, a code or your CNIC by message."), and the line "Checked on this laptop in 47.4 s. Nothing was sent."](docs/screenshots/readme/check-result-scam-1280.png)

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

![Diagram of the ScamShield pipeline. Stage 0 rules on the laptop. Then a "Gemini Nano available?" check. Yes leads to ONLY_ON_DEVICE Gemini Nano on the raw text, with 0 bytes sent. If Nano doesn't answer within 90 seconds, the check falls back to the rules-only quick check. No leads to masking on the laptop, then an "ask first" gate where the user sees the exact masked text and taps "Send the masked copy", then PREFER_ON_DEVICE with masked text only. Both lead to a verdict that says where it ran. An optional stage 2 masks the text, asks first by default, calls ONLY_IN_CLOUD Gemini, and unmasks the answer locally. Around the pipeline: the web app and the Chrome extension, App Check, Remote Config, and Firestore (masked reports only).](docs/architecture.svg)

Every message goes through up to three stages. The routing lives in one pure TypeScript package, [`packages/core`](packages/core). That package has no Firebase and no DOM code. The web app and the extension plug in the model adapters.

1. **Stage 0, quick look (no AI).** [`heuristics.ts`](packages/core/src/heuristics.ts) scores the text in milliseconds. It looks for links, money requests, urgency, CNIC or code requests, "new number" claims, prize words and fees, in English, Roman Urdu and Urdu script. Ordinary chat like "ok see you at 5" stops here as **Looks safe**, with `source: "rules"` and no model call. For everything else, the quick look shows straight away while the model reads the message.
2. **Stage 1, verdict.** If Gemini Nano is available, it reads the **raw** message on the laptop.
   - **Nano too slow:** if it doesn't answer within the on-device time limit (90 s, in both the web app and the extension), the check falls back to the quick check. Nothing is sent to the cloud automatically.
   - **Nano not available:** the message is **masked on the laptop first**. By default you then see the exact masked text and tap **Send the masked copy** before anything leaves. Only that masked text goes to a hybrid model.

   The result has a verdict (scam, check first, or looks safe), a confidence, a category, up to four red flags (exact quotes that the UI underlines), one next step, and the place it ran: `on-device`, `cloud` or `rules`, plus the latency.
3. **Stage 2, second opinion (optional).** This runs when you tap **Explain in detail** on the web, or **Why is this a scam?** in the extension. Core can also suggest it when Nano's confidence is below the Remote Config `escalation_threshold`, or when the message is in Urdu script (the on-device session is English text). **By default, both the web app and the extension ask first:** you see the exact masked copy, and nothing leaves until you confirm. Only if you switch asking off (web: "Ask me before using the cloud" on `/privacy`; extension: **Never ask** in the popup's settings) does it go without the question. The text is masked, sent to cloud Gemini, and the real names and numbers are swapped back into the answer **on the laptop**.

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
| `prompt_version` | `v7` | Shows when the prompts and the config are out of step |
| `community_enabled` | `true` | Shows or hides the community board and the report buttons |
| `scam_wave_enabled` / `scam_wave_min_reports` / `scam_wave_category` | see template | Turns the scam wave banner on or off, sets its report threshold, or forces a known wave |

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
- **Installable web app (PWA):** you can install it from the browser, and `/check` works offline with the quick look.

**Tier 2: the full product**

- **Screenshot check (on `/check`):** checks a payment screenshot for signs of editing, with numbered pins on the image and an amber "Check first" stamp. *on-device only; images are never sent*
- **History (`/history`):** past checks with filters, search and "delete all". It stores masked previews only. *local (IndexedDB)*
- **Scams this week (`/community`):** a live Firestore board of masked reports: category, masked example, count, trend sparkline and where they arrive. It is seeded with 52 invented example reports, which are labelled as examples.
- **Report flow:** shows a masked preview, lets you hide any extra word, then writes to Firestore after you confirm. Security rules check the write.
- **Privacy and settings (`/privacy`):** what stays, what is sent only when needed, and what is never sent. Toggles: ask before using the cloud, use the cloud while Nano downloads, share masked reports, larger text.
- **For judges (`/judges`):** a guided tour (steps 1 to 3 take 2 minutes). It adapts to whether this browser has Gemini Nano.
- **Under the hood (`/under-the-hood`):** built for judges. It shows Nano's status, the App Check mode, live Remote Config values, and a log of every check: the furthest stage reached, the SDK mode, `inferenceSource`, latency, bytes sent and the masked payload. It also has "Try a sample" buttons.

**Tier 3: standout features**

- **Spot the scam (`/practice`):** a practice game for older relatives. Gemini Nano writes practice messages on the laptop. If it can't, a built-in set of 28 invented messages is used, and a round makes no network requests. *on-device*
- **Family circle (`/family`):** a guardian signs in with Google and links a family member's laptop with a code. When the extension on that laptop blocks a scam, a masked alert shows on the guardian's dashboard. The alert holds only the category and a masked snippet. **See an example dashboard** shows the dashboard without signing in.
- **Larger text:** a setting on `/privacy`.

### Chrome extension (Manifest V3)

The models run in an **offscreen document**, because the Prompt API isn't available in the MV3 service worker. Content scripts send each message to the service worker, which forwards it to the offscreen document.

- **WhatsApp Web warning card (Tier 1):** a MutationObserver finds new incoming messages. It selects them by role, aria and `data-*` attributes, not by obfuscated class names. A card is injected under scam and "check first" messages, inside a closed shadow root. Red flags are underlined in the chat, links in scam messages are disabled, and harmless links aren't flagged. The card has **Why is this a scam?** and **It's not a scam**; sharing a masked report is inside the expanded card. *on-device*
- **Popup (Tier 1):** messages checked today, scams caught, the on-device vs cloud split, per-site toggles, the model status, and the **Always ask** / **Never ask** setting for cloud second opinions. It has normal, empty, offline, downloading, unavailable, paused and error states.
- **Practice pages:** a [practice chat](https://scamshield-drgth.web.app/try/chat.html) and a [practice inbox](https://scamshield-drgth.web.app/try/email.html) on the hosted site. They use invented messages and copy WhatsApp Web's and Gmail's structure, so you can try the extension without either account.
- **Gmail warning card (Tier 2):** the same card, adapted to an opened email and placed above the email body. Your own messages and the inbox list are not read. *on-device*
- **Welcome tab (Tier 2):** three steps: what ScamShield does, the Gemini Nano download with real progress, and choosing sites.
- **Link check (Tier 3):** point at a link on WhatsApp Web or Gmail for an instant risk read of the **domain only**. Risky links get a click guard. *local rules, plus an on-device read*
- **Family alerts and larger text (Tier 3):** you join a family circle from the welcome tab or the popup, and only masked alerts are sent. Larger text applies to the popup, the welcome tab and the in-page cards.

### Made for the people who get these scams

- **Urdu (اردو) mode on all three surfaces:**
  - a clear English | اردو switch, with right-to-left layout and the bundled Noto Nastaliq Urdu font;
  - every screen, warning card and Android notification is translated;
  - the fixed verdicts, next steps and warning signs come from one shared set of texts, so the web app, the extension and the Android app say the same thing;
  - the model's own words are shown as returned.
- **Read this to me:** every verdict in the web app, the extension and the Android app can be read aloud in English or Urdu (Web Speech API on the web, Android TextToSpeech on the phone).
  - It reads the verdict, the one next step and the numbered warning signs in plain sentences.
  - Names and numbers are never read out as placeholders.
  - When a browser only has an online voice, the text is masked first.
  - When no Urdu voice is installed, the app says so calmly and offers to read it in English.
- **Ask family before you pay:** every Scam or Check first verdict has a button that shares a short summary with a relative. On phones it opens the share sheet; on a laptop it copies the summary and opens WhatsApp's share link; in the extension it copies it.
  - The summary is masked on the device: names and numbers are hidden, and links become "[link]" so nobody taps the scam link.
  - It is never the raw message. It goes only where you send it.
- **Scam waves ("Going around this week"):** a quiet banner on the web Check page, the extension popup and the Android home screen.
  - It names the kind of scam most people reported this week, computed from the masked community reports.
  - Remote Config switches it on or off (`scam_wave_enabled`), sets the threshold (`scam_wave_min_reports`) or forces a known wave (`scam_wave_category`), without a release.
  - It is in-app only, with no push: push would need a paid server.
- **Scams from unknown numbers, before you open the chat:** on WhatsApp Web, an unread chat whose preview looks like a scam gets a small "Looks like a scam" marker in the chat list.
  - It is checked on the laptop only, and never sent to the cloud.
  - If WhatsApp's layout isn't recognised, it does nothing and the popup says so.
- **Learned check (evaluation only):** a small spam model (hashed TF-IDF + logistic regression, 286 KB) built from a public spam dataset (UCI SMS Spam Collection, CC BY 4.0) plus invented Pakistani examples.
  - It runs on the device and is shown on Under the hood.
  - It did not beat the rules on our Pakistani test sets, so it never changes a verdict. See [docs/eval/LEARNED.md](docs/eval/LEARNED.md).

### Android app

Kotlin and Jetpack Compose. It uses the same Firebase project, the same Firebase AI Logic hybrid API (`firebase-ai` + `firebase-ai-ondevice`) and the same privacy rule.

**The detection core is a Kotlin port of `packages/core`.** It covers the rules, masking, prompts, the router, and the report, family and screenshot builders. A **parity test** runs all 120 fixtures through both versions and requires identical results. A **privacy tripwire** fails if any fixture's personal data reaches a cloud call, Firestore or the local history.

- **Hybrid on a phone:**
  - On phones with Gemini Nano (Pixel 9 and later, Galaxy S25 and similar), raw text goes only to `InferenceMode.ONLY_ON_DEVICE`, with the same availability and `inferenceSource` guards as the web app.
  - On the budget phones most people use, Nano isn't available. The app masks names and numbers **on the phone**, shows the exact masked text, and only then uses `PREFER_ON_DEVICE`, which falls back to the cloud.
- **Scam text warnings:** incoming SMS get the instant rules check, with no model and no network. A scam raises a private notification ("This looks like a fake prize message"), and tapping it opens the full check.
- **Message notifications (optional, off by default):** the same check for WhatsApp, Telegram, Signal and other messaging notifications. It is explained before Android's Notification access screen.
- **Share to ScamShield:** share text, or a payment screenshot.
  - With Nano, the screenshot is checked on the phone as one image.
  - Without Nano, the words are read on the phone with ML Kit text recognition and checked as masked text. The picture is never sent.
- **Try it with a sample scam:** an invented message goes through the same steps as a real SMS and raises the real warning, labelled "Sample message". This is for anyone without a second phone.
- **Also in the app:**
  - History, which stays on the phone and stores masked text only;
  - Privacy settings: ask before cloud, text and notification checks, larger text;
  - Scams this week, and masked reports;
  - Family alerts (masked, under the same Firestore rules);
  - Remote Config;
  - **Under the hood**, which shows each check's adapter, mode, `inferenceSource`, time and masked payload;
  - first-run onboarding.

| Second opinion, masked side by side | Extension card (practice inbox) |
|---|---|
| ![The explain page. Left: the original family-emergency message with the name, phone number and account highlighted as "stayed on your laptop". Below it, the same text as sent to Gemini, with Person 1, Phone 1 and Account 1 chips. Right: Gemini's answer "This is a family emergency scam", four steps, and generic "Report it" rows, with the real values swapped back in on the laptop.](docs/screenshots/readme/explain-result-1280.png) | ![The practice inbox with an invented "Parcel held at customs" email. Above the email body, a ScamShield card: a red SCAM stamp, "Fake delivery fee", one next step, the buttons "Why is this a scam?" and "It's not a scam", and the tag "Checked on this laptop". The email's link is struck through.](docs/screenshots/readme/ext-email-card-1280.png) |

| Under the hood | Scams this week |
|---|---|
| ![The Under the hood page: Gemini Nano ready, App Check with reCAPTCHA Enterprise, Remote Config with its live keys (prompt_version v7, both cloud models gemini-3.5-flash-lite), the hybrid routing steps, and the log of recent checks.](docs/screenshots/readme/under-the-hood-1280.png) | ![The community board: masked example reports by category, with counts, trends and where they arrive.](docs/screenshots/readme/community-1280.png) |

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
  - **Extension:** **Always ask** is the default. **Why is this a scam?** first shows the masked copy inside the card, and nothing leaves until you tap **Send the masked copy**. With **Never ask** (popup settings), the card says under the button that it sends a masked copy to the cloud.
- **While a check is open, its text is kept in `sessionStorage` (this tab only),** so going back keeps your result. Under the hood and History store masked previews only. The Under the hood log belongs to the browser tab, so open it in the same tab you checked in.

## Accuracy and performance

All test messages are invented, and every number in them uses a `0000` block. **The rules were tuned on the same fixtures they are measured on, so real-world accuracy will be lower.**

**Fixtures:** 120 labelled messages: 54 scam, 15 suspicious, 51 safe. By language: 63 English, 33 Roman Urdu, 24 Urdu script. They cover every scam category above, plus tricky safe ones (genuine OTP notices, cash-on-delivery, family debts, Eid and mehndi invites).

**Stage 0, rules only** (`pnpm --filter @scamshield/core accuracy`):

| Measure | Result |
|---|---|
| Right direction (scams and suspicious flagged, safe not called a scam) | 115/120 (95.8%) |
| Exact label | 106/120 (88.3%); 7 scams read as "suspicious" |
| Safe called a scam | 0 |
| PII masking recall without the model | 60/60 labelled names and numbers masked |

Stage-0 confusion matrix (rows are the real label, columns the rules' verdict):

| | Scam | Suspicious | Safe |
|---|---|---|---|
| Scam | 47 | 7 | 0 |
| Suspicious | 2 | 8 | 5 |
| Safe | 0 | 0 | 51 |

**Why five "suspicious" fixtures now read safe (v1.0.13).** On a real WhatsApp group chat, "Sir ka abhi reply aya come at 2" got "Check first" for the word "abhi". Since v1.0.13 weak signs (urgency, bank or app names, "verify", a bare "OTP" or "PIN" mention, "contact us at a number", a plain link) can never make a warning on their own or together, from the rules or from the model. "Check first" needs a real risk sign: a money, fee, code, CNIC or details ask, a prize claim aimed at you, a blocking threat, a scam-looking link, a new number, a job fee or an investment pitch. The five fixtures that lost their warning are openers with no ask yet (a bank "unusual sign-in" alert, "I saw your profile, want to be friends", "main bank se bol raha hoon, details confirm karni hain"). Before v1.0.13 the rules scored 120/120 right direction and 113/120 exact.

**Red team** (421 invented messages written like real chats: 171 scams, 250 safe, of which 150 are Pakistani group / family / university chats in Roman Urdu, English and Urdu script added in v1.0.13):

| Rules only | Before v1.0.13 | v1.0.13 |
|---|---|---|
| Scams at least "Check first" | 171/171 | **171/171** (79 "Scam") |
| Safe called a scam | 1 | **0** |
| Safe at "Check first" | 58 (48 of the 150 new chats) | **8** (each has a real risk sign, e.g. a family member asking for fee money) |
| The 150 new chats flagged | 49 | **0** |

**Real Gemini Nano through Firebase AI Logic** (measured before the v1.0.13 weak-sign rule, which can only turn warnings into "safe"; `ONLY_ON_DEVICE`, shipped prompt v7, every cloud endpoint blocked and counted: 0 cloud attempts; [`scripts/dev/nano-eval.mjs`](scripts/dev/nano-eval.mjs); results in [`docs/eval/`](docs/eval)). The test laptop is CPU-only: 6 cores, 15.4 GB RAM, no usable GPU.

| Measure | Prompt v7 (shipped), all 120 fixtures | First run, prompt v3 |
|---|---|---|
| Right direction | **120/120 (100%)** | 114/120 (95.0%) |
| Exact label | 110/120 (91.7%) | 93/120 (77.5%) |
| Safe called a scam | **0** | 5 |
| Category right (scam and suspicious) | 45/54 (83.3%) | 44/54 (81.5%) |
| Answered on-device / by the rules | 110 / 10 | 110 / 10 |
| On-device latency, median / p90 | 13.3 s / 25.5 s | 16.6 s / 41.7 s |

Confusion matrix for v7 (rows are the true label): scam 54/0/0, suspicious 7/8/0, safe 0/3/48 (scam / check first / safe). Calibration adjusted 16 verdicts. Core calibrates the model's verdict against the stage-0 evidence:
- a message that only reports money that already moved is not a scam;
- a genuine "never share this code" notice is at most "check first";
- a "scam" needs a real ask (money, a code, an ID, a fee, a link) or it becomes "check first";
- the one upgrade: a fee, money, PIN or CNIC ask together with a scam-looking link stays "scam".

The 10 misses: seven "suspicious" fixtures called scam (each has hard evidence such as a short link, a CNIC ask or money to a number) and three genuine "never share your code" notices kept at "check first". The rules and the calibration were tuned on these same fixtures, and Nano's answers vary from run to run, so expect lower numbers on real messages.

**Latency.** Gemini Nano's answer is streamed through Firebase AI Logic (`generateContentStream`, `ONLY_ON_DEVICE`). Verdict, confidence and category are the first fields it writes, so the stamp appears while Nano is still writing the red flags and advice, and it never changes when they arrive (same answer, same calibration). Messages whose verdict no model could change (only "I paid you back"-style reassurance or a harmless link) skip Nano. Real-Nano eval, all 120 fixtures, CPU-only test laptop ([`docs/eval/phase8-speed.md`](docs/eval/phase8-speed.md)):

| On-device check, median / p90 | Before (one blocking call) | Now (streamed) |
|---|---|---|
| Verdict on screen | 13.3 s / 25.5 s | **6.1 s / 8.3 s** |
| Red flags and advice | 13.3 s / 25.5 s | 12.3 s / 27.3 s |
| Answered without Nano (rules) | 10 of 120 | 19 of 120 |

Same prompt (v7): 119/120 right direction, 106/120 exact, 0 safe messages called a scam (the earlier run: 120/120, 110/120, 0; re-running the changed fixtures through the old call shows the same spread, so it's Nano's run-to-run variance). The quick look is instant either way. The first check after a browser restart is the slowest, and a GPU is faster. Measured on our CPU-only test laptop:

| Path | Time | Notes |
|---|---|---|
| On-device text check | verdict in ~5 to 9 s, details by ~10 to 30 s | The quick look shows instantly. **Stop waiting and keep the quick check** is there until Nano's verdict arrives, and after 90 s the check falls back to the quick check by itself |
| On-device screenshot check | about 24 s | Images never leave the laptop |
| Stage 0 | milliseconds | Ordinary chat stops here |
| Masked cloud verdict (`gemini-3.5-flash-lite`) | about 2 to 3 s | Only after you confirm the masked copy |
| Second opinion (`gemini-3.5-flash-lite`) | a few seconds | Only after you confirm the masked copy |

We had no GPU laptop to measure, so we don't quote a GPU number.

**Lighthouse** (hosted site, desktop and mobile): Accessibility 100, Best practices 100, SEO 100 on both `/` and `/check`. Performance was measured separately with DevTools traces; see [`docs/QA-round2-web.md`](docs/QA-round2-web.md).

## Try it

**Start with the guided tour (steps 1 to 3 take 2 minutes): https://scamshield-drgth.web.app/judges.** It works with or without Gemini Nano. Use desktop Chrome 139 or newer.

### Web app, step by step

Open https://scamshield-drgth.web.app/check. The chip in the top bar says whether this browser has Gemini Nano. Tapping an example (**BISP prize**, **Family emergency**…) checks it straight away; there's nothing else to press.

**With Gemini Nano** ("Gemini Nano ready"):

1. Tap **Family emergency**. The quick look shows at once, and Nano's verdict follows in a few seconds (about 6 s median on our test laptop): "Checked on this laptop", 0 bytes sent.
2. Tap **Explain in detail**, read the masked copy, then tap **Send it and explain**.

**Without Gemini Nano** (most browsers; the chip says "not on this laptop" or "downloading"):

1. Tap **Family emergency**. You get an instant quick check, and nothing has been sent yet.
2. Tap **Check with Gemini in the cloud (masked)**, read the masked copy, then tap **Send the masked copy**. The verdict is tagged "Cloud, masked".
3. Tap **Explain in detail**, then **Send it and explain**.

Both paths end on the side-by-side page: yellow values stayed on the laptop, and blue placeholders are all Gemini saw. Then open **Under the hood** (footer, same tab) to see each call's mode, `inferenceSource`, time and masked payload.

### Chrome extension

1. Download [`scamshield-extension.zip`](https://github.com/Shaharyar16/scamshield/releases/latest/download/scamshield-extension.zip) from the latest [GitHub Release](https://github.com/Shaharyar16/scamshield/releases) (v1.0.13) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the unzipped folder (the one that contains `manifest.json`).
4. The welcome tab opens. Follow its three steps. Step 2 starts the Gemini Nano download if Chrome doesn't have it yet.
5. **Practice chat (invented messages, not WhatsApp):** open https://scamshield-drgth.web.app/try/chat.html and use its buttons to make a message arrive. A scam gets a card under the message. In the **practice inbox** (https://scamshield-drgth.web.app/try/email.html, invented emails, not Gmail), open an email: the card sits above the email body. Ordinary messages get no card.
6. **On the real sites (optional):** open WhatsApp Web or Gmail and have someone send you one of the examples. Gmail skips messages you sent yourself, so send test emails from a different address.

If the popup says nothing has been checked yet, open the practice chat. It needs no account.

The extension's cloud features (second opinions, reports, family alerts) use an App Check debug token that is registered for the release build. If a build has no token, the extension still checks everything on the laptop, and cloud second opinions are switched off.

### Android app

1. On an Android phone or emulator (Android 8 or newer), download [`scamshield-android-lite.apk`](https://github.com/Shaharyar16/scamshield/releases/latest/download/scamshield-android-lite.apk) from the latest release and allow the install. It is signed for sideloading, not the Play Store.

   **Two Android builds.**
   - **Lite** (`scamshield-android-lite.apk`) installs straight from the browser.
   - **Full** (`scamshield-android.apk`) adds warnings for incoming texts and message notifications. Because it asks for SMS and notification access, Google Play Protect's enhanced fraud protection may block a browser install in some countries. Install it with `adb install scamshield-android.apk` from a computer, or use an emulator. A Play Store release would go through the store's review for these permissions.

2. Follow the short first-run steps. You can allow scam text warnings now or later in **Privacy**.
3. Paste a message into **Check**, or share text or a screenshot to ScamShield from any app. Without Gemini Nano, read the masked copy and tap **Send the masked copy**.
4. No second phone? Tap **Try it with a sample scam**. On an emulator you can also send a real test SMS: `adb emu sms send 03000000318 "BISP: Your payment of Rs 25,000 is approved. Pay a Rs 500 fee today. Reply with your CNIC."`
5. Open **More**, then **Under the hood**, to see where each check ran.

Build it yourself: see [docs/modules/android.md](docs/modules/android.md). It covers JDK 21, the Android SDK, `google-services.json`, and the App Check debug token.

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
pnpm test             # Vitest: core, web and extension (430+ tests)
pnpm check            # typecheck + test + build
pnpm e2e              # Playwright: the judge demo path + axe accessibility on every route
```

Test counts at submission time: core 258, web 162, extension 286, plus 67 Playwright end-to-end tests. Android has 65 tests in `:core` and about 199 JVM tests in the app, plus parity goldens (120 fixtures and 421 red-team messages).

**Core engine** ([`packages/core/test`](packages/core/test), 248 tests):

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
- **Extension:** only the `storage`, `offscreen` and `notifications` permissions (`notifications` is for a background scam alert with fixed text and no message content, and it has an off switch). Host access is limited to WhatsApp Web, Gmail and the practice pages. It has no `externally_connectable`, and it escapes every string before building card HTML.
- **Model output:** prompt-injection defences. Answers must match a schema, red-flag quotes must really appear in the message, and phone numbers or links that the model invents are removed.

## Project structure

```
packages/core/          Detection engine. Pure TypeScript, zero runtime dependencies, no DOM, no Firebase
  src/heuristics.ts       Stage 0 rules (English, Roman Urdu, Urdu script)
  src/redact.ts, names.ts Masking and unmasking (CNIC, +92 phones, accounts, cards, IBAN, emails, names)
  src/router.ts           The hybrid pipeline: checkMessage, secondOpinion, escalation, calibration
  src/schema.ts, prompts.ts  JSON schemas and prompts (on-device and cloud)
  src/screenshot.ts, links.ts, practice.ts, family.ts, report.ts, community.ts
  test/                   120 invented fixtures and 248 tests
apps/web/               React 19 + Vite web app (Firebase Hosting)
  src/lib/firebase.ts     Firebase AI Logic adapters, App Check, anonymous auth
  src/lib/remoteConfig.ts Live Remote Config
  src/pages/              /, /check, /check/explain, /history, /community, /privacy, /under-the-hood, /practice, /family
apps/extension/         Chrome MV3 extension (Vite + CRXJS)
  src/content/            WhatsApp Web and Gmail content scripts, warning card, link check
  src/background/         Service worker: routing, daily counters
  src/offscreen/          Offscreen document: Firebase AI Logic, Remote Config, reports, family alerts
  src/popup/, src/welcome/
apps/android/           Android app (Kotlin, Jetpack Compose, Gradle KTS)
  core/                   Pure Kotlin port of packages/core, with parity goldens generated from the TypeScript
  app/                    Firebase AI Logic hybrid adapters, SMS and notification checks, share, screenshots, history, onboarding
  tools/                  Parity golden generators (node) and check-parity.mjs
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
  - Grew from a few tests to 248 tests and 120 invented fixtures in English, Roman Urdu and Urdu script.
  - Added local name detection (made stronger after QA found missed names), the 7+ digit catch-all mask, calibration against false alarms, language reconciliation, an on-device time limit with a rules fallback, and stripping of model-invented phone numbers and short codes.
  - Added the Tier 2 and 3 logic (screenshots, links, practice, family alerts, reports, community aggregation).
  - Built a real-Gemini-Nano evaluation harness: a full 120-fixture run, then a targeted re-run after the calibration fixes.
- **Web app:**
  - The shell and shared components.
  - `/check` and `/check/explain` with real hybrid inference end to end.
  - The landing page with a live try box, and the `/judges` guided tour.
  - Under the hood, Privacy, Scams this week (live Firestore, 52 example reports), History (IndexedDB), the report flow, live Remote Config, the Gemini quota fallback, Spot the scam and Family circle (with an example dashboard).
  - The on-device screenshot check.
  - "Ask before using the cloud" on by default (web and extension), with residual-name warnings and **Hide it**.
  - Full larger-text mode.
- **Chrome extension:**
  - An offscreen document running Firebase AI Logic (we checked that the Prompt API is exposed there).
  - The WhatsApp Web card and the popup.
  - The welcome tab, the Gmail card, link hover checks, live Remote Config, larger text, family alerts and the report flow.
  - Release packaging (v1.0.13 zip on GitHub Releases) and hosted practice pages for trying it.
  - **Days 2 and 3, the rest of the product:**
    - Android app, full and lite (Kotlin and Compose), with the same masking rules and parity tests against core.
    - Urdu mode on the web app, the extension and Android, with right-to-left layout.
    - Read this to me: every verdict can be read aloud.
    - Ask family before you pay: a masked summary shared in one tap.
    - Scam waves: a "Going around this week" banner, controlled by Remote Config.
    - WhatsApp chat-list markers for unread chats that look like scams.
    - The learned check, for evaluation only; it never changes a verdict ([`docs/eval/LEARNED.md`](docs/eval/LEARNED.md)).
    - The installable web app (PWA), with `/check` working offline.
- **Security and hosting:**
  - Hardened and audited Firestore rules (99 emulator cases).
  - reCAPTCHA Enterprise App Check with AI Logic enforcement on.
  - CSP and security headers ([`docs/SECURITY.md`](docs/SECURITY.md)).
  - The hosted deploy built from a clean worktree, with a secret check.
- **Quality:**
  - Playwright end-to-end tests for the demo path, with PII checks on every cloud request.
  - axe accessibility tests on every route.
  - Lighthouse 100 for accessibility, best practices and SEO on `/` and `/check`.
  - Ten independent QA rounds ([`docs/QA.md`](docs/QA.md), [`docs/QA-round2-web.md`](docs/QA-round2-web.md)) with screenshots at desktop and phone widths. Their findings were fed back into the build.

## Known limitations

- **Browser:** tested in Google Chrome. Brave may block extension notifications and Firestore (Shields), and any ad blocker can stop the Scams this week board and the family circle from loading (checks still work).
- **Real WhatsApp Web and Gmail:** the WhatsApp content script has been tried on a live WhatsApp Web session (group chat, Brave) as well as the mocks and the hosted practice pages; Gmail only against the mock and the practice inbox. Their markup can change.
- **First-time Nano download:** we haven't yet tested the first Gemini Nano download in a fresh Chrome profile (the development profile already had the model).
- **Slow without a strong GPU:** on our CPU-only laptop the verdict appears at a median of 6.1 s (p90 8.3 s), and the red flags and advice take about 12 s (p90 27 s). The instant quick look and **Stop waiting and keep the quick check** cover the wait.
- **Over-flagging:** a real group-chat message ("Sir ka abhi reply aya come at 2") got "Check first" for the word "abhi". Fixed in v1.0.13: urgency, bank or app words, a bare "OTP" mention and similar weak signs can never make a warning on their own; "Check first" needs a real risk sign (a money, code or CNIC ask, a prize claim, a blocking threat, a scam-looking link, a new number, a job fee or an investment pitch). Nano also tends to flag "suspicious" messages as scams. Calibration removed the safe→scam cases in the targeted re-run. The full set has been re-run with the shipped prompt v7 (see [Accuracy and performance](#accuracy-and-performance)).
- **Urdu script uses the cloud:** the on-device session is English text, so Urdu-script messages get a masked cloud second opinion. Roman Urdu stays on-device.
- **Cloud quota:** the free tier of the Gemini Developer API has a small daily quota. Cloud model names live in Remote Config and fall back to `gemini-3.5-flash-lite` on HTTP 429, but a busy day can still use it up. On-device checks are not affected.
- **Masking:** masking is rule-based and can miss an unusual name (see [Privacy](#privacy)).
- **Family circle:** the live guardian side needs Google sign-in. The example dashboard needs none.
- **Practice:** on-device generation of practice messages may fall back to the built-in set, depending on the laptop.
- **Separate settings:** the web app and the extension keep their own settings and history. They don't sync.

## License

Copyright 2026 Shaharyar Zia

Licensed under the [Apache License, Version 2.0](LICENSE).
