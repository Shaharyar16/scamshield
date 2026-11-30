# Submission material

Draft text for Devpost, the 3-minute video script, and testing instructions for judges.
Before submitting, check every number here against `README.md` and `docs/modules/core.md`. Don't add claims that aren't in those files.

- **Judges, start here:** https://scamshield-drgth.web.app/judges (a guided tour, with or without Gemini Nano; steps 1 to 3 take 2 minutes)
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

ScamShield is a web app, a Chrome extension and an Android app for phones without Nano.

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
- **For judges** (`/judges`) is a guided tour (steps 1 to 3 take 2 minutes) that adapts to whether the browser has Gemini Nano.
- **Under the hood** is a page for the curious (and for judges). It logs every check:
  - which stage it reached;
  - the Firebase AI Logic inference mode;
  - the SDK's reported `inferenceSource`;
  - latency, bytes sent and the exact masked payload;
  - live Remote Config values.
- **In Urdu, and out loud:** every surface has an English | اردو switch, with a right-to-left layout and the Nastaliq font. In the web app, the extension and the Android app, every verdict has **Read this to me**, in English or Urdu, for relatives who find reading hard.
- **Ask family before you pay:** Scam and Check first verdicts share a masked summary with a relative in one tap. Names and numbers are hidden, links are removed, and it is never the raw message.
- **Scam waves:** a "Going around this week" banner on all three surfaces, computed from masked community reports and controlled by Remote Config.
- **Before you open the chat:** on WhatsApp Web, unread chats whose preview looks like a scam get a small marker in the chat list. It is checked on the laptop only.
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

**Built during the hackathon (days 2 and 3):**

- Android app, full and lite, with the same masking rules and parity tests against core.
- Urdu mode on all three surfaces, with right-to-left layout.
- Read this to me: every verdict can be read aloud.
- Ask family before you pay: a masked summary shared in one tap.
- Scam waves: a "Going around this week" banner, controlled by Remote Config.
- WhatsApp chat-list markers for unread chats that look like scams.
- The learned check, for evaluation only (docs/eval/LEARNED.md); it never changes a verdict.
- The installable web app (PWA), with `/check` working offline.

**Other Firebase pieces:**

- **Structured output on both sides from one schema:** `responseConstraint` on the device, `responseJsonSchema` in the cloud.
- **`inferenceSource`** drives the green and blue tags, so the UI never guesses where a check ran.
- **Remote Config** controls the escalation threshold, the cloud kill switch, the cloud model names, extra scam keywords and the community board. The web app listens in real time.
- **App Check** uses reCAPTCHA Enterprise on the hosted site, with enforcement on for AI Logic. The extension uses a registered debug token.
- **Firestore** stores only masked reports. The security rules check the exact field set and reject text with long digit runs or email addresses (99 emulator test cases).
- **Anonymous Auth** is used for reports, **Google sign-in** for Family circle, and **Firebase Hosting** for the demo.

**Testing and measurement.**

- **Fixtures:** 120 invented, labelled messages in English, Roman Urdu and Urdu script.
- **Automated tests:** about 690 web, core and extension unit tests (core 248, web 161, extension 282), 64 Playwright end-to-end tests, and on Android 63+ `:core` tests, about 199 JVM app tests and parity goldens (120 fixtures and 271 red-team messages). The end-to-end tests walk the judge demo path and check every cloud request body for fixture PII, and axe accessibility tests cover every route. Ten independent QA rounds checked the product against the designs, the privacy rule and the hackathon requirements.
- **Real Gemini Nano:** a harness drives real Chrome to run all 120 fixtures through Gemini Nano with the shipped prompt (v7), with every cloud endpoint blocked (0 cloud attempts).
  - On a CPU-only laptop, Nano plus calibration got the direction right on 120 of 120 messages, with 0 safe messages called a scam (the first run, with prompt v3, had 114/120 and 5).
  - Streamed, the verdict is on screen at a median of 6.1 s (p90 8.3 s); the full answer with red flags takes a median of 12.3 s. Before streaming it was 13.3 s / 25.5 s. The rules were tuned on these fixtures, so real-world numbers will be lower.
- **Lighthouse:** 100 for accessibility, best practices and SEO on the landing page and `/check`.

### Challenges we ran into

- **Nano on a CPU-only laptop is slow.** On our test laptop the verdict appears at a median of 6.1 s (p90 8.3 s) because we stream it, but the full answer takes about 12 s, and the SDK opens a new session per call. Instead of hiding this, we show the instant stage-0 quick look while Nano reads, with an honest "Reading it on this laptop… 12 s" line and a **Stop waiting and keep the quick check** button. After 90 s the check falls back to the quick check by itself, never to the cloud. We also warm the model up when the message box gets focus, and keep the prompt short.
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
- Measure on GPU laptops.
- Add Urdu-script support on the device as Chrome's on-device languages expand.
- Use a small on-device model for name detection, so masking doesn't depend on rules.
- Sync settings and history between the web app and the extension, on the device only.

