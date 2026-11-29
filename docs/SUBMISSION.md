# Submission material

Draft text for Devpost, the 3-minute video script, and testing instructions for judges.
Before submitting, check every number here against `README.md` and `docs/modules/core.md`. Don't add claims that aren't in those files.

- **Hosted demo:** https://scamshield-drgth.web.app
- **Repository:** https://github.com/Shaharyar16/scamshield (Apache-2.0)
- **Track:** Web/Chrome (a web app and a Chrome extension, one codebase)

---

## 1. Devpost text

### Title

ScamShield

### Tagline

Know it's a scam before you reply. Gemini Nano checks your chats on your laptop, and the cloud only ever sees masked text.

### Inspiration

In Pakistan, the same scams arrive on WhatsApp every week:

- "Mubarak ho! You've won Rs 50,000 in the BISP draw. Send your CNIC and the code we just sent you."
- "Your wallet account will be blocked in 2 hours."
- "Ammi, it's me. My phone fell in water, this is my new number. Send money urgently, don't call."

The people who fall for them are often our parents and grandparents. They are not careless. The messages are written to make them panic.

The obvious fix, a cloud AI that reads every incoming message, asks people to hand their private family chats to a server. We wanted a checker you could install on Ammi's laptop with a clear conscience. Chrome now ships Gemini Nano, and Firebase AI Logic can route between Nano and cloud Gemini from one SDK. Together they made that possible: the private part happens on the device, and the cloud is a masked second opinion.

### What it does

ScamShield is a web app and a Chrome extension.

- **On WhatsApp Web and Gmail,** the extension reads each new incoming message **on the laptop** with Gemini Nano. It puts a calm warning card under scams: a "SCAM" or "Check first" stamp, the suspicious words underlined in the chat, the scam's links disabled, and one plain next step. Ordinary messages get no card.
- **On the web app,** you paste a message (or a payment screenshot) and get the same verdict:
  - a stamp, a confidence meter, numbered red flags and one next step;
  - a tag that says exactly where the check ran: **Checked on this laptop** (green) or **Cloud, masked** (blue), with the time it took and the bytes sent.
- **Explain in detail** gets a second opinion from cloud Gemini.
  - Before anything leaves, the laptop masks names, phone numbers, CNIC, account and card numbers.
  - By default you see the exact masked copy first. Words that might be names the masker missed are flagged with a **Hide it** button, and nothing is sent until you tap **Send**.
  - The page then shows "Stayed on your laptop" next to "Sent to Gemini", so you can see what the cloud saw (`[PERSON_1]`, `[PHONE_1]`).
  - The real names are put back into the answer on the laptop.
- **Screenshots never leave the laptop.** The payment-screenshot check runs only on Gemini Nano, because images can't be masked.
- **Under the hood** is a page for the curious (and for judges). It logs every check:
  - which stage it reached;
  - the Firebase AI Logic inference mode;
  - the SDK's reported `inferenceSource`;
  - latency, bytes sent and the exact masked payload;
  - live Remote Config values.
- **Also included:**
  - local-only History;
  - a community board, "Scams this week", built from masked reports people choose to share;
  - a privacy page with real switches;
  - "Spot the scam", a practice game for older relatives with messages written on-device;
  - a Family circle that alerts a guardian with only a category and a masked snippet (with an example dashboard you can open without signing in);
  - link checks on hover;
  - larger text.

### How we built it

**One engine, two apps.** `packages/core` is pure TypeScript with zero runtime dependencies. It holds the rules, masking, prompts, schemas and the hybrid router. The React web app and the MV3 extension plug in Firebase AI Logic adapters. In the extension, the models run in an offscreen document, because the Prompt API isn't available in the service worker. We checked that the Prompt API is exposed in the offscreen document.

**Hybrid inference, with a hard privacy rule.** The rule: *no unmasked text may ever reach a code path that can run in the cloud.* Firebase AI Logic gives us four inference modes, and we use three of them, each for one kind of text:

