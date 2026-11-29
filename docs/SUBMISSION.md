# Submission material

Draft text for Devpost, the 3-minute video script, and testing instructions for judges.
Before submitting, check every number here against `README.md` and `docs/modules/core.md`. Don't add claims that aren't in those files.

- **Judges, start here:** https://scamshield-drgth.web.app/judges (a 2-minute guided tour, with or without Gemini Nano)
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

- **On WhatsApp Web and Gmail,** the extension reads each new incoming message **on the laptop** with Gemini Nano. It puts a calm warning card on scams (under a chat message, above an email): a "SCAM" or "Check first" stamp, the suspicious words underlined, the scam's links disabled, and one plain next step. Ordinary messages and harmless links are left alone. Practice pages with invented messages let anyone try it without a WhatsApp or Gmail account.
- **On the web app,** you paste a message (or a payment screenshot) and get the same verdict:
  - a stamp, a confidence meter, numbered red flags and one next step;
  - a tag that says exactly where the check ran: **Checked on this laptop** (green) or **Cloud, masked** (blue), with the time it took and the bytes sent.
- **Explain in detail** gets a second opinion from cloud Gemini.
  - Before anything leaves, the laptop masks names, phone numbers, CNIC, account and card numbers.
  - By default you see the exact masked copy first. Words that might be names the masker missed are flagged with a **Hide it** button, and nothing is sent until you tap **Send**.
  - The page then shows "Stayed on your laptop" next to "Sent to Gemini", so you can see what the cloud saw (`[PERSON_1]`, `[PHONE_1]`).
  - The real names are put back into the answer on the laptop.
- **Screenshots never leave the laptop.** The payment-screenshot check runs only on Gemini Nano, because images can't be masked.
- **For judges** (`/judges`) is a 2-minute guided tour that adapts to whether the browser has Gemini Nano.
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
- **Automated tests:** 466 unit tests (core 168, web 136, extension 162) and 40 Playwright end-to-end tests. The end-to-end tests walk the judge demo path and check every cloud request body for fixture PII, and axe accessibility tests cover every route. Six independent QA rounds checked the product against the designs, the privacy rule and the hackathon requirements.
- **Real Gemini Nano:** a harness drives real Chrome to run all 120 fixtures through Gemini Nano with the shipped prompt (v7), with every cloud endpoint blocked (0 cloud attempts).
  - On a CPU-only laptop, Nano plus calibration got the direction right on 120 of 120 messages, with 0 safe messages called a scam (the first run, with prompt v3, had 114/120 and 5).
  - Median 13.3 s, p90 25.5 s on-device. The rules were tuned on these fixtures, so real-world numbers will be lower.
- **Lighthouse:** 100 for accessibility, best practices and SEO on the landing page and `/check`.

### Challenges we ran into

- **Nano on a CPU-only laptop is slow.** A text check takes about 20 s to a minute on our test laptop, and the SDK opens a new session per call. Instead of hiding this, we show the instant stage-0 quick look while Nano reads, with an honest "Reading it on this laptop… 12 s" line and a **Stop waiting and keep the quick check** button. After 90 s the check falls back to the quick check by itself, never to the cloud. We also warm the model up when the message box gets focus, and keep the prompt short.
- **Small models over-flag.** "Can you call me when you're free? Need to discuss the plan for Eid." came back as "Check first", and genuine messages like "paid you back" or "your card was used for Rs 1,250" came back as scam. We added a calibration step that checks the model's verdict against the stage-0 evidence and never moves a verdict up:
  - a message that only reports money that already moved is not a scam;
  - a genuine "never share this code" notice is at most "check first";
  - a "scam" needs a real ask (money, a code, an ID, a fee or a link).
- **Masking without a model.** When Nano isn't available, nothing on the laptop can find names for us. We built a local name detector that uses greetings, sign-offs, kinship words ("Ammi", "bhai"), self-introductions and name lists in Latin and Urdu script, plus a catch-all for any run of 7 or more digits. Our own QA found names it missed, and we kept extending it. Because a rule-based masker can still miss an unusual name, we made "ask before using the cloud" the default. The confirm dialog flags capitalised words that might be names, each with a **Hide it** button, and the copy says "names we find are masked".
- **The free-tier cloud quota.** Testing used up the daily limit of one model. We moved the cloud model names into Remote Config (both now `gemini-3.5-flash-lite`), added a one-step fallback on HTTP 429, and wrote an honest "busy" state.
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