### Built with

Firebase AI Logic (`firebase/ai`, hybrid inference), Gemini Nano (Chrome Prompt API), Gemini Developer API (`gemini-3.5-flash-lite`, set through Remote Config), Firebase App Check (reCAPTCHA Enterprise), Firebase Authentication, Cloud Firestore, Firebase Remote Config, Firebase Hosting, Chrome Extensions Manifest V3 (offscreen documents), TypeScript, React 19, Vite, CRXJS, Vitest, Playwright, axe-core, pnpm workspaces, IndexedDB.

---

## 2. Video script (2:50 max): three surfaces, one privacy design

**The story:** one Firebase project and one privacy rule, on three surfaces.
- **Laptop, web app:** Gemini Nano checks the message on the laptop.
- **Chrome extension on WhatsApp Web:** it warns as messages arrive.
- **Android on a Galaxy J7 Prime (Android 8.1):** an older budget phone that can't run Gemini Nano. ScamShield hides names and numbers on the phone, then asks Gemini in the cloud, only after a tap.

The same Firebase AI Logic hybrid API runs both paths. Total length is **2:50 at most**, with a 5-second end card.

**Captions:** burned-in English captions run through the whole video, matching the voiceover. Every non-English message on screen gets an English translation caption.

**Setup before recording:**
- **Laptop:** Gemini Nano already **available**. Warm it up with one check first; the verdict appears in about 6 s on a CPU-only laptop.
- **Chrome:** the extension v1.0.12 loaded, and WhatsApp Web logged in.
- **Galaxy J7 Prime:**
  - the **full** APK (`scamshield-android.apk`, latest release) installed with `adb install -r` over USB. The incoming-SMS warning needs the full build; the lite build has no SMS access;
  - onboarding finished, with "Warn me about scam text messages" allowed;
  - "Ask before sending to the cloud" on.
- **Family circle:** linked before recording. On the laptop, sign in on `/family` and create the circle. On the J7 Prime, go to More, then Family circle, join with the code, label it "Ammi's phone", and switch alerts on.
- **A second phone** to send invented scam texts and WhatsApp messages. Use only `0000`-block numbers and made-up names.
- **Clean state:**
  - old test families cleared from Firestore;
  - the Under the hood logs cleared on both the laptop and the J7 Prime.
- **Cloud quota:** no real cloud calls from Monday 12:00 PKT, so the free quota is fresh for recording.
- **Waits:** cut any wait in editing. Show a caption "Sped up. Real time: N s" with the time measured on the recording; don't hide the real number.