| Stage | Firebase AI Logic | Input |
|---|---|---|
| 0. Quick look | (none: rules in plain code) | Raw, stays local |
| 1. Verdict, Nano available | `InferenceMode.ONLY_ON_DEVICE` | Raw text, 0 bytes sent |
| 1. Verdict, Nano not available | `InferenceMode.PREFER_ON_DEVICE` | Masked text only, sent after you see it and confirm (default) |
| 2. Second opinion | `InferenceMode.ONLY_IN_CLOUD` | Masked text only |

We read the `@firebase/ai` source before choosing these modes. We found that `PREFER_ON_DEVICE` silently goes to the cloud when the SDK's own availability check fails. We also found that if `LanguageModel` is missing when a model is created, even `ONLY_ON_DEVICE` requests go to the cloud. So raw text only goes through `ONLY_ON_DEVICE`, and that path has three guards:

- it re-checks `LanguageModel.availability()` with the SDK's exact options right before every call;
- it throws away any response whose `response.inferenceSource` isn't `on_device`;
- it has a time limit, after which a stalled Nano falls back to the rules-only quick check. It never silently falls back to the cloud.

Anything that can reach the cloud is masked on the laptop and passes a `containsPii` guard first. A unit test fails if any fixture's names or numbers ever appear in a hybrid or cloud prompt.

**Other Firebase pieces:**

- **Structured output on both sides from one schema:** `responseConstraint` on the device, `responseJsonSchema` in the cloud.
- **`inferenceSource`** drives the green and blue tags, so the UI never guesses where a check ran.
- **Remote Config** controls the escalation threshold, the cloud kill switch, the cloud model names, extra scam keywords and the community board. The web app listens in real time.
- **App Check** uses reCAPTCHA Enterprise on the hosted site, with enforcement on for AI Logic. The extension uses a registered debug token.
- **Firestore** stores only masked reports. The security rules check the exact field set and reject text with long digit runs or email addresses (99 emulator test cases).
- **Anonymous Auth** is used for reports, **Google sign-in** for Family circle, and **Firebase Hosting** for the demo.

**Testing and measurement.**

- **Fixtures:** 120 invented, labelled messages in English, Roman Urdu and Urdu script.
- **Automated tests:** 100+ core tests and 330+ unit tests across core, web and extension. Playwright end-to-end tests walk the judge demo path and check every cloud request body for fixture PII. axe accessibility tests cover every route.
- **Real Gemini Nano:** a harness drives real Chrome to run the fixtures through Gemini Nano, with every cloud endpoint blocked. These runs used prompt v3; the shipped prompt is v4.
  - On a CPU-only laptop, Nano got the direction right on 114 of 120 messages (95.0%), with a median of 16.6 s on-device.
  - After we added calibration, a re-run of the 26 messages it had got wrong removed every case of a safe message called a scam (5 to 0).
- **Lighthouse:** 100 for accessibility, best practices and SEO on the landing page and `/check`.

### Challenges we ran into

- **Nano on a CPU-only laptop is slow.** We measured 35 s cold and about 17 s warm, and the SDK opens a new session per call. Instead of hiding this, we show the instant stage-0 quick look while Nano reads, with an honest "Reading it on this laptop… 12 s" line. We also warm the model up when the message box gets focus, and keep the prompt short.
- **Small models over-flag.** "Can you call me when you're free? Need to discuss the plan for Eid." came back as "Check first", and genuine messages like "paid you back" or "your card was used for Rs 1,250" came back as scam. We added a calibration step that checks the model's verdict against the stage-0 evidence and never moves a verdict up:
  - a message that only reports money that already moved is not a scam;
  - a genuine "never share this code" notice is at most "check first";
  - a "scam" needs a real ask (money, a code, an ID, a fee or a link).