Firebase AI Logic (`firebase/ai`, hybrid inference), Gemini Nano (Chrome Prompt API), Gemini Developer API (`gemini-3.5-flash-lite`, set through Remote Config), Firebase App Check (reCAPTCHA Enterprise), Firebase Authentication, Cloud Firestore, Firebase Remote Config, Firebase Hosting, Chrome Extensions Manifest V3 (offscreen documents), TypeScript, React 19, Vite, CRXJS, Vitest, Playwright, axe-core, pnpm workspaces, IndexedDB.

---

## 2. Video script (3:00)

**Setup before recording:**

- A laptop with Gemini Nano already **available** (warm it up with one check first).
- Chrome with the extension loaded.
- WhatsApp Web logged in on the laptop, and a second phone to send invented scam messages. Use only `0000`-block numbers and made-up names.
- Firestore cleared of test families.
- Under the hood log cleared.
- The Remote Config console open in another tab.

On a CPU-only laptop, an on-device check takes about 20 s to a minute. **Cut the wait in editing, and show an on-screen caption "Sped up. Real time: N s", with the time measured on the recording.** Don't hide the real number.

| Time | Shot | Voiceover (plain, calm) | On screen |
|---|---|---|---|
| 0:00–0:12 | Close-up of the phone: a WhatsApp message arrives. "Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai…" | "My mother gets messages like this every week. A prize, a blocked account, a son on a new number who needs money right now." | Caption: invented example |
| 0:12–0:25 | Landing page `/`: hero with the stamped example, then scroll through the three steps | "ScamShield checks them on your own laptop with Gemini Nano. Only when it needs a second opinion does it ask Gemini in the cloud, and only after names and numbers are masked." | |
| 0:25–0:55 | `/check`: tap **BISP prize** (the example is checked straight away). The quick look appears instantly, then "Reading it on this laptop…", then the SCAM stamp lands | "The quick look is instant. Then Gemini Nano reads the whole message, here on the laptop. Scam. Every warning sign is underlined and numbered, and it ends with one thing to do." | Zoom on the green tag **Checked on this laptop** and the **0 bytes** stat. Caption: "Firebase AI Logic, InferenceMode.ONLY_ON_DEVICE" |
| 0:55–1:25 | `/check`: tap **Family emergency**, check it, then **Explain in detail**. The confirm dialog shows the masked copy; tap **Send it and explain**. Then the `/check/explain` side-by-side view | "For a deeper look, ScamShield can ask Gemini in the cloud. First it shows you exactly what it would send. Bilal becomes Person 1. The phone number becomes Phone 1. The account becomes Account 1. Only when you say yes does it go. The answer comes back, and the real names are put back in on the laptop." | Highlight the "Stayed on your laptop" (yellow) vs "Sent to Gemini" (blue chips) boxes. Caption: "ONLY_IN_CLOUD, masked text only" |
| 1:25–2:00 | WhatsApp Web on the laptop. The second phone sends the BISP message, and a few seconds later (cut) the card appears under it. Hover the struck-through link, click it: nothing opens. Tap **Why is this a scam?**: the card shows the masked copy and waits for **Send the masked copy**. Then send an ordinary "Khana kha liya?": no card | "Most people won't paste messages into a website, so the Chrome extension does it for them on WhatsApp Web and Gmail. The scam gets a card and its link is switched off. Ordinary messages are left alone." | Caption: "Chrome extension. Gemini Nano in an offscreen document" |
| 2:00–2:10 | Extension popup: messages checked today, scams caught, the on-device vs cloud split bar | "The popup shows what was checked today, and how much of it never left the laptop." | |
| 2:10–2:30 | `/under-the-hood`: the status cards (Gemini Nano ready, App Check reCAPTCHA Enterprise, Remote Config). Expand a log row: quick look, then verdict, with `ONLY_ON_DEVICE`, `on_device`, 0 bytes. Expand the second-opinion row: `ONLY_IN_CLOUD` and the masked payload | "Under the hood shows every step: which inference mode ran, where the SDK says it ran, how long it took, and exactly what was sent." | Caption: "response.inferenceSource from the SDK" |
| 2:30–2:45 | Split screen. Firebase console Remote Config: set `community_enabled` to false and publish. On the web app, the "Scams this week" nav item disappears with no reload. Set it back to true | "Behaviour is controlled by Remote Config: the escalation threshold, the cloud switch, even the cloud model. Changes reach every user without a release." | |
| 2:45–2:55 | `/community`: the board with categories, masked examples and the "where they arrive" bars | "When people choose to report a scam, only the masked text is shared, so everyone can see what's going around this week." | Caption: "Example reports" (the seeds are labelled as examples) |
| 2:55–3:00 | Back to the phone message with the SCAM card. Logo and URL | "ScamShield. Know it's a scam before you reply." | scamshield-drgth.web.app · github.com/Shaharyar16/scamshield |