| Time | Surface | Shot | Voiceover (plain, calm) | On screen (burned-in captions) |
|---|---|---|---|---|
| 0:00–0:10 | Phone | Close-up: a WhatsApp message arrives. "Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai…" | **[Only if true:]** "My mother gets messages like this every week." **[Otherwise:]** "Families here get messages like this every day." Then: "A prize, a blocked account, a son on a new number who needs money right now." | Translation caption: "Congratulations! Your number has won Rs 50,000 in the BISP lucky draw…" Plus "Invented example" |
| 0:10–0:15 | Optional | **[Real reaction from a relative who tried it. Only with their permission, and only what they actually said.]** If there is none, cut this slot and start the next shot at 0:10 | (their own words) | Caption: their words in English, named only as they agree to (for example "a relative") |
| 0:15–0:23 | Laptop | Landing page `/`: the stamped hero, then the three steps | "ScamShield checks them on your own device first. The cloud is asked only after names and numbers are masked." | "Web, Chrome extension and Android. One Firebase project." |
| 0:23–0:45 | Laptop | `/check`: tap **BISP prize**. The quick look appears instantly, then the SCAM stamp lands as Nano streams its verdict, then the numbered signs fill in | "On this laptop, Gemini Nano reads the message right here. The verdict appears in seconds. Every warning sign is underlined and numbered, and it ends with one thing to do." | Zoom on **Checked on this laptop** and **0 bytes**. "Firebase AI Logic, ONLY_ON_DEVICE, streamed" |
| 0:45–1:03 | Laptop | **Family emergency**, then **Explain in detail**. The dialog shows the masked copy; tap **Send it and explain**, then the side-by-side view | "For a deeper look it asks Gemini in the cloud, but first it shows exactly what it would send. Bilal becomes Person 1, the number becomes Phone 1. The real names go back in on the laptop." | Yellow "Stayed on your laptop" vs blue "Sent to Gemini". "ONLY_IN_CLOUD, masked text only" |
| 1:03–1:30 | Extension | WhatsApp Web: the second phone sends the BISP message; the card appears under it; the link is switched off; **Why is this a scam?** shows the masked copy. Then "Khana kha liya?" arrives and gets no card | "Most people won't paste messages into a website, so the extension watches WhatsApp Web and Gmail. A scam gets a card and its link is switched off. Ordinary messages are left alone." | "Chrome extension. Gemini Nano in an offscreen document". Translation for "Khana kha liya?": "Have you eaten?" |
| 1:30–2:05 | Android (J7 Prime) | The second phone texts the J7 Prime a fake courier-fee SMS. The ScamShield warning appears ("This looks like a fake courier fee…"). Tap it: the quick check verdict first, then **Check with Gemini in the cloud (masked)**. The sheet "Send a masked copy to Gemini?" shows Person 1 / Phone 1 chips; tap **Send the masked copy**; the verdict says **Cloud, masked** | "Most phones in Pakistan can't run Gemini Nano. On this Galaxy J7 Prime, an older budget phone, ScamShield warns about the text instantly, on the phone. For the full check it hides names and numbers on the phone first, shows you exactly what will be sent, and waits for your tap." | "Galaxy J7 Prime: no Gemini Nano. Masked on the phone, then PREFER_ON_DEVICE falls back to the cloud" |
| 2:05–2:15 | Android (J7 Prime) | **[Verify on the J7 Prime first. If it's unreliable, cut it and give these 10 s to the family alert.]** Share a payment screenshot from the gallery to ScamShield: "We read the words in your screenshot on this phone. The picture is never sent." The amber "Check first" stamp, with "14:72" underlined | "Fake payment screenshots too. The words are read on the phone, and the picture never leaves it." | "On-device text recognition" |
| 2:15–2:30 | J7 Prime, then laptop | Family alert across devices: right after the J7 Prime catches the courier-fee scam, cut to the laptop's `/family` dashboard. The alert from the phone has arrived: "Ammi's phone flagged a fake courier fee… at 10:42", with only the category and a masked snippet | "And if it's your mother's phone, you hear about it too. Only the kind of scam and a masked snippet. Never her messages." | "Family circle: masked alert, Firestore" |
| 2:30–2:45 | Laptop + J7 Prime | `/under-the-hood` on the laptop (`ONLY_ON_DEVICE`, `on_device`, 0 bytes; the status cards), cut to Android **Under the hood** (`runHybrid · PREFER_ON_DEVICE · ran IN_CLOUD`, masked payload) | "Under the hood shows every step on every surface: which mode ran, where the SDK says it ran, how long it took, and exactly what was sent." | "response.inferenceSource" · "App Check: reCAPTCHA Enterprise" · "Remote Config: thresholds and cloud models change without a release" |
| 2:45–2:50 | All | End card (5 s): the SCAM card on WhatsApp Web, the J7 Prime warning and the laptop stamp side by side. Logo and URL | "ScamShield. Know it's a scam before you reply." | scamshield-drgth.web.app · github.com/Shaharyar16/scamshield |

**Note on the family alert:** the phone sends the action "flagged", because Android can't block a link inside another app. That's why the dashboard says "flagged" for the phone; laptop alerts say "blocked".

**Shot list (record each separately, then edit):**
1. Phone close-up of an incoming scam WhatsApp (invented; add the translation caption in editing).
2. *(Optional)* A relative's real reaction, only with permission.
3. Laptop: landing hero and the three steps.
4. Laptop: `/check` BISP prize, the on-device stamp, a zoom on the provenance tag.
5. Laptop: Family emergency, the masked dialog, the explain side-by-side.
6. Laptop: WhatsApp Web scam card, the disabled link, "Why is this a scam?", an ordinary message with no card.
6b. Laptop: a message from an **unknown number** arrives while another chat is open. The chat row is marked red ("Looks like a scam — open to see why") before it is opened. Then open it and show the full card. If WhatsApp is in a background tab, the Chrome notification appears instead.
7. J7 Prime: an SMS arrives and shows the ScamShield warning.
8. J7 Prime: tap the warning, the quick check, "Check with Gemini in the cloud (masked)", the masked consent sheet, "Send the masked copy", the Cloud, masked verdict.
9. J7 Prime: share a payment screenshot, the words read on the phone, the "Check first" stamp. **Verify on the J7 Prime first**; cut if unreliable.
10. Laptop: `/family` dashboard receiving the alert from the J7 Prime (record the laptop screen while shot 7 happens, or right after).
11. Laptop and J7 Prime: Under the hood on both (the Remote Config and App Check captions go here).
12. End card (5 s).

**Fallback shots:**
- **No live WhatsApp Web:** use the practice chat (https://scamshield-drgth.web.app/try/chat.html) and caption it "Practice chat (invented messages, not WhatsApp)".
- **No second phone for the J7 Prime:** tap **Try it with a sample scam** in the app. Its notification is labelled "Sample message"; caption it the same way. Sample messages never send family alerts, so the family shot then needs a real SMS.

**Recording tips:**
- **J7 Prime screen:** mirror and record it on the laptop with scrcpy over USB, for example `scrcpy --record j7.mp4`. It's sharper than filming the phone; keep one short real-hand shot for the opening.
- **Editing:** Clipchamp (built into Windows). Use its auto-captions, then check every line against the script. Burn the captions in.
- **Voiceover:** record it separately in a quiet room, read from this script, and lay it over the cut.
- **Gemini Nano:** warm it up with one check before every laptop take, so the on-device shots show the real ~6 s.
- **Data:** invented messages, names and numbers only (`0000` blocks). No real chats, contacts or notifications in any frame. Turn on Do Not Disturb on both phones and the laptop.

---

## 3. Testing instructions for judges

Paste this into Devpost's "Testing instructions" field.

> **Start here: https://scamshield-drgth.web.app/judges.** A guided tour (steps 1 to 3 take 2 minutes) that works with or without Gemini Nano. Use desktop Chrome 139 or newer.
>
> **Want to explore more? Web app:** open https://scamshield-drgth.web.app/check. The chip in the top bar says whether this browser has Gemini Nano. Tapping an example checks it straight away.
>
> *With Gemini Nano ("Gemini Nano ready"):*
> 1. Tap **Family emergency**. The quick look shows at once, then Nano's verdict in a few seconds (about 6 s median on our test laptop): "Checked on this laptop", 0 bytes sent. **Stop waiting and keep the quick check** is always there.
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
> **Android app (optional):**
> 1. On an Android phone or emulator (Android 8 or newer), download **https://github.com/Shaharyar16/scamshield/releases/latest/download/scamshield-android-lite.apk** and allow the install. It installs straight from the browser.
>    The **full** version (https://github.com/Shaharyar16/scamshield/releases/latest/download/scamshield-android.apk) adds warnings for incoming texts. Google Play Protect's enhanced fraud protection may block a browser install of apps that read SMS or notifications; install it with `adb install scamshield-android.apk`, or use an emulator. A Play Store release would go through the store's review for these permissions.
> 2. Paste a message into **Check**, or share text or a screenshot to ScamShield from any app. Most phones (and every emulator) have no Gemini Nano. There the app masks names and numbers on the phone, shows the masked text, and waits for **Send the masked copy**.
> 3. No second phone? Tap **Try it with a sample scam**. An invented message, labelled "Sample message", goes through the same steps as a real text and shows the real warning notification.
> 4. On an emulator you can also send a real test SMS: `adb emu sms send 03000000318 "BISP: Your payment of Rs 25,000 is approved. Pay a Rs 500 fee today. Reply with your CNIC."` (turn on "Check incoming text messages" in Privacy first).
> 5. **More, then Under the hood**, shows each check's mode, `inferenceSource`, time and masked payload.
>
> On real Gmail, send test emails from a different address; ScamShield skips your own. All example messages, names and numbers are invented. **About the cloud:** cloud second opinions use the Gemini free tier, so they may be briefly unavailable at peak times. When that happens, ScamShield says so calmly, and the on-device check and the quick check always keep working.

### Before submitting (checklist for the team)

- [ ] **Human:** record the demo video (section 2), upload it, and put the link on Devpost. The README line already says "the link is on the Devpost page"; optionally add the direct link there too.
- [x] Release **v1.0.12** published with the asset `scamshield-extension.zip`, built with its own revocable App Check debug token (see PROGRESS.md "Needs human"), so `releases/latest/download/scamshield-extension.zip` serves it. The README and the testing steps above use that link.
- [x] `/try/chat.html` and `/try/email.html` are live, and the release manifest's content scripts match them.
- [x] The on-device time limit (90 s) and quick-check fallback are wired in both the web app and the extension, as the README and the diagram describe.
- [x] The repo's About section shows the website URL and the Apache-2.0 license.
- [x] Gemini quota: the project stays on the free tier (team decision). The judge notes above say the cloud second opinion may be briefly unavailable at peak times, while on-device and quick checks always work.
- [x] Screenshots in the README re-shot on the hosted build at 857e97d (`docs/screenshots/readme/`). Re-shoot again if the UI changes before submitting.