- **Masking without a model.** When Nano isn't available, nothing on the laptop can find names for us. We built a local name detector that uses greetings, sign-offs, kinship words ("Ammi", "bhai"), self-introductions and name lists in Latin and Urdu script, plus a catch-all for any run of 7 or more digits. Our own QA found names it missed, and we kept extending it. Because a rule-based masker can still miss an unusual name, we made "ask before using the cloud" the default. The confirm dialog flags capitalised words that might be names, each with a **Hide it** button, and the copy says "names we find are masked".
- **The free-tier cloud quota.** Testing used up the daily limit of one model. We moved the cloud model names into Remote Config, added a one-step fallback to `gemini-3.5-flash-lite` on HTTP 429, and wrote an honest "busy" state.
- **App Check on a public site** without leaking a debug token. Vite inlines `.env.local` into production builds. We moved the hosted site to reCAPTCHA Enterprise and added a secret check that blocks any deploy containing the token.

### Accomplishments that we're proud of

- The privacy rule is enforced in code and in tests, not just promised in copy. The UI shows the exact bytes that left the laptop: "0 bytes" for on-device checks. By default, nothing goes to the cloud until you have seen the masked copy.
- Every verdict says where it was checked, and the label comes from the SDK's own `inferenceSource`.
- It works in English, Roman Urdu and Urdu script, for the messages people in Pakistan actually get.
- It is a finished product, not a prototype: every screen has designed empty, loading, offline and error states, and the design was made for worried parents.

### What we learned

- With Firebase AI Logic, hybrid inference takes one SDK and a mode switch. The interesting work is deciding **which text may go to which mode**.
- Read the SDK source: fallback behaviour matters for privacy.
- On-device models change the UX. Latency needs a designed answer: show something instantly, then upgrade it.

### What's next

- Check the selectors against live WhatsApp Web and Gmail sessions, then publish to the Chrome Web Store.
- Measure on GPU laptops, and stream on-device output to cut the perceived wait.
- Add Urdu-script support on the device as Chrome's on-device languages expand.
- Use a small on-device model for name detection, so masking doesn't depend on rules.
- Sync settings and history between the web app and the extension, on the device only.

### Built with

Firebase AI Logic (`firebase/ai`, hybrid inference), Gemini Nano (Chrome Prompt API), Gemini Developer API (`gemini-3.5-flash-lite`, `gemini-3.5-flash`), Firebase App Check (reCAPTCHA Enterprise), Firebase Authentication, Cloud Firestore, Firebase Remote Config, Firebase Hosting, Chrome Extensions Manifest V3 (offscreen documents), TypeScript, React 19, Vite, CRXJS, Vitest, Playwright, axe-core, pnpm workspaces, IndexedDB.

---

## 2. Video script (3:00)

**Setup before recording:**

- A laptop with Gemini Nano already **available** (warm it up with one check first).
- Chrome with the extension loaded.
- WhatsApp Web logged in on the laptop, and a second phone to send invented scam messages. Use only `0000`-block numbers and made-up names.
- Firestore cleared of test families.
- Under the hood log cleared.
- The Remote Config console open in another tab.

On this CPU-only laptop, an on-device check takes 15 to 20 s. **Cut the wait in editing, and show an on-screen caption "Sped up. Real time: 18 s".** Don't hide the real number.