**Fallback shots** if live WhatsApp Web isn't ready: use the hosted practice chat (https://scamshield-drgth.web.app/try/chat.html) and caption it "Practice chat (invented messages, not WhatsApp)". Don't present it as WhatsApp.

---

## 3. Testing instructions for judges

Paste this into Devpost's "Testing instructions" field.

> **Start here: https://scamshield-drgth.web.app/judges.** A 2-minute guided tour that works with or without Gemini Nano. Use desktop Chrome 139 or newer.
>
> **Want to explore more? Web app:** open https://scamshield-drgth.web.app/check. The chip in the top bar says whether this browser has Gemini Nano. Tapping an example checks it straight away.
>
> *With Gemini Nano ("Gemini Nano ready"):*
> 1. Tap **Family emergency**. The quick look shows at once, then Nano's verdict in about 20 s to a minute (faster with a GPU): "Checked on this laptop", 0 bytes sent. **Stop waiting and keep the quick check** is always there.
> 2. Tap **Explain in detail**, read the masked copy, tap **Send it and explain**.
>
> *Without Gemini Nano (most browsers; "not on this laptop" or "downloading"):*
> 1. Tap **Family emergency**. You get an instant quick check, and nothing has been sent.
> 2. Tap **Check with Gemini in the cloud (masked)**, read the masked copy, tap **Send the masked copy**. The verdict says "Cloud, masked".
> 3. Tap **Explain in detail**, then **Send it and explain**.
>
> Both paths end side by side: yellow values stayed on your laptop, and blue placeholders are all Gemini saw. Then open **Under the hood** (footer, same tab) to see each call's Firebase AI Logic mode, `inferenceSource`, time and masked payload.
>
> **Chrome extension:**
> 1. Download https://github.com/Shaharyar16/scamshield/releases/latest/download/scamshield-extension.zip and unzip it.
> 2. In `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and choose the folder with `manifest.json`.
> 3. Open the **practice chat** (invented messages, not WhatsApp): https://scamshield-drgth.web.app/try/chat.html. Make a message arrive; a scam gets a card under it. The **practice inbox** (https://scamshield-drgth.web.app/try/email.html) puts the card above the email.
> 4. **Why is this a scam?** shows the masked copy and waits for **Send the masked copy**. The popup shows today's counts.
>
> On real Gmail, send test emails from a different address; ScamShield skips your own. All example messages, names and numbers are invented. **About the cloud:** cloud second opinions use the Gemini free tier, so they may be briefly unavailable at peak times. When that happens, ScamShield says so calmly, and the on-device check and the quick check always keep working.

### Before submitting (checklist for the team)

- [ ] **Human:** record the demo video (section 2), upload it, and put the link on Devpost. The README line already says "the link is on the Devpost page"; optionally add the direct link there too.
- [x] Release **v1.0.6** published with the asset `scamshield-extension.zip`, built with its own revocable App Check debug token (see PROGRESS.md "Needs human"), so `releases/latest/download/scamshield-extension.zip` serves it. The README and the testing steps above use that link.
- [x] `/try/chat.html` and `/try/email.html` are live, and the release manifest's content scripts match them.
- [x] The on-device time limit (90 s) and quick-check fallback are wired in both the web app and the extension, as the README and the diagram describe.
- [x] The repo's About section shows the website URL and the Apache-2.0 license.
- [x] Gemini quota: the project stays on the free tier (team decision). The judge notes above say the cloud second opinion may be briefly unavailable at peak times, while on-device and quick checks always work.
- [x] Screenshots in the README re-shot on the hosted build at 857e97d (`docs/screenshots/readme/`). Re-shoot again if the UI changes before submitting.