| Time | Shot | Voiceover (plain, calm) | On screen |
|---|---|---|---|
| 0:00–0:12 | Close-up of the phone: a WhatsApp message arrives. "Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai…" | "My mother gets messages like this every week. A prize, a blocked account, a son on a new number who needs money right now." | Caption: invented example |
| 0:12–0:25 | Landing page `/`: hero with the stamped example, then scroll through the three steps | "ScamShield checks them on your own laptop with Gemini Nano. Only when it needs a second opinion does it ask Gemini in the cloud, and only after names and numbers are masked." | |
| 0:25–0:55 | `/check`: tap **BISP prize**, then **Check this message**. The quick look appears instantly, then "Reading it on this laptop…", then the SCAM stamp lands | "The quick look is instant. Then Gemini Nano reads the whole message, here on the laptop. Scam. Every warning sign is underlined and numbered, and it ends with one thing to do." | Zoom on the green tag **Checked on this laptop** and the **0 bytes** stat. Caption: "Firebase AI Logic, InferenceMode.ONLY_ON_DEVICE" |
| 0:55–1:25 | `/check`: tap **Family emergency**, check it, then **Explain in detail**. The confirm dialog shows the masked copy; tap **Send it and explain**. Then the `/check/explain` side-by-side view | "For a deeper look, ScamShield can ask Gemini in the cloud. First it shows you exactly what it would send. Bilal becomes Person 1. The phone number becomes Phone 1. The account becomes Account 1. Only when you say yes does it go. The answer comes back, and the real names are put back in on the laptop." | Highlight the "Stayed on your laptop" (yellow) vs "Sent to Gemini" (blue chips) boxes. Caption: "ONLY_IN_CLOUD, masked text only" |
| 1:25–2:00 | WhatsApp Web on the laptop. The second phone sends the BISP message, and a few seconds later (cut) the card appears under it. Hover the struck-through link, click it: nothing opens. Tap **Why is this a scam?** Then send an ordinary "Khana kha liya?": no card | "Most people won't paste messages into a website, so the Chrome extension does it for them on WhatsApp Web and Gmail. The scam gets a card and its link is switched off. Ordinary messages are left alone." | Caption: "Chrome extension. Gemini Nano in an offscreen document" |
| 2:00–2:10 | Extension popup: messages checked today, scams caught, the on-device vs cloud split bar | "The popup shows what was checked today, and how much of it never left the laptop." | |
| 2:10–2:30 | `/under-the-hood`: the status cards (Gemini Nano ready, App Check reCAPTCHA Enterprise, Remote Config). Expand a log row: quick look, then verdict, with `ONLY_ON_DEVICE`, `on_device`, 0 bytes. Expand the second-opinion row: `ONLY_IN_CLOUD` and the masked payload | "Under the hood shows every step: which inference mode ran, where the SDK says it ran, how long it took, and exactly what was sent." | Caption: "response.inferenceSource from the SDK" |
| 2:30–2:45 | Split screen. Firebase console Remote Config: set `community_enabled` to false and publish. On the web app, the "Scams this week" nav item disappears with no reload. Set it back to true | "Behaviour is controlled by Remote Config: the escalation threshold, the cloud switch, even the cloud model. Changes reach every user without a release." | |
| 2:45–2:55 | `/community`: the board with categories, masked examples and the "where they arrive" bars | "When people choose to report a scam, only the masked text is shared, so everyone can see what's going around this week." | Caption: "Example reports" (the seeds are labelled as examples) |
| 2:55–3:00 | Back to the phone message with the SCAM card. Logo and URL | "ScamShield. Know it's a scam before you reply." | scamshield-drgth.web.app · github.com/Shaharyar16/scamshield |

**Fallback shots** if live WhatsApp Web isn't ready: use the hosted practice chat (https://scamshield-drgth.web.app/try/chat.html) and caption it "Practice chat (invented messages, not WhatsApp)". Don't present it as WhatsApp.

---

## 3. Testing instructions for judges

Paste this into Devpost's "Testing instructions" field.

> **No install needed for the web app.** Use desktop Chrome 139 or newer (we tested on Chrome 158).
>
> **A. Web app: https://scamshield-drgth.web.app**
> 1. Open **/check** (the "Check a message" link at the top).
> 2. Look at the top bar:
>    - **"Gemini Nano ready":** checks run on your laptop.
>    - **"downloading" or "not on this laptop":** Chrome downloads Gemini Nano (several GB) the first time a site asks for it, so this can take a while on a new profile. Until then, ScamShield still works: you get an instant rules-based quick look, and it offers a **masked** cloud check. It shows you the exact masked text before anything is sent.
> 3. Tap the **BISP prize** example, then **Check this message**. Expect a red SCAM stamp, numbered underlined warning signs and one next step.
>    - With Nano available, the tag says **"Checked on this laptop"** and the stats show **0 bytes** sent.
>    - On a laptop without a GPU, an on-device check can take 15 to 40 s. The quick look shows straight away.
> 4. Tap **Family emergency**, check it, then **Explain in detail**. By default a dialog first shows the exact masked copy that would be sent, and flags any word that might be a missed name (**Hide it**). Tap **Send it and explain**. The page shows what stayed on your laptop next to what was sent to Gemini (names and numbers as "Person 1", "Phone 1", "Account 1"), and the cloud's explanation with the real values put back in locally.
> 5. Tap **Check another message** and type an ordinary message ("ok see you at 5"), or use the **Ordinary message** example. Ordinary chat is answered instantly by the rules, with no model call.
> 6. Open **Under the hood** (link in the footer). Each check shows the Firebase AI Logic mode (`ONLY_ON_DEVICE`, `PREFER_ON_DEVICE` or `ONLY_IN_CLOUD`), the SDK's `inferenceSource`, the latency, the bytes sent and the masked payload. The **Try a sample** buttons run the real pipeline. The Remote Config card shows the live values.
> 7. Also try **Scams this week** (masked community reports; the first ones are labelled as examples), **History** (stored only in your browser), **Privacy**, and **Spot the scam** (footer).
>
> **B. Chrome extension (WhatsApp Web and Gmail)**
> 1. Download the extension: https://github.com/Shaharyar16/scamshield/releases/latest/download/scamshield-extension.zip (release v1.0.1). Unzip it.
> 2. Go to `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and choose the unzipped folder (the one with `manifest.json`).
> 3. A welcome tab opens. Step 2 shows the Gemini Nano status and can start the download.
> 4. **Easiest: the practice chat.** Open https://scamshield-drgth.web.app/try/chat.html. It is a **practice chat with invented messages, not WhatsApp**: a page on our site with WhatsApp Web's structure, so the extension runs on it. Use its buttons to "receive" example messages. After the on-device check, a scam gets a card underneath with a SCAM stamp, and its links are disabled. Ordinary messages get no card. https://scamshield-drgth.web.app/try/email.html does the same for Gmail.
> 5. **Optional, the real sites:** open WhatsApp Web or Gmail and have someone send you one of the examples (e.g. "Congratulations! Your number has won Rs 50,000 in the BISP lucky draw. Send your CNIC number and the 6-digit code we just sent you before 6 PM today."). **Gmail skips messages you sent yourself, so send the test email from a different address.**
> 6. Click the ScamShield icon to see today's counts and the on-device vs cloud split.
>
> If Gemini Nano is slow or stuck, the check falls back to the instant rules-only "Quick check" after the on-device time limit, instead of waiting forever.
>
> **App Check:** the hosted web app uses reCAPTCHA Enterprise, and App Check is enforced for Firebase AI Logic. The extension uses a registered App Check debug token. Cloud second opinions use the Gemini Developer API free tier. If its daily quota runs out, the page says so, and on-device checks keep working.
>
> **Test data:** every example message, name and number is invented. Please don't paste real personal messages into a public demo.

### Before submitting (checklist for the team)

- [ ] Demo video uploaded, and the link added to the README and Devpost.
- [ ] Release **v1.0.1** published with the asset `scamshield-extension.zip`, built with its own revocable App Check debug token (see PROGRESS.md "Needs human"), so `releases/latest/download/scamshield-extension.zip` serves it. The README and the testing steps above use that link.
- [ ] `/try/chat.html` and `/try/email.html` are live, and the release manifest's content scripts match them.
- [ ] The on-device time limit and quick-check fallback are wired in both the web app and the extension (QA2-P1-02), as the README and the diagram describe.
- [ ] The repo's About section shows the website URL and the Apache-2.0 license.
- [ ] Gemini quota: consider Blaze plus a budget alert before judging (PROGRESS.md "Needs human").
- [ ] Screenshots in the README re-shot on the final build (QA1-P2-27).
