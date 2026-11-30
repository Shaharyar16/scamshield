# QA findings

Independent review by the qa-reviewer agent. Each round is dated. Priorities:
**P0** = broken, privacy, or a hackathon requirement (blocks the demo). **P1** = visible to judges: quality, accessibility failures, design mismatches. **P2** = polish.
Owners: `web-check-side` (/check, /check/explain, report sheet, screenshot check), `web-pages` (landing, history, community, privacy, under-the-hood, practice, family, shell), `extension`, `core`, `docs`.

---

## Real-world retest by the human (2026-11-30 10:37)
- OK: App Check on the hosted site (normal Chrome): cloud verdict and Explain worked, 2.2 s.
- [x] **RW-P1-01 — Urdu Explain answered in Roman Urdu and leaked `account_blocked`.** Fixed 10:55: stricter Urdu prompt + `guardUrduReply` (core + Kotlin parity). Web deployed; extension/Android in the final release. Needs one real Urdu call to confirm.
- [x] **RW-P0-01 — False alarm on ordinary group chat ("Sir ka abhi reply aya come at 2" → Check first, "abhi" underlined).** Fixed 13:40 (v1.0.13): weak signs never warn (core rules + calibration + extension card gate, Kotlin parity). Red team +150 safe chats, all safe.
- [x] **RW-P1-02 — "you have won 25 thousand from BISP … Whatsapp us at <number>" was only Check first.** Fixed: contact_number sign; now Scam from the rules.
- [x] **RW-P1-03 — Card's left edge clipped on real WhatsApp.** Fixed by measuring the bubble (alignCardToBubble). Verified on the mock only; needs a look on real WhatsApp.
- [x] **RW-P2-01 — Ad blocker blocks Firestore (ERR_BLOCKED_BY_CLIENT).** Fixed 10:55: board / family / report sheet end calmly with an ad-blocker hint, wave banner stays quiet, /check unaffected; /judges line. e2e/ad-blocker.spec.ts.

---

## Round 10 (final): hosted judge path, docs vs. product, release v1.0.12 (2026-11-30)

**Scope.** Hosted https://scamshield-drgth.web.app (Chrome DevTools MCP, isolated context, no Gemini Nano, `fetch` to Gemini endpoints blocked; 0 cloud requests made, consent dialogs opened and cancelled). /judges end to end, /check (quick check, consent, ask family), /check/explain (ask page), /under-the-hood, /history, /practice, /family?example=1, /community, landing; 1280 and 390 (emulated) in English, Urdu pass at 390 on /, /judges, /check, /community, /under-the-hood. PWA offline reload. The **release zip v1.0.12** (sha256 ca50198f…, matches the release) loaded unpacked in a throwaway Playwright Chromium profile on /try/chat.html and /try/email.html (no Nano; Gemini routes aborted; 0 attempts). README and SUBMISSION on main (local = origin/main). Release links curled. All browsers and profiles closed.

**Verdict: no P0. Privacy invariant holds on every path tried.** Five P1s, all docs/copy except one App Check risk that needs a human check.

### P0
None.

### P1
- [ ] **QA10-P1-01 App Check attestation failed on the hosted site (needs a human check).** `exchangeRecaptchaEnterpriseToken` returned **403 "App attestation failed"** on /check in the MCP Chrome (automation-controlled, so reCAPTCHA probably scored it as a bot). With enforcement on, any judge browser that gets the same result loses every cloud path (masked verdict, Explain, the Under the hood family sample). Under the hood still says "reCAPTCHA Enterprise" with no status. Shot: `qa10-uth-en-1280.png`. Fix: in a normal Chrome profile, open /check and confirm the exchange returns 200 in the Network tab (no Gemini call needed). If it fails, check the key's domains and score threshold. Also show the token status on the App Check card ("token OK" / "couldn't get a token").
- [x] **QA10-P1-02 Stale numbers in README and SUBMISSION.** Test counts "core 168, web 136, extension 162, 40 e2e" / "466 unit tests" (now 247/151/272/60). "Six independent QA rounds" (now 10). Nano speed "about 20 s to a minute" and "median 13.3 s" (the shipped streamed verdict is 6.1 s median). What's next says "stream on-device output", which already ships. Locations: README.md:326, 432, 434, 485, 516, 542, 548; SUBMISSION.md:102, 105, 110, 225, and "What's next". Fix: one pass with the HANDOFF gate numbers and the phase8-speed figures.
- [x] **QA10-P1-03 Wrong security claim about extension permissions.** README.md:473 and docs/SECURITY.md:41 say "only `storage` and `offscreen`". The manifest (and the release zip) also has `notifications`. Fix: add "`notifications` (a background scam alert with fixed text, no message content)".
- [x] **QA10-P1-04 Scam wave counts invented seed reports as real.** /check shows "Going around this week: Fake prize draw. **8 masked reports in the last 7 days**", the same 8 that /community lists, which are most or all of the labelled example seed (`scripts/seed-reports.ts`, `fake_prize`, dated days ago from the seeding run). `ScamWaveBanner.tsx` reads `seed` but `pickScamWave`/`scamWaveText` (packages/core/src/scamWave.ts) never use it. /judges says the board includes examples; the banner doesn't. Shot: `qa10-check-quick-en-1280.png`. Fix: count only non-seed reports, or add "(includes example reports)" when `seedCount > 0`. Apply to web, popup and Android. **Fixed:** seeded example reports are excluded from the wave on web, extension and Android (tests on each).
- [x] **QA10-P1-05 "Built during the hackathon" (a required README section) leaves out most of the late work.** It has no bullet for the Android app, Urdu mode, Read this to me, Ask family, scam waves, chat-list markers, the learned check (evaluation only), or the PWA/offline shell. README.md:508-543. Fix: add one bullet group "Days 2-3: Android app, Urdu on all surfaces, read aloud, ask family, scam waves, chat-list markers, learned check (evaluation only), PWA".

### P2
- [ ] **QA10-P2-01** README Remote Config table (README.md:106-113) lacks `scam_wave_enabled/min_reports/category`. The Under the hood screenshot alt text (README.md:225) says "seven live keys"; the page now shows 10. Fix: add the three rows and update the alt.
- [ ] **QA10-P2-02** README.md:550 Known limitations says "the full set hasn't been re-run with the shipped prompt v7". The accuracy tables above it show two full v7 runs. Fix: delete the clause.
- [ ] **QA10-P2-03** The PWA ships and works (an offline reload of /history renders from the service worker) but is not mentioned in README or SUBMISSION. Fix: one line under Web app features.
- [ ] **QA10-P2-04** /judges says "a 2-minute tour" and "Five short steps", but there is a step 6, and step 5 is installing an APK. The full APK is named in text only, with no link. Fix: "Steps 1-3 take 2 minutes", and add a link "Full version (adb)" to `releases/latest/download/scamshield-android.apk`.
- [ ] **QA10-P2-05** The v1.0.12 release notes start "Everything in v1.0.11, plus" and give no install steps. A judge who lands on Releases gets nothing to act on. Fix: add 3 install lines and a link to /judges at the top.
- [ ] **QA10-P2-06** Under the hood: "Gemini Nano isn't available in this browser" next to "Prompt API: found. Chrome 158." with no reason given. Fix: say "the model can't run on this device (availability: unavailable)".
- [ ] **QA10-P2-07** Under the hood "Run a family emergency and explain it" sends the masked sample to the cloud without the confirm dialog (`UnderTheHoodPage.tsx:430`, `startOpinion({ userConfirmed: true })`). It is invented text, and the hint warns about it, so nothing leaks. But README says every cloud call first shows the masked text. Fix: note the exception in README, or open the normal dialog.
- [ ] **QA10-P2-08** Consent dialog at 390: "Send the masked copy" and "Don't send" are content-width, while every other mobile action on /check is full-width. Shot `qa10-check-consent-en-390.png`. Fix: `width:100%` under 600 px.
- [ ] **QA10-P2-09** Family example dashboard shows laptops only, and "Link a laptop" names only the extension. The Android app joins circles too, and the video shows "Ammi's phone flagged…". Shot `qa10-family-example-en-1280.png`. Fix: add one phone alert ("flagged") and "or the Android app: More, then Family circle".
- [ ] **QA10-P2-10** Spot the scam at 390: after a guess, the page scrolls to the feedback card and the message itself is off screen. A safe-message card never quotes it. Shot `qa10-practice-feedback-en-390.png`. Fix: repeat a one-line quote of the message at the top of the feedback card.
- [ ] **QA10-P2-11** Extension in-chat underlines have no numbers; the numbers appear only inside the expanded card ("What gave it away"). The design says flags are underlined and numbered in the message. Shots `qa10-ext-chat-en-1280.png`, `qa10-ext-why-consent-en-1280.png`. Fix: superscript numbers like the web slip.
- [ ] **QA10-P2-12** SUBMISSION "What it does" opens with "ScamShield is a web app and a Chrome extension", but the video gives Android a third of its time. Fix: "…and an Android app for phones without Nano".
- [ ] **QA10-P2-13 Unverified here; check in a real Chrome.** The card showed no "Read this to me" in headless Chromium (no voices; by design the button hides). The popup showed no wave banner within 2.5 s in a fresh profile, though the web showed one. The README claims both on all surfaces.

### Checked and fine
| Area | Result |
|---|---|
| Requirements | `firebase/ai` hybrid visible on Under the hood (modes, `inferenceSource`, RC values, App Check provider); Apache-2.0 detected by GitHub (About shows it plus the site URL); `node scripts/check-no-secrets.mjs` OK; `git grep` finds no API-key/private-key material outside the checker itself; only `.env.example` tracked; README has value prop, hybrid use, features, setup, testing, built-during. English works throughout. |
| Release links | `latest/download/` extension zip, lite APK and full APK all 200; v1.0.12 is Latest; zip manifest 1.0.12 at the root, content scripts match /try/chat.html and /try/email.html; digests match HANDOFF. |
| /judges path | Steps match v1.0.12: lite APK first, full via `adb install`, extension zip, practice pages. Every link resolves. "Check the example message" gives an instant quick check, 0 bytes, and the ask-first note. |
| Privacy | Consent dialog shows `Person 1 / Phone 1 / Account 1`, Escape cancels and returns focus. /check/explain waits on "Send the masked copy". Ask family share text is masked (`[Person 1]`, `[Phone 1]`, `[Account 1]`). History stores the masked preview. `replyLang` only appends a language line to the already-masked second-opinion prompt (`router.ts:378`). Wave reads only `reports`. Extension: 0 Gemini attempts across chat, chat-list marker and Why is this a scam. |
| Extension (release zip) | Welcome tab opens. Scam card under the prize message with the link struck through. Ordinary message gets no card. The chat-list marker is now a clean "SCAM Looks like a scam" pill with the unread badge intact (QA9-P1-04 fixed). The popup counts 2 checked / 1 scam with the right no-Nano copy. |
| Design | No horizontal overflow at 390 on any page checked. The stamp is the only loud element and is not clipped. The wave banner now sits below the form (QA9-P2-01 layout shift gone). Urdu: RTL, Nastaliq, no English leftovers except quoted messages and API names. |
| A11y | 2 px ink focus ring on buttons; the dialog returns focus; no text under 4.5:1 on /check (scripted scan); `prefers-reduced-motion` handled in Stamp and page CSS. |
| PWA | Service worker active; /history renders offline. |

### Not covered
Real Gemini Nano, real cloud responses (by instruction), App Check in a normal browser, live WhatsApp/Gmail, Android on a device.

---

## QA round 8b — Android Urdu mode (2026-11-29)

**Scope and method.** Debug build on emulator `ss_pixel_api36` (1080x2400, Urdu, fake cloud on, zero real cloud calls). Covered in Urdu: onboarding (reset once, all 4 steps), Check with a scam (wallet blocked), a check-first (tinyurl video) and a safe message (shared via the SEND intent; typing Urdu through adb is not possible, so no Urdu-script message was tried), the cloud button, the consent sheet (sent to the fake cloud), Explain, the sample scam (and its notification), a real emulated SMS warning (`dumpsys notification --noredact`: title, text, sub-text and the lock-screen text checked), History (search, filters), Privacy (switch to English and back to Urdu; English fully restored, History re-checked in English), More, Scams this week, Family circle (join screen only, not signed in), Under the hood. Then font scale 1.3, then Privacy "Larger text" on at 1.3 (worst case). Final state: Urdu, font scale 1.0, Larger text off. `logcat` shows no FATAL and no ANR of com.scamshield.app. Not covered: typing an Urdu-script message, the screenshot check, TalkBack.

**What passed.** RTL mirroring is right everywhere I looked: bottom bar order (Check at the right, More at the left), back links point right with the text at the start, list chevrons point left, onboarding progress segments fill from the right, the confidence meter fills from the right, switches are mirrored (on = knob left), button pairs put the primary action at the start, the consent sheet stacks correctly. The rotated verdict stamp is not clipped in any state (scam, check first, small stamp in the Explain card) at 1.0, or at 1.3 with Larger text. No Nastaliq clipping in buttons, chips, filter chips, bottom-bar labels, the sheet title or switch rows. Numbers, `wallet-verify-pk.top/...`, `0.6`, `v7`, `1.0.7`, mask chips ("شخص 1", "فون 1", no line break inside) and the `K7Q-4MP` placeholder stay readable and in order. Switching to English restores everything (LTR, Fira/Bitter, English bottom bar, History, Privacy); switching back to Urdu works live. The SMS warning notification is fully Urdu (channel name "فراڈ کی وارننگ", text, "ایک نمبر سے جس کے آخر میں 82 ہے") and the lock-screen version carries no message text.

**Counts: P0 0, P1 2, P2 9.**

### P0

None.

### P1 (visible to judges)

- [x] **QA8B-P1-01 — The red-flag list on every quick-check result is English in Urdu mode.**
  - Where: Check result card for scam/check-first from the rule-based quick check, e.g. the wallet message: "Threatens to block or close your account.", "Rushes you to act right now.", "The link ends in an address often used by scam sites.", "Asks for a code, PIN or password." The numbered list is LTR-aligned with the number at the right, so the card looks half English.
  - What: these are the fixed, rule-generated reasons from core (stage 0), not model output. The doc excuses model output only, and `labelsFor(lang).signal(...)` already exists in the port (web and extension translate these).
  - Why it matters: it is the most-read part of the verdict for an Urdu reader, directly under the Urdu headline and stamp, and the SMS notification text is Urdu, so the app is inconsistent.
  - Fix: for `source = rules` (and any id in `CORE_STRINGS.signal`) show `L.signal(id)` in Urdu; keep model-written reasons as they are with `dir="auto"` behavior.
  - Screenshot: `docs/screenshots/android/qa8b-english-flags.png`.
  - Fixed: `localFlagReason()` (apps/android/.../i18n/AppLang.kt, mirrors web verdictLabels.ts) maps core's fixed English rule sentence (and the keyword template) back to its signal id and shows `labelsFor(UR).signalLabel(id)`; model-written reasons stay as returned. Used on the Check slip, the quick-look list and History. Test: `LocalFlagReasonTest` (4). Evidence: docs/screenshots/android/qa8b-p1-01-fixed.png.

- [x] **QA8B-P1-02 — With Urdu and Larger text (font scale 1.3), the top-bar status chip wraps and swallows the header.**
  - Where: every screen's top bar ("Gemini Nano نہیں" chip next to the wordmark), seen on Privacy with Larger text on at 1.3.
  - What: the chip wraps to two lines ("Gemini Nano" / "نہیں"), grows to about 250 px tall, pushes the wordmark down, and the bar becomes roughly twice its normal height, overlapping the content below. At 1.3 without Larger text the chip is fine.
  - Why it matters: Larger text exists for the older readers this mode targets, and the header is on every screen.
  - Fix: `maxLines = 1` with ellipsis or an icon-only chip at large scale, and a fixed maximum bar height so the wordmark never moves.
  - Screenshot: `docs/screenshots/android/qa8b-largetext-header-chip.png`.
  - Fixed: the top-bar tag is always one line (`Tag(singleLine)`), takes the space left beside the wordmark, and switches to a short label ("Nano نہیں" / "No Nano", etc.) when the full one does not fit (measured); TalkBack still reads the full sentence; ellipsis only as last resort. No font shrinking. Evidence (Urdu, font scale 1.3 + Larger text): docs/screenshots/android/qa8b-p1-02-fixed.png.

### P2 (polish)

- [x] **QA8B-P2-01 — "Check with Gemini in the cloud (masked)" button wraps awkwardly and its icon floats.**
  - Where: Check result, amber "just a quick check" box; worse at 1.3 (also `qa8b-font13-stamp.png` for the stamp at 1.3, which is fine).
  - What: "کلاؤڈ میں Gemini سے چیک کروائیں (چھپا کر)" breaks inside the parenthetical and the cloud icon sits at the top of the first line instead of centered; at 1.3 it is a 2-line button with the icon top-right.
  - Fix: shorten the label and move "(چھپا کر)" to a second line on purpose, and center the icon (`verticalAlignment = CenterVertically`).
  - Screenshot: `docs/screenshots/android/qa8b-cloud-button-wrap.png`.
  - Fixed: Urdu label is now two planned lines, "Gemini سے چیک کروائیں" / "(کلاؤڈ میں، چھپا کر)", and primary-button labels are centred; the icon sits centred beside both lines.

- [x] **QA8B-P2-02 — Under the hood: Remote Config values and keys are scrambled or broken.**
  - Where: Under the hood, Remote Config card and "This phone" card.
  - What: (a) `0.6 (remote)` shows as "(remote) 0.6" and `[] (remote)` as "(remote) []", while `true (remote)` and `v7 (remote)` show the other way round: the mono value is not isolated, so neutral characters flip in the RTL row. (b) Keys wrap mid-word: "cloud_escalation_en / abled", "scam_keywords_extr / a". (c) The Urdu labels have 2x line height, so the label sits about 30 px lower than the top-aligned mono value (for example "0.6" against "آگے بھیجنے کی حد").
  - Why it matters: this is the judges' page.
  - Fix: wrap each value with `ltr()` (LRI/PDI), stop key wrapping (smaller size or key above value), align label and value on the first baseline.
  - Screenshot: `docs/screenshots/android/qa8b-underhood-remoteconfig.png`.
  - Fixed: technical values are wrapped in an LTR isolate ("0.6 (remote)" in order), keys are mono; in Urdu each row is label above value, so keys never wrap mid-word and nothing is misaligned; English rows align on the first baseline.

- [x] **QA8B-P2-03 — English left inside Urdu sentences.**
  - Where: time "9:29 PM" in History rows and Under the hood ("آخری بار آج، 9:28 PM لیا گیا"), and the status word "success" in the Under the hood Remote Config line.
  - Fix: Urdu AM/PM ("صبح"/"شام") or 24-hour time, and a translated status word.
  - Fixed: 12-hour times in Urdu name the part of the day ("رات 9:52", "صبح 9:05", دوپہر, شام; 24-hour unchanged); the Remote Config status word is translated ("کامیاب").

- [x] **QA8B-P2-04 — The sample-warning notification title has no space after the prefix.**
  - Where: `dumpsys` shows `android.title = نمونہ:یہ گھر کی جعلی ایمرجنسی ہو سکتی ہے`, and the public version `نمونہ:ScamShield کو چیک کرنے کے لیے ایک پیغام ملا`.
  - Fix: "نمونہ: " with a space (verify on the shade; the dump may not show a no-break space).
  - Fixed: Urdu prefix is "نمونہ: " (dumpsys: "نمونہ: یہ جعلی انعام کا پیغام لگتا ہے").

- [x] **QA8B-P2-05 — Quotation marks look wrong in Nastaliq text.**
  - Where: onboarding step 3 ("“تفصیل سے سمجھائیں” پر ٹیپ کریں"), Privacy ("بھیجیں" toggle text), the hint under the Explain button, Under the hood ("ran").
  - What: the font draws the curly quotes like ",," and, when a quoted phrase wraps, both marks can end up at one end of the line.
  - Fix: Urdu guillemets or ASCII quotes with LRI/PDI around the quoted button name, or draw the quote marks in Fira.
  - Screenshot: `docs/screenshots/android/qa8b-quotes-onboarding.png`.
  - Fixed: Urdu strings use « » (mirrored correctly in RTL, kept with the quoted words) instead of curly quotes; the "ran" note now starts with Urdu so its paragraph is right-to-left.

- [x] **QA8B-P2-06 — "%125" order in the trend line.**
  - Where: Scams this week card, "9 رپورٹیں، %125 زیادہ".
  - What: the percent sign lands on the wrong side of the number (the number is isolated, the `%` is outside the isolate).
  - Fix: put `%` inside the isolate ("125%") or write "125 فیصد".
  - Screenshot: `docs/screenshots/android/qa8b-community-percent.png`.
  - Fixed: Urdu writes "{p} فیصد زیادہ/کم" (also the model-download percent on Privacy and Under the hood), so there is no neutral % sign to flip.

- [x] **QA8B-P2-07 — Nastaliq headline flourishes overshoot the right margin by about 20 px.**
  - Where: titles that start with ک or ل (Privacy "کیا آپ کے فون پر رہتا ہے…", the "کوڈ" label in Family circle). Not clipped, but outside the gutter.
  - Fix: optional; 4 dp extra end padding on headline text.
  - Fixed: Urdu h1 headlines get start padding of 8 dp times the font scale (`Modifier.headlineInset()`); the Privacy title flourish now ends inside the gutter at 1.3 + Larger text.

- [x] **QA8B-P2-08 — Under the hood "This phone" values wrap onto two lines** ("اس فون پر نہیں (UNAVAILABLE)"). Fix: give the value column more width or stack label above value in Urdu. Fixed: in Urdu, Under the hood rows stack label above value, so the value has the full width.

- [x] **QA8B-P2-09 — Cloud second-opinion language could not be verified.** Fixed 2026-11-30: the prompt now asks for everyday Urdu when the UI is Urdu (core replyLang; web, extension and Android pass it; Kotlin parity).
  - Where: Explain screen. The fake cloud answers in English, so I cannot tell whether the real prompt asks Gemini to answer in the UI language.
  - Why: for an Urdu-mode user the second opinion is the key text; an English headline and steps under an Urdu stamp and Urdu "اب کیا کریں" heading looks unfinished.
  - Fix: confirm the cloud prompt carries the UI language (as on web and extension) and that `forContent` picks direction and font by script. Not a defect if already done; needs one look with real cloud by the owner.

**Notes, not findings.** The debug-only "Test build: cloud answers are made up…" line is English and its trailing period lands on the wrong side in RTL (debug only). Community report examples are English (user content). The amber stamp text contrast is the same as in English.

---

## QA round 8a — Urdu mode, web + extension (2026-11-29)

**Scope and method.** Hosted app https://scamshield-drgth.web.app in the DevTools-MCP tab (no Gemini Nano, so the no-Nano path), switched with the top-bar switch and once with `?lang=ur`. Pages: `/`, `/check` (tapped examples "BISP prize" and the home-emergency one, got the quick check, opened "Check with Gemini in the cloud (masked)" only up to the consent dialog and pressed "Don't send"), `/privacy`, `/history`, `/community`, `/under-the-hood`, `/family`, `/practice` (one round, answered once), `/judges`, at 1280 and 390 (CDP emulation, because the MCP window will not shrink below about 486). Extension: loaded `apps/extension/dist` in the dev Chrome, switched to Urdu in the popup (380x600 emulation), drove the hosted practice chat with the "fake prize" button (on-device quick check, nothing sent), then switched back to English and uninstalled it. Zero cloud sends. Not covered: `/check/explain` (needs a real send), the screenshot check, the "More" menu items, error states, Gmail, the welcome tab.

**What passed.** `<html lang="ur" dir="rtl">` on every page; `?lang=ur` applied and cleaned from the URL; the choice survives navigation. No horizontal overflow on any page at 1280 or 390. Nav order, check layout (message right, verdict left), back-links, chips, stepper numbers, toggles (on = knob left, correct for RTL), table columns, the bar chart and the consent dialog (primary button on the start side) all mirror correctly. Mask chips (`فون 1`, `لنک: wallet-tasdeeq.top`), URLs, phone placeholders, `Apache-2.0` and code names stay readable and in the right order. No Nastaliq text is clipped by line-height in buttons, chips, tags, stamps, nav or headings (the only `scrollHeight > clientHeight` hits are the visually hidden `.vh` spans). Keyboard focus is visible (2px solid ink outline), the skip link works, contrast measured 5.6 to 12.9 on tags, hints, footer and nav. Switching back to English restores `lang=en dir=ltr`, Fira Sans, 16px root, 24px line height, English stamp and copy; no regression seen in English on `/check`. The extension card in Urdu is mirrored (accent bar on the end side, stamp and title at the start, "Why is this a scam?" and "It's not a scam" buttons, green "Checked on this laptop" tag in Urdu), and the flagged message underlines/disabled link are unchanged. The popup switch toggles `ur`/`en` live, including `dir`.

**Counts: P0 0, P1 2, P2 8.**

### P1 (visible to judges)

- [x] **QA8-P1-01 — Practice feedback is mostly English in Urdu mode.**
  - Where: web `/practice`, after answering (the card for "This is a normal message" etc.).
  - What: the heading, stamp and buttons are Urdu, but the practice message, the "why this is fine" explanation ("A friend making plans. Nothing is asked of you except a reply.") and the tip ("Normal messages are fine. If one ever asks for money or a code...") are English. This is the offline fixed corpus, not model output, so it can be translated (the doc only excuses model-generated text).
  - Why it matters: Practice is built for older Urdu-first relatives; the teaching text is the part they must read. A judge flipping the switch on this page sees a half-English card.
  - Fix: add Urdu `explanation` and `tip` (and ideally an Urdu copy of each message, shown when `lang=ur` and the user is offline/no-Nano) to the fallback corpus; keep model output as-is with `dir="auto"`.
  - Screenshot: none saved (evidence in the DOM text of the feedback card; the stamp and heading are Urdu, the body English).
  - Fixed: Urdu copies of all 28 practice-set items (message, sender, warning-sign quotes and reasons, why-fine lines, tip) in packages/core/src/practice.ur.ts; /practice shows them when lang=ur (Gemini Nano items stay as written); test checks completeness and same signals; listed in docs/URDU_REVIEW.md. Evidence: docs/screenshots/qa8-p1-01-fixed.png.

- [x] **QA8-P1-02 — The initial alef of "ایکسٹینشن لیں" pokes through the top border of its button, on every page.**
  - Where: web header button "ایکسٹینشن لیں" at 1280 (the hero and Chrome buttons at 390 show the same).
  - What: the Nastaliq alef flourish rises about 14px above the button's top edge and crosses the 1px border. Nothing is clipped, but it looks like a rendering fault.
  - Why it matters: it is in the top bar of every page, the first thing a judge sees after switching language.
  - Fix: give `html:lang(ur) .btn` (and the top-bar button) a larger `padding-block-start` and a taller `min-height`, or set the button label to `line-height: 1.5` with `padding-top: .5em`; alternatively use "ایکسٹینشن حاصل کریں" or move the word order so the alef is not first. Check that the same fix covers the other buttons that start with alef.
  - Screenshot: `docs/screenshots/qa8-check-result-1280.png` (top bar), `docs/screenshots/qa8-landing-390.png`.
  - Fixed: Urdu bordered controls get more padding above the text than below (styles/urdu.css: .btn 1.1em/0.15em, .ur-tall 1.6em on the six extension buttons, chips, tags, practice answers, textareas); swept every page at 1280 and 390 at DPR 2 for ink outside the border. Evidence: docs/screenshots/qa8-p1-02-fixed.png.

### P2 (polish)

- [x] **QA8-P2-01 — History search placeholder sits on the wrong side.** `/history`: the search `<input dir="auto">` has `direction: ltr` while empty, so the Urdu placeholder "ڈھونڈیں" is at the left, the end side. Fix: default to `dir="rtl"` when `lang=ur` and `dir="auto"` only once there is a value. Screenshot: not kept; reproduce with `/history` in Urdu. Fixed: the search box follows the page direction while empty and switches to dir=auto once typed in.
- [x] **QA8-P2-02 — Percent sign flips at narrow width.** `/community` trend text: "100% زیادہ" and "40% کم" render as "%100" and "%40" at 390 (and the percent is on the other side at 1280). Mixed bidi on a neutral sign next to digits. Fix: wrap the number in `<bdi dir="ltr">` or write "40 فیصد کم". Screenshot: `docs/screenshots/qa8-community-390.png`. Fixed: Urdu percentages are written "{p} فیصد" (trend, model download, Under the hood), so no neutral % sign to flip.
- [x] **QA8-P2-03 — Extension popup scrolls and the footer covers the last row.** At the 600px popup height the body scrolls (712px content on first paint, 611px once settled) and the sticky footer bar ("Gemini Nano تیار ہے" / "پیغام جانچیں") sits on top of the "سیٹنگز" row so it is half hidden. English is 611px (also scrolls by 11px), so this predates Urdu but Urdu line height makes it worse. Fix: add `padding-bottom` equal to the footer height to the scroll area, or drop the footer from the sticky layout; tighten Urdu line-height in the popup. Screenshot: `docs/screenshots/qa8-ext-popup.png`. Fixed: the popup page no longer scrolls: header and footer are fixed flex rows and only the middle scrolls if needed (the footer can no longer cover a row); Urdu spacing tightened so the normal popup fits 600px (598px with the not-on-a-supported-site note; English 545px). Evidence: docs/screenshots/qa8-p2-03-popup-fixed.png.
- [x] **QA8-P2-04 — "Try it with a sample scam" and other Android names stay English on `/judges`.** Step 5 quotes the Android app's buttons ("Try it with a sample scam", "Check", "Under the hood", "More", "Privacy", "Check incoming text messages") in English inside Urdu sentences, which is right while the Android app is English, but the first one is shown as a bold English phrase. Fix: add a short Urdu gloss in brackets after each, or a note "(the Android app is in English)". Also the `chrome://extensions` steps (Developer mode, Load unpacked) are correct as Chrome UI names. Fixed: each Android name is quoted in English with its Urdu meaning in brackets, e.g. “More” (مزید); the bold sample-button name is followed by (نمونے کے فراڈ پیغام سے آزمائیں).
- **QA8-P2-05 — Score label "نمبر: 0" is ambiguous.** `/practice` header: "نمبر" also means "number" (phone number) and is used that way elsewhere. Native reviewer to confirm; "سکور" or "صحیح جواب: 0" avoids the clash.
- [x] **QA8-P2-06 — Orphan words in cards.** `/privacy` green card first row leaves "ہے" alone on a line; the footer second paragraph reads "Firebase AI Logic" before the full stop in a way that looks scrambled at a glance (the order is correct, the isolate makes the "۔" sit between runs). Fix: `text-wrap: pretty` or `balance` on card rows; end the footer sentence with the Latin run isolated plus the stop outside it. Fixed: text-wrap: balance on Urdu list rows and headings (the privacy card rows now break evenly) and pretty on paragraphs; "Firebase AI Logic" and "Gemini Nano" joined with no-break spaces in the footer so they never split across lines.
- [x] **QA8-P2-07 — The Urdu option in the English-mode switch is small.** In English mode the "اردو" half of the switch renders noticeably smaller and lighter than "English" (Nastaliq at 13px). Fix: set the switch label to 15 to 16px with `line-height: 1.8` for the Urdu name only. Screenshot: top right of the English-mode capture (not kept; reproduce via the switch). Fixed: the Urdu name in the switch is 1.0625rem (17px in English mode) with line-height 1.8.
- **QA8-P2-08 — First card in the practice chat took over 20s to finish (extension, Urdu).** At 20s the card still showed the grey "quick check, checking on this laptop" tag; at 45s the verdict and "Checked on this laptop" tag were there. Not Urdu-specific and likely Nano warm-up on this machine, noted because a judge in a demo would wait. Fix: confirm the time in English; if slow, show the "model is warming up" hint on the card. Screenshot: `docs/screenshots/qa8-ext-card.png` (final state).

### Also noted (not defects)
- Sparklines on `/community` keep time left to right in Urdu mode. Acceptable for charts; ask the native reviewer if they expect it mirrored.
- Example messages, community example texts, practice messages and Under the hood code names (`InferenceMode.*`, Remote Config keys) are intentionally English.
- "مزید" shows as active (underlined) on `/family`, `/practice` and `/under-the-hood`: correct, it is the parent of those pages.

---

## QA round 7 — Android app (2026-11-29)

**Scope and method.** Debug build 1.0.7 on emulator `ss_pixel_api36` (1080x2400, 420 dpi, API 36), driven with `adb input`, `uiautomator dump` and `adb emu sms send`. Fake cloud on throughout: **zero real cloud calls**. Covered: onboarding (reset), Check with a scam, a check-first and a safe message, the consent sheet (Send and Don't send), Explain in detail, an SMS warning tapped through to a check, "Try it with a sample scam", share text, History (filters, open a row, delete one, delete-all dialog), Privacy (Larger text switch), More, Scams this week, Family circle (screen only), Under the hood, font scale 1.3 (with and without Larger text), and Back from every level. Screenshots are in `docs/screenshots/android/qa7-*.png`. Font scale was restored to 1.0, Larger text is off, and the app is on the empty Check screen. `logcat` shows no `FATAL` and no `ANR in com.scamshield` for the whole session. Touch targets: every clickable measured was 48 dp or more (chips 48, buttons 52, bottom-bar cells 102x66, switch rows 51 to 65). The Android app is close to the web product in quality; the items below are what a judge would notice on a second look.

**Not verified here (emulator or tooling limits):** Gemini Nano states (the emulator is UNAVAILABLE), a real cloud answer, a real locked screen, TalkBack speech (only the semantics were read), the release (judge) build. Note: `adb input text` drops characters in long strings, so messages were typed in short chunks; that is a tooling quirk, not an app limit.

### P0: broken, privacy, crash

None found. No crash or ANR. Raw message text was not found in History rows, the History detail, Under the hood, or the ScamShield notifications (see "What works well").

### P1: visible to judges

- [x] **QA7-P1-01: The Check screen keeps its old scroll position when the content changes**
  - **Where:** Check tab, any result, then a new check or "Check another message".
  - **What:** After scrolling a result and running another check, the new result opens already scrolled: the stamp and the start of the verdict are off screen and you land on "Warning signs found". "Check another message" does the same to the empty state: the heading and the top of the text box are cut off and you land on "Paste a message first" with the box half hidden.
  - **Why it matters:** The stamp is the product's one loud moment, and a judge will miss it on every second check. An older relative will think the screen is broken.
  - **Fix:** Reset the scroll state (key `rememberScrollState` on the result id / state class, or call `scrollState.scrollTo(0)` when `CheckState` changes class or the result id changes).
  - **Screenshots:** `docs/screenshots/android/qa7-checkfirst.png`, `docs/screenshots/android/qa7-layout-glitch.png`
  - **Fixed:** the Check screen's scroll state resets to the top whenever the phase or the result changes (`LaunchedEffect(s.phase, s.result) { scrollTo(0) }` in `CheckScreen.kt`); typing and a second opinion arriving never move it; the verdict heading keeps its polite live region. Screenshot `qa7-p1-01-fixed.png`.

- [x] **QA7-P1-02: After "Explain in detail", the verdict card still says Gemini has not read the message**
  - **Where:** Check tab, check-first (or scam) result after a second opinion, then Back to the verdict.
  - **What:** The card still shows the amber box "This was a quick check only. We check with you before using the cloud. Gemini hasn't read this yet." with its "Check with Gemini in the cloud (masked)" button, and the tag still says "Quick check only", although the cloud has answered (Under the hood shows 1 cloud call).
  - **Why it matters:** The card contradicts the provenance the app claims to show on every verdict. That is exactly the "where did it run" signal the judging criteria reward.
  - **Fix:** When a second opinion exists for the current check, hide the quick-check-only box and show the "Cloud, masked" tag (or "Quick check, then Gemini second opinion"); also hide the redundant button.
  - **Screenshot:** `docs/screenshots/android/qa7-stale-quickcheck.png`
  - **Fixed:** with a second opinion ready, the slip drops the quick-check-only box and its button, shows "Gemini in the cloud has read the masked copy." with the opinion title, the tag "Quick check, then Gemini (masked)", "Read the second opinion", and the real masked bytes instead of "0 bytes" (`CheckScreen.kt` Result/ProvenanceTag/WhereLine/Provenance). Test `CheckSlipTest.afterASecondOpinionTheSlipNoLongerSaysQuickCheckOnly` (quick result + opinion). With P1-03 the usual path is now the masked cloud check first, then Explain: `qa7-p1-02-fixed.png` shows that slip after Back ("Cloud, masked", "Read the second opinion", no quick-check box).

- [x] **QA7-P1-03: A check-first result has two identical dark primary buttons that both go to the cloud, plus "Report this scam"**
  - **Where:** Check tab, "Check first" verdict with Nano unavailable and Ask before cloud on.
  - **What:** "Check with Gemini in the cloud (masked)" (inside the amber box) and "Explain in detail" are both full-width dark buttons and open the same consent sheet. Below them is "Report this scam" on a message that was only rated "Check first".
  - **Why it matters:** Two primary actions with different names for one action confuse a worried parent, and the third button calls a doubtful message a scam.
  - **Fix:** While the quick check is the only result, show one primary cloud button (hide "Explain in detail"). Show "Report this scam" only for the scam verdict, or call it "Report this message" for check first.
  - **Screenshot:** `docs/screenshots/android/qa7-checkfirst.png`
  - **Fixed (web `canAskCloud` + `reportLabel`):** while the quick check is the only answer, "Check with Gemini in the cloud (masked)" is the one primary action and "Explain in detail" is hidden; the report button says "Report this scam" for a scam only and "Report this message" for check first (slip and History detail). Tests in `CheckSlipTest`. Screenshot `qa7-p1-03-fixed.png`.

- [x] **QA7-P1-04: Opening a warning, a shared message or a sample puts the cloud question in front of the verdict**
  - **Where:** SMS warning tap, share text, "Try it with a sample scam" notification tap.
  - **What:** The first thing the user sees is the bottom sheet "Send a masked copy to Gemini?" on top of a dimmed verdict. For the sample, the question is asked about an invented message. The verdict screen already has its own "Check with Gemini in the cloud (masked)" box, so the sheet could wait.
  - **Why it matters:** A person who just tapped "This looks like a fake message" wants the answer first. A judge doing the sample flow sees a privacy prompt before the stamp.
  - **Fix:** For entries from a warning, a share or a sample, show the quick verdict and let the user tap the cloud button; open the sheet only from that button. Keep the sheet for the typed flow if you prefer.
  - **Screenshots:** `docs/screenshots/android/qa7-consent.png`, `docs/screenshots/android/qa7-sample-opened.png`
  - **Fixed:** the consent sheet never opens by itself (typed, shared, SMS / notification warning, sample): the quick verdict comes first and the sheet opens only from "Check with Gemini in the cloud (masked)", as on the web (`CheckController.finish`). Tests updated (`CheckControllerTest`, `HistoryPrivacyTest`, `ScreenshotTest` call `askCloud()`), new `openedWarningsSharesAndSamplesShowTheVerdictBeforeAnyCloudQuestion` and `CheckSlipTest.anOpenedSampleShowsTheVerdictFirstAndNoReport`. Screenshot `qa7-p1-04-fixed.png`.

- [x] **QA7-P1-05: Switches in "off" are very low contrast and have no On/Off text**
  - **Where:** Privacy tab, "Your choices" (Check message notifications, Larger text).
  - **What:** The off state is a pale grey track with a near-white thumb on a pale background. It is hard to tell from the on state at a glance and fails the 3:1 non-text contrast rule. The onboarding summary shows "On"/"Off" text, but Privacy does not.
  - **Why it matters:** The Privacy screen is where the app proves its promises. Older users cannot tell what is on.
  - **Fix:** Use a darker off track (for example the `ink-3` colour with a visible outline) and add a small "On" / "Off" word next to each switch, as in onboarding.
  - **Screenshot:** `docs/screenshots/android/qa7-privacy-switches.png`
  - **Fixed:** one `SsSwitch` for every switch row: off = sunk track with an ink-2 outline and an ink-2 thumb (about 7:1 on white), on = ink track with a white thumb, plus a visible "On" / "Off" word (hidden from TalkBack; the row already reports the state). Screenshot `qa7-p1-05-fixed.png`.

- [x] **QA7-P1-06: Absolute privacy wording contradicts the consent sheet**
  - **Where:** Privacy tab "Never sent: Names, Removed before anything leaves"; consent sheet "Check for any name it missed".
  - **What:** Privacy promises names are never sent, while the consent sheet admits the detector can miss names (the web had the same gap, QA1-P0-01). The result footer's "names we recognise" is accurate; the Privacy list is not.
  - **Why it matters:** The privacy claim is the idea being judged, and the screen next to it admits a limit.
  - **Fix:** Reword the Never sent row to "Names and numbers we recognise" and keep "Check the preview" under Sent only when needed.
  - **Screenshots:** `docs/screenshots/android/qa7-consent.png`
  - **Fixed:** "Never sent" now reads "Masked or kept back before anything leaves" with "Names it recognises (you see the masked copy first and can hide any it missed)", plus the web's footnote that an unusual name can be missed; the subtitle no longer promises "never anything that identifies a person". Screenshot `qa7-p1-06-fixed.png`.

### P2: polish

- [ ] **QA7-P2-01: History rows each carry a full red or green stamp, with different widths**
  - **Where:** History list. The headings start at different x positions because the stamps are different widths (SCAM vs LOOKS SAFE), and the list becomes the loudest screen in the app.
  - **Fix:** Give the mini stamp a fixed-width cell, or use a small verdict word plus a coloured edge, and keep the real stamp for the result.
  - **Screenshot:** `docs/screenshots/android/qa7-history.png`

- [ ] **QA7-P2-02: At font scale 1.3 with "Larger text" on (effective 1.56), the top bar and buttons break**
  - **Where:** Check tab. The "No Gemini Nano" tag wraps to two lines and presses against the wordmark; "Check this message" wraps and is taller than "Paste" (84 dp vs 53 dp) with left-aligned text. Font scale 1.3 alone was fine, and the consent sheet fit.
  - **Fix:** Shorten the tag at large sizes (or show a status icon), centre button labels, give paired buttons equal heights (`IntrinsicSize.Min`).
  - **Screenshot:** `docs/screenshots/android/qa7-fontscale-check.png`

- [x] **QA7-P2-03: "Delete this check" has no confirmation and no undo**
  - **Where:** History detail. One tap deletes and returns to the list. Fix: a snackbar "Check deleted. Undo".
  - **Fixed:** "Delete this check" returns to the list with a "Check deleted. Undo" bar (10 s, or until you leave History); Undo puts the same masked row back (`history/DeleteWithUndo.kt`, test `HistoryDaoTest.deleteOneThenUndoRestoresTheSameRow`).

- [ ] **QA7-P2-04: The History detail has numbered reasons but no matching marks in the masked message**
  - **Where:** History detail. The web and the live result number the flags inside the message; here the numbers have no marks and there is no meter. Fix: reuse `FlaggedMessage` over the masked text where flag quotes survive masking.

- [x] **QA7-P2-05: Time format mismatch.** History and Under the hood show "Today, 18:23" (24-hour) while the phone shows 6:24 (12-hour). Fix: follow `DateFormat.is24HourFormat`. Fixed: History and Under the hood follow `DateFormat.is24HourFormat` ("Today, 6:24 PM"); test in `HistoryFilterTest`.

- [x] **QA7-P2-06: Scam warning notifications are silent**
  - **Where:** `dumpsys notification`: the `scam_warnings` notifications have importance 4 but flags `SILENT` and `ONLY_ALERT_ONCE`. The content itself is good (title "This looks like a fake “account blocked” message", "From a number ending in 18", `vis=PRIVATE` with a public version, no message words). Because the system Messages app is the loud one, a quiet warning may be missed. Fix: allow the default sound for the first warning of the day, or document the choice.
  - **Screenshot:** `docs/screenshots/android/qa7-notification.png`
  - **Fixed:** new channel `scam_warnings_v2` (IMPORTANCE_HIGH, default notification sound, vibration); the old silent `scam_warnings` channel is deleted (channels can't be changed after creation); the warning uses `DEFAULT_ALL` and `CATEGORY_MESSAGE`.

- [ ] **QA7-P2-07: Onboarding step 3 (notification access) is a wall of text**
  - **Where:** Onboarding, second permission page. Four paragraphs and a full app list before the button. Honest, but an older relative will not read it. Fix: one sentence plus three short lines (reads, stays, how to stop), or an expandable "Details".
  - **Screenshot:** `docs/screenshots/android/qa7-onboarding-3b.png`

- [x] **QA7-P2-08: "Share masked scam reports" is on by default.** Reporting still needs a preview and a confirm, so this is not a leak, but an opt-out default sits oddly next to the other "ask first" defaults. Fix: default off, or say "Asks you each time" in the row text. Fixed: "Share masked scam reports" is off by default; its row says "Off until you turn it on…", and tapping a report button while it is off explains exactly which switch to turn on in Privacy (the sheet's "Open privacy settings").

- [ ] **QA7-P2-09: Under the hood and More details**
  - "Try it with a sample scam" sits between the legend and "This phone" on Under the hood and is out of place for a judge reading the log. The "Second-opinion model" shows `gemini-3.5-flash-lite`, the same as the cloud model, while the web uses a larger model for the second opinion: check that this is intended. More has no app licence line (Apache-2.0) or source link, only the font licence.
  - **Screenshots:** `docs/screenshots/android/qa7-hood.png`

- [ ] **QA7-P2-10: Scams this week.** The big "9" and "9 reports, up 125%" say the same thing; the sparkline has no day labels; "Roman Urdu" is a language filter in the same "Show" row as the channel filters. Fix: drop the repeated number, add "Mon to Sun" end labels, put language in its own row.
  - **Screenshot:** `docs/screenshots/android/qa7-community.png`

- [x] **QA7-P2-11: Privacy page first line.** "Your messages stay on your phone. Here's exactly what doesn't." reads oddly; "What stays on your phone, and what doesn't" says the same in plainer words. Fixed: "What stays on your phone, and what doesn’t".

### What works well

- Design system fidelity is high: paper background, Bitter headlines and Fira body, the rotated double-border stamp with ink grain is the one loud element, flat 1 px lines, no emoji, sentence-case labels, no arrows on buttons.
- Every verdict shows where it ran ("Cloud, masked in 1.7 s", "Quick check instantly", "Checked instantly on this phone. Nothing was sent.", "0 bytes sent") and the headline is one plain next step ("Delete it. If you're worried, open your wallet or bank app yourself, or call the helpline printed on your card.").
- Flags are numbered in the list and underlined with matching superscripts in the message.
- The consent sheet is clear: placeholders rendered as chips ("Person 1", "CNIC 1", "Phone 1"), an exact preview, and "Send the masked copy" and "Don't send" of equal size.
- Stored data stays masked: History shows "Dear Person 1, ... Phone 1", never the name or number; Under the hood shows only masked payloads and "Stayed on this phone. Nothing left this phone"; the SMS notification text carries no message content and is `vis=PRIVATE` with a public version.
- Back works at every level (sheet, explain, detail, More sub-pages, Check, exit), and the delete-all dialog defaults to the safe choice ("Keep them").
- Touch targets and labels: every measured target is 48 dp or larger; stamps and the confidence meter expose content descriptions ("Verdict: Scam. Very likely."), the sparkline reads "Reports per day this week: 1, 0, 1, 2, 1, 2, 2".
- Under the hood is a strong judge page: a plain legend of the three modes, Remote Config values marked "(remote)", and a step-by-step log per check.
- Larger text and the system font scale both work on the main screens and stack as documented.

---

## QA round 1 (2026-11-29)

**Scope and method.** Hosted https://scamshield-drgth.web.app (production build, App Check reCAPTCHA Enterprise) and dev http://localhost:5173 (current working tree, including uncommitted agent work). Chrome DevTools MCP at 1440x900 and 390x844 (DPR 2). Screenshots are in `docs/screenshots/qa/`. MCP tabs report Gemini Nano "unavailable" (a known tooling quirk), so every model check here took the **masked cloud path**. That is the worst case for privacy, and it is also what a judge without Nano sees. Real cloud calls used: **2** (one `gemini-3.5-flash-lite` verdict returned 200, one `gemini-3.5-flash` second opinion returned 429). I did not load the extension live because Nano was busy with the eval run. The extension review is based on its code and the existing `docs/screenshots/ext-*.png`.

**Hosted build changed during QA.** At about 05:15 the hosted /community, /practice and /family were placeholders, and Under the hood said "Remote Config isn't connected in this build yet". A redeploy at about 05:24 (`index-B_0dJTQB.js`) fixed all of this, and I re-checked it. Findings below are against the newest code unless they say otherwise.

### P0: blocks the demo

- [x] **QA1-P0-01: Names the local detector misses reach the cloud unmasked (privacy invariant)** (core, web-check-side, web-pages)
  - **What:** On the masked path (no Nano, which covers the hosted demo for most judges), only `detectNames()` finds names. In the hosted check, the request body of the `gemini-3.5-flash-lite:generateContent` call (reqid 98) contained `Contact Jibran Malik if needed.` verbatim. "Bilal", both numbers and the account were masked. The second-opinion request (reqid 101) carried the same unmasked name. An offline probe of `maskText(t, detectNames(t))` gave these results:
    - `Contact Jibran Malik`: unmasked.
    - `my mother's name is Shamim Akhtar`: unmasked.
    - `I am Sarah Johnson`: became `[PERSON_1] Johnson`, so the surname leaked.
    - `Dear Mr. Qureshi`: became `[PERSON_2]. [PERSON_1]`, so "Mr" was masked as a person.
    - `92 300 0000123`: masked, but as `[ACCOUNT_1]` instead of a phone.
  - **Copy that the leak makes untrue:**
    - The /check result says "Names and numbers were masked first."
    - /check/explain says "Your laptop removed everything that could identify you or the people in the message."
    - /privacy and the landing page list "Never sent: Names".
    - /privacy says "before anything is sent ScamShield shows you exactly what Gemini will see". That is false by default: "Ask me before getting a second opinion" is off, and the verdict was sent automatically without a preview.
  - **Evidence:** `docs/screenshots/qa/qa-check-result-cloud-1440.png` (the left message box shows "Jibran Malik" not highlighted), `docs/screenshots/qa/qa-explain-error429-1440.png` ("Will be sent to Gemini" box contains "Jibran Malik"), and request body reqid 98 in hosted tab session.
  - **Fix:**
    1. `packages/core/src/names.ts`: mask a capitalised word that follows a detected first name (surname); capitalised words and bigrams after cue words ("Contact", "Regards,", "name is", "I am", "this is", "Officer", "Mr/Mrs/Ms/Dr", "Dear", "Uncle/Aunty/Baji/Bhai"); and handle honorifics so "Mr." is not tagged as a person.
    2. Add the probe strings above to the privacy test.
    3. On the masked path when Nano is unavailable, default "Ask me before getting a second opinion" to ON, or show the masked preview with "Anything else to hide?" (already built for reports) before the first cloud call.
    4. Soften the absolute copy: "Names we find are masked", and drop "Never sent: Names" in favour of "Masked before anything leaves".
  - **Fixed (web, 2026-11-29):** "Ask me before using the cloud" is ON by default (`lib/settings.ts`), so without Nano the user sees the exact masked text before anything is sent. Privacy copy made honest everywhere in apps/web ("numbers and the names we recognise are masked"; explain page no longer says "removed everything that could identify you"; privacy columns list "Names we recognise (you see the text before it goes)" instead of "Names"). **Still open:** core name detection (names.ts) and `residualNameRisk` (not exported yet, so no "these words might be names" list), and an "Anything else to hide?" field before the first cloud check needs core `CheckOptions` extra names.
  - **Fixed (extension part, 2026-11-29):** ask-before-cloud is now automatic by default in the extension: when Gemini Nano isn't available, nothing leaves the laptop until the user taps "Check with Gemini in the cloud (masked)", and the card shows exactly the masked text that tap sends ("This is exactly what Gemini will see:"). The user's explicit choice still wins. `apps/extension/src/offscreen/handler.ts` (`askFirst`, `cloudPreview`), `src/content/card.ts` (`askBlock`), `src/lib/stats.ts` (`askBeforeCloud: null` = automatic); tests in `apps/extension/test/routing.test.ts`. Core name detection (items 1, 2) and the web copy (item 4) are not extension work.
  - **Round 2 (verified fixed):** offline probe `maskText(t, detectNames(t))` now gives `Contact [PERSON_1]`, `name is [PERSON_1]`, `I am [PERSON_1]`, `Dear Mr. [PERSON_1]`, `to [PERSON_1] at the gate` (Zorawar). Live in the extension with Nano stubbed unavailable: s04 got a rules-only card, no cloud request until the tap, and the request body after the tap held `[PERSON_1]`, `[PHONE_1]`, `[ACCOUNT_1]` only. Left over: `92 300 0000123` is still masked as `[ACCOUNT_1]` (QA2-P2-13).
- [x] **QA1-P0-02: Judges cannot get the extension** (docs, extension)
  - **What:** Every page's top bar has "Install the extension", and the landing has "Get the Chrome extension". Both go to `/#install`, which says "The download link is coming soon. See the README on GitHub." The README has no install steps either. The WhatsApp and Gmail extension is the Tier 1 core demo and the Web/Chrome track entry.
  - **Evidence:** `docs/screenshots/qa/qa-landing-1440.png` (bottom section).
  - **Fix:** Build a release zip (with the release-only debug token flow already prepared in `a3d71e4`). Attach it to a GitHub Release, link it from `#install` and the README, and include the 3 load-unpacked steps in the README.
  - **Extension part (2026-11-29):** `pnpm --filter @scamshield/extension package` now writes `apps/extension/release/scamshield-extension-<version>.zip` + `.sha256` (release App Check debug token; see `apps/extension/ARCHITECTURE.md` "Release zip"). Hosting the zip and the README/landing link are still open (docs, web).
  - **Round 2 (verified fixed):** https://github.com/Shaharyar16/scamshield/releases/latest/download/scamshield-extension.zip returns 200 (790 KB). The zip has `manifest.json` at its root, matches only `web.whatsapp.com` and `mail.google.com`, has no mock origins, and holds only the release token. README "Try it" has the load-unpacked steps. Still open: the release is tagged v0.9.0, but its zip says 1.0.0. Judges also have nothing to test it on (QA2-P1-06).
- [x] **QA1-P0-03: README misses required sections (hackathon requirement 5)** (docs)
  - **What:** `README.md` (38 lines) has the value proposition and the hybrid table. It is missing the features list, setup and run instructions, test instructions, the hosted demo flow for judges, and the "what was built during the hackathon" summary. **Round 2: fixed.** All the requirement-5 sections are present. The inaccuracies left are listed under QA2-P1-05 and QA2-P2-09 to 11. Originally it even said "_(Full feature list, architecture diagram, setup and testing instructions are completed during the build)_".
  - **Evidence:** `README.md:23`.
  - **Fix:** Write the Phase 5 README now, not at the end. Include: features, how hybrid inference is used with file pointers (`apps/web/src/lib/firebase.ts`, `packages/core/src/router.ts`), App Check, setup (`.env.example`), `pnpm test`, judge test steps (hosted URL, the example buttons, Under the hood, extension zip), and what was built during the hackathon.
- [ ] **QA1-P0-04: The cloud daily quota can take the second opinion down during judging** (web-check-side, extension)
  - **What:** The 429 body says: `Quota exceeded for metric generate_content_free_tier_requests, limit: 20, model: gemini-3.6-flash ... per day`. The hosted "Explain in detail" call failed, and the UI said "Gemini is busy right now. Please try again in a minute." That is wrong for a daily cap. Since the 05:24 redeploy, Remote Config sets `cloud_model_deep = gemini-3.5-flash-lite` with a deep-to-fast fallback, and dev `ExplainPage.tsx:281` has daily-limit copy. Flash-lite is also limited, though, and every no-Nano check on the hosted site spends cloud quota. One busy judging day can exhaust it.
  - **Evidence:** `docs/screenshots/qa/qa-explain-error429-1440.png`, and the 429 response body of reqid 101.
  - **Fix:**
    1. Confirm the flash-lite daily limit for the project.
    2. Keep stage 0 results local for clear-cut cases, so the cloud is not called when the rules score is already decisive on the masked path.
    3. Cache second opinions per masked text in sessionStorage, so retries and back-navigation don't re-spend quota.
    4. Make sure the quota error state keeps the first verdict's next step visible, so the page never ends on just "We couldn't get a second opinion".
    5. Re-test once the quota resets.
  - **Fixed (web, 2026-11-29):** daily-limit copy ("Gemini in the cloud has hit its daily limit. The check on this laptop still works."), no retry button for the daily limit, and the page keeps "Your laptop's verdict still stands" + its next step. Deep→fast model fallback on 429 and Remote Config model names (`lib/cloudFallback.ts`). **Still open:** caching second opinions per masked text; re-test after the quota resets.
  - **Fixed (extension, 2026-11-29):** Remote Config `cloud_model_fast` / `cloud_model_deep`, deep→fast retry on 429, and the card / link card say "Gemini in the cloud has hit its daily limit. The check on this laptop still works." with no retry (`apps/extension/src/lib/cloudModels.ts`). With automatic ask-first, checks without Nano no longer spend cloud quota until the user taps.

### P1: visible to judges

- [x] **QA1-P1-05: Under the hood reports a failed second opinion as a success, and says nothing was sent** (web-pages)
  - **What:** The row for the 429 call shows a SCAM stamp, "Second opinion", "Cloud, masked", "under 0.1 s" and "2.0 KB, masked". Only the expanded details show "Failed: ... 429". The expanded panel also says "Stayed on your laptop: Nothing left this laptop for this check." That contradicts the 2.0 KB that was sent. This is the judges' page, so it must be exactly right.
  - **Evidence:** `docs/screenshots/qa/qa-under-the-hood-failed-row-1440.png`. `UnderTheHoodPage.tsx:544` derives `sent` from `e.maskedPayload`, which `checkSession.ts:317` only sets on success.
  - **Fix:**
    1. Log the masked payload when the call is attempted, not when it succeeds.
    2. For failed calls, show "Failed (daily limit)" in the "Furthest step" column instead of a verdict stamp.
    3. Show the real request time, not the parent row's latency.
  - **Fixed (2026-11-29):** failed second opinions are logged with `failed`, the masked text that was attempted, and the real request time; the row shows "Failed (daily limit)" / "Failed (busy)" instead of a verdict stamp, the panel says "Sent to Gemini (masked), no answer came back", and "0 bytes" reads "Nothing sent".
- [x] **QA1-P1-06: On mobile the verdict comes after the message and stats** (web-check-side)
  - **What:** At 390px the order is message, "Check another message", stats, and only then the verdict slip. The verdict is below the fold. The design-system "Responsive" section says the verdict slip comes first after a check.
  - **Evidence:** `docs/screenshots/qa/qa-check-result-safe-rules-390.jpeg`.
  - **Fix:** Below 1000px, after a result, move the slip first (`order:-1` on the aside, or render order), and scroll or focus it (focus already moves to the h2).
  - **Fixed (2026-11-29):** below 1100px the slip comes first after a check (`.check-grid.has-result .check-side{order:-1}`). Screenshot `check-result-safe-mobile-390.png`.
- [x] **QA1-P1-07: The "Looks safe" stamp is oversized and collides with the category label** (web-check-side)
  - **What:** The green stamp (two words, 44px) is wider than the slip's text column would suggest. Its rotated outline touches the "Ordinary message" `.kind` line beneath it. It is also louder for a safe result than the SCAM stamp is for a scam.
  - **Evidence:** `docs/screenshots/qa/qa-check-result-safe-rules-1440.png` and `-390.jpeg`.
  - **Fix:** Add `margin-bottom` of about 18px to the slip's stamp row. Consider a smaller `.big` size for multi-word stamps (Looks safe, Check first) so all three verdicts carry similar visual weight.
  - **Fixed (2026-11-29):** two-word stamps in the slip are 36px (28px ≤400px) with 26px below, so they clear the category line and weigh the same as SCAM.
- [x] **QA1-P1-08: Two different "next steps" on one verdict** (web-check-side, core)
  - **What:** The family-emergency result headline reads "Do not send any money. Call your family member on their known, original number to verify." Directly below it, the "What to do" box says "Delete it and don't reply. If you're worried, contact the company or person yourself…". The rule is "one plain next step". "Company" is also wrong for a family emergency.
  - **Evidence:** `docs/screenshots/qa/qa-check-result-cloud-1440.png`.
  - **Fix:** Make the "What to do" text category-specific (family_emergency: "Call them on the number you already have. Ask something only they would know."), or drop the box when the h2 already is the next step.
  - **Fixed (web, 2026-11-29):** "What to do" is category-specific (`NEXT_STEP_BY_CATEGORY` in `lib/verdictLabels.ts`; family emergency: "Call them on the number you already have. Ask something only they would know."), generic only when the category has none.
- [x] **QA1-P1-09: Text contrast fails AA wherever `--ink-3` carries meaning** (web-pages, web-check-side)
  - **What:** `#7F8C97` measures 3.02:1 on paper and 3.44:1 on white. Lighthouse flags:
    - the community table headers and the category sub-labels ("Asks for CNIC and a code");
    - the landing `.fine` line and "Not in your contacts".
  - Source review finds the same colour on:
    - the slip category `.kind` ("Family emergency money request");
    - `.slip-meta` ("Where this was checked", "How sure we are");
    - `.acts .hint`;
    - `.msg .from`.
  - **Evidence:** the Lighthouse reports (community 95, landing 95). `apps/web/src/styles/components.css:66,75,79,89`.
  - **Fix:** As `design-system.md` already recommends, use `--ink-2` for any text that must be read. Keep `--ink-3` for icons and decorative rules only.
  - **Fixed (2026-11-29):** `--ink-3` is now `#5D6973` (4.9:1 on paper, 5.6:1 on white, ≥4.5:1 on sunk and the washes) in `styles/tokens.css`.
  - **Fixed (web-pages):** community table headers and category sub-labels now use `--ink-2` (`pages/community/community.css`). History, practice and family page text already used `--ink-2`; `--ink-3` remains only on input placeholders, the history row chevron and the "same" sparkline stroke (decorative).
- [x] **QA1-P1-10: Under the hood, Spot the scam and Family circle can only be reached from the footer** (web-pages)
  - **What:** The page built for judges ("makes the hybrid inference visible") is not in the top bar or the mobile menu, and nothing on a /check result links to it.
  - **Evidence:** the top bar in every screenshot.
  - **Fix:** Add "Under the hood" to the top nav, or add a quiet "See every step of this check" link next to the slip's "Where this was checked" tag. Consider a "More" group for Practice and Family.
  - **Fixed (2026-11-29):** a "More" disclosure in the top bar (Under the hood, Spot the scam, Family circle; `layout/MoreMenu.tsx`), already in the mobile menu, plus "See every step of this check" under each /check result. The bar switches to the menu at ≤1240px so nothing scrolls sideways.
- [x] **QA1-P1-11: The family dashboard can't be seen without Google sign-in** (web-pages)
  - **What:** Hosted /family offers only "Sign in with Google" and "I have a code from my family". The full dashboard (alerts, linked laptops, code) exists only behind `?preview=` in DEV builds (`FamilyPreview.tsx:1`). Clicking sign-in opened the Google account page. The button stays on "Signing in…" while the popup is open, and the console logs `Cross-Origin-Opener-Policy policy would block the window.closed call`. Google sign-in is still a "Needs human" item.
  - **Evidence:** `docs/screenshots/qa/qa-family-signedout-1440.png`, `qa-family-signin-click-1440.png`, `qa-family-dashboard-devpreview-1440.png`.
  - **Fix:** Ship a clearly labelled read-only example ("See an example dashboard", with invented data and an "Example" tag) in production. Also confirm that closing the popup returns the button to its idle state.
  - **Fixed (web-pages):** shipped a read-only example dashboard at `/family?example=1` (`pages/family/FamilyExample.tsx`, data in `pages/family/exampleData.ts`), reached from the signed-out view ("Not ready to sign in? See an example dashboard"). An amber banner says "Example — not real alerts… The family, laptops and messages are made up." and has "Back to family circle". It makes no Firestore reads or writes, has no Remove buttons, and the code card says "Example code. It won't link a real laptop." The sign-in button no longer stays on "Signing in…": when the window regains focus and the popup hasn't resolved within 2 s, it goes back to idle and shows "Sign-in didn't finish…" (a late success still switches the page through the auth watcher). Screenshots: `family-example.png`, `family-mobile-390.png`, `family-signed-out.png`. Real Google sign-in is still "Needs human".
- [x] **QA1-P1-12: Extension warning-card copy is raw Gemini Nano output** (extension, core)
  - **What:** The card body is `r.advice` verbatim (`card.ts:84`). Examples:
    - Scam card: "Be cautious of unsolicited messages claiming lottery winnings; do not share personal information."
    - Check-first card: "Be cautious; don't call strangers; assess the context further."
    - Gmail card: "...contact wallet provider directly."
  - These are semicolon chains, not plain English, and not one next step. The design's card says "They want your CNIC and a login code. BISP never asks for these on WhatsApp. We've disabled the link." The same screenshot shows an ordinary "Can you call me when you're free? Need to discuss the plan for Eid." marked Check first, with "Eid" underlined. Calibration in `router.ts` may fix this, but it needs re-checking with real Nano.
  - **Evidence:** `docs/screenshots/ext-whatsapp-card-scam.png`, `ext-gmail-card-scam.png`.
  - **Fix:** Build the card body from hand-written, category-specific copy plus the top red-flag reason. Keep the model's advice for the "Why?" panel only. Re-shoot the card screenshots on the current build.
  - **Fixed: 2026-11-29 (extension):** the card line is our own plain copy per category for scams and one next step for "Check first" (`cardLine()` in `apps/extension/src/content/card.ts`); Gemini Nano's advice and red-flag reasons appear only under "Why…". Card screenshots re-shot (`ext-whatsapp-card-scam.png`, `ext-report-*.png`).
- [x] **QA1-P1-13: The popup overflows once all settings are shown, and test data is visible** (extension)
  - **What:** With the link check, large text and family rows, the popup scrolls. The family row ("Leave family circle") is cut off behind the footer. The family name shown is "Test family (extension check, delete me)".
  - **Evidence:** `docs/screenshots/ext-popup-family-settings.png`.
  - **Fix:**
    1. Move the settings rows (link check, large text, family) to a compact "Settings" section or onto the welcome or settings page, and keep the popup within about 600px.
    2. Pad the scroll area so the last row clears the footer.
    3. Delete the test family docs from Firestore before recording the video.
  - **Fixed: 2026-11-29 (extension):** the link check, large text, share-reports and family rows live in one collapsible "Settings" section (closed by default, so the popup fits in 600px); extra bottom padding keeps the last row clear of the sticky footer. The test family docs were deleted earlier; screenshots re-shot with the invented "Khan family" (`ext-popup-normal.png`, `ext-popup-family-settings.png`, `ext-popup-large.png`).


### QA round 1 — axe

Automated with `e2e/a11y.spec.ts` (`pnpm e2e`, @axe-core/playwright 4.14.1): every route at 1280 and 390 px, WCAG 2.0/2.1 A + AA tags, failing on serious or critical violations. Routes: /, /check (empty and a stubbed cloud result), /check/explain, /history (empty, and the dev `?demo=1` list with an expanded row), /community, /privacy, /under-the-hood, /practice (intro, question + feedback), /family (signed out), /family?example=1, 404. Result 2026-11-29: 26 pass, 2 marked `test.fixme` (below).

- [x] **QA1-AXE-01** (web-check-side, shared component): `color-contrast` [serious] on `.tag-lat`, the latency inside the cloud `SourceTag` ("Cloud, masked · 14.8 s") on the /check result, at 1280 and 390 px. Cause: `.tag .tag-lat{font-weight:400;opacity:.85}` in `apps/web/src/styles/components.css`. The blue `--cloud` on `--cloud-wash` is about 4.5:1, so any fade drops it below AA. Fix: remove `opacity:.85` (keep `font-weight:400` for the quieter look). Then remove `fixme` from the "check /check (cloud result)" case in `e2e/a11y.spec.ts`. **Round 2: fixed.** `components.css:34` has no opacity, and no route sets `fixme`.
- [x] **QA1-AXE-02** (web-pages): /history list `color-contrast` [serious] on the amber "Check first" mini stamp, plus `.tag-lat` inside expanded rows.
  - **Fixed (web-pages):** history mini stamps use the text-safe `--amber` at 19px/900 (large text, about 3.7:1 against a 3:1 threshold), and history tags show latency without the fade (page CSS). The stamp column is 164px.
- [x] **QA1-AXE-03** (web-pages): /history `label-content-name-mismatch` [serious] on every row button (the `aria-label` didn't contain the visible preview and time text).
  - **Fixed (web-pages):** no `aria-label`. The name now comes from the visible text ("Verdict: Scam. Fake prize message. Today, 10:42, WhatsApp, Checked on this laptop"), and the long masked preview is the button's description (`aria-describedby`).
- Observation (core, not axe): a real dev check stored the history preview "…Hand the Rs 1,450 fee to Zorawar at the gate…". The name "Zorawar" was not caught by `detectNames`, so it stayed in the local-only preview. It is not a cloud leak, but worth adding to the core name list or to the residual-name heuristics.

### Security pass (Phase 5, 2026-11-29)

Full write-up in `docs/SECURITY.md`. The rules audit (firebase-security-rules-auditor) scored 4/5. There were no critical, major or moderate holes, so `firestore.rules` is unchanged.

- [ ] **QA1-SEC-01** (human, console): Firestore and Auth App Check are not enforced (only AI Logic is). Anonymous clients can create unlimited reports, and alerts for their own families. Fix: in Firebase console > App Check, enforce Cloud Firestore once the metrics show verified traffic. The extension's debug token and the hosted reCAPTCHA Enterprise provider are already registered.
- [ ] **QA1-SEC-02** (minor, rules): no rate limit on `reports` create (`firestore.rules:264`) or on alert create (`:299`). Fix after the hackathon: a per-uid counter document, or a Cloud Function writer. App Check enforcement (SEC-01) is the cheap first step.
- [ ] **QA1-SEC-03** (minor, rules): any signed-in user can `get` a join code (`:306`). The space is 31^6 and codes last at most 24 h, so guessing one is impractical and runs into quota first. Expired codes are never deleted. Fix (human): a Firestore TTL policy on `joinCodes.expiresAt`. Optional: a shorter TTL.
- [ ] **QA1-SEC-04** (minor, defence in depth): `looksMasked` (`:116-127`) can't catch names, or numbers split by `/`, `_` or commas. This is accepted because dates and amounts use those separators. The client redactor and the masked preview are the main guard.
- [ ] **QA1-SEC-05** (extension) (round 2: still open; the release manifest has `use_dynamic_url: false` on all three entries): `web_accessible_resources` exposes fonts and content-script chunks to WhatsApp and Gmail with `use_dynamic_url: false`, so those sites can detect the extension. The chunks contain no config or tokens (checked). Fix: `use_dynamic_url: true`.
- [x] **QA1-SEC-06** (core, test data) (round 2: fixed in b42b9db; a grep finds no non-0000 numbers or real-provider emails in those files): real-looking numbers without a 0000 block in `packages/core/test/practice.test.ts:25,33` and `docs/features/practice.md:124` (a real-looking mobile number, a real-looking +92 number). A real-provider email, a real-provider email address, in `packages/core/test/redact.test.ts:27,30,31,78` and `scripts/rules-tests/README.md:25`. Fix: keep each "real-looking" shape, but use an unassigned prefix and an `.example` domain.
- [ ] **QA1-SEC-07** (web, human): restrict the public Firebase web API key to the Firebase APIs in use (Google Cloud console > Credentials). Referrer restrictions would break the extension, so restrict by API only.
- [x] **QA1-SEC-08** (hosting): no security headers. **Fixed (web-pages):** `firebase.json` now sends a CSP (reCAPTCHA Enterprise, Firebase, Google sign-in popup, self-hosted fonts, a hash for the one inline script), plus `nosniff`, `Referrer-Policy`, `Permissions-Policy` and `COOP: same-origin-allow-popups`. Verified on a local server sending the same headers, with no CSP violations across landing, /check (quick look and screenshot), /community (App Check exchange, Firestore), /family (Google popup and auth iframe), /practice, /under-the-hood. **If the inline script in `apps/web/index.html` changes, update its sha256 in `firebase.json`.**
- Clean: no debug token, private key, service account or extra API key in tracked files, git history or bundles. `.env.local` was never committed. The release extension zip contains only the release token.
- Minor, not security: Chrome logs the issue "Incorrect use of `<label for=FORM_ELEMENT>`" on `/check?mode=screenshot` after dropping an image (web-check-side).

### P2: polish

- [x] **QA1-P2-14** (web-check-side, web-pages): Mask chips leave a visible gap before punctuation ("Person 1 . My phone", "Phone 1 . I'm"). Evidence: `qa-explain-error429-1440.png`, community rows. Fix: no margin on the chip's right side, or `margin-inline:0 .1em`, and no whitespace in the JSX around the chip.
  - **Fixed (2026-11-29):** mask chips use core `splitMasked`, no whitespace around them, and tighter padding.
  - **Fixed (web-pages):** on /community, /history and /family the chips are tighter (`padding:1px 4px`, page CSS). Measured in the DOM, the closing quote or punctuation starts exactly at the chip edge; the JSX has no whitespace around chips.
- [x] **QA1-P2-15** (web-pages): Under the hood cards wrap code mid-token: `LanguageModel.availability(` / `)` on two lines, `gemini-3.5-` / `flash-lite`. Evidence: `qa-under-the-hood-1440.png`. Fix: `white-space:nowrap` on short `code` chips, or `overflow-wrap:anywhere` only for long ones.
  - **Fixed (2026-11-29):** short `code` in Under the hood cards no longer wraps mid-token; model names come from Remote Config.
- [x] **QA1-P2-16** (web-pages): History has two near-duplicate subtitles: "Saved only on this laptop. Nothing here is sent anywhere." and "Saved only in this browser. Delete it any time." At 375px the filter chip rows scroll sideways and cut off "Quick loo…" and "Gmail" with no affordance. Evidence: `qa-history-390.jpeg`, `qa-history-list-1440.png`. Fix: keep one line, and let chip groups wrap.
  - **Fixed (web-pages):** kept one subtitle line ("Saved only on this laptop. Nothing here is sent anywhere.", with the laptop icon). Below 768px the history chip groups wrap instead of scrolling, so every option is visible (`.hist .chips{flex-wrap:wrap}`). Screenshot: `history-mobile-390.png`.
- [x] **QA1-P2-17** (web-pages, core) (round 2: Firestore now has 52 seed reports, `seed-01` to `seed-52`; the README still says 12, see QA2-P2-10): The community board shows a row with **0 reports** ("Too-good investment, down from 1") under "Scams going around this week". With only 12 seeds, the counts (3, 2, 1, 1, 1) look thin next to the design's 312/241. There is a stray space before the closing quote after a link chip. Evidence: `qa-community-dev-1440.png`. Fix: hide rows with 0 reports this week; seed about 40 to 60 invented reports spread over 7 days (keep the "example reports" note).
  - **Fixed (web-pages):** rows with 0 reports this week are hidden from the "this week" table ("Where they arrive" still counts 14 days); the filter-empty copy now says "…this week". The stray space after link chips was the chip padding, now tighter (see P2-14). Seeding about 40 to 60 more invented reports is a data task for the orchestrator (`scripts/seed-reports.ts`), not done here. Test updated (`lib/community.test.ts`). Screenshot: `community-1440.png`.
- [x] **QA1-P2-18** (web-pages): Heading order skips levels: the community aside "Where they arrive" is an h3 after the h1, and the landing sheet uses an h3 inside the figure after the h1. Evidence: Lighthouse heading-order. Fix: use h2 elements, or styled `p` elements.
  - **Fixed (landing part, 2026-11-29):** the landing figure heading is a styled `p`. Community aside heading left to its owner.
  - **Fixed (web-pages):** community: the aside headings "Where they arrive" and "Got one we haven't seen?" are now h2, styled the same. The landing part belongs to the other builder.
- [x] **QA1-P2-19** (web-pages): `/robots.txt` returns index.html (SPA rewrite), and Lighthouse reports 14 errors. Fix: add `apps/web/public/robots.txt`.
  - **Fixed (2026-11-29):** `apps/web/public/robots.txt`.
- [x] **QA1-P2-20** (web-pages): Large text scales `main` but not the top bar or the footer. Evidence: `qa-privacy-largetext-1440.png`. Fix: apply the root class to the shell too.
  - **Fixed (2026-11-29):** large text also scales the footer and the nav text.
- [x] **QA1-P2-21** (web-pages): Practice has `progressbar` with an empty `aria-valuetext`, so screen readers announce nothing. Set it to "Message 1 of 10". The "From the practice set" tag appears twice, under the message and in the slip. Evidence: `qa-practice-feedback-1440.png`.
  - **Fixed (web-pages):** `aria-valuetext` is set ("Message 2 of 10", checked in the DOM; QA may have seen an older build). The origin tag under the message is hidden once the answer is shown, so only the slip carries it. Screenshot: `practice-feedback.png`.
- [x] **QA1-P2-22** (web-pages): Family alerts use a rotated mini stamp for the newest alert and a flat red "Scam" pill for the others. Pick one. Evidence: `qa-family-dashboard-devpreview-1440.png`.
  - **Fixed (web-pages):** every alert row now uses the same flat red "Scam" tag; the rotated stamp is gone from the list. Screenshot: `family-dashboard.png`.
- [ ] **QA1-P2-23** (web-pages, firebase): `reports` docs are world-readable (`allow get: if true`, `list` with a limit) and include `uid`. Anyone can group reports by reporter, which goes against "Nobody can see who reported it". Fix: don't store `uid` on the public doc. Use a write-only rate-limit doc, or store a salted hash. Evidence: `firestore.rules` around lines 262-263.
  - **Decision (security pass): accepted for the hackathon.** The uid is a random anonymous id, not a name, email or phone. Rules need it to tie a report to a real app session, and admins need it to purge spam from one install. What it reveals is that two reports came from the same install; for a Google-linked guardian, the same uid also appears in their own family docs and in codes they created. All of these hold only masked text. After the hackathon: move it to a private `reportOwners/{reportId}` doc. Reasoning is in `docs/SECURITY.md`.
- [x] **QA1-P2-24** (web-pages): The dev Under the hood App Check card says "reCAPTCHA Enterprise" while dev runs the debug provider (the console prints the debug token). Fix: show the real `appCheckMode`.
  - **Fixed (2026-11-29):** `appCheckMode` reports "debug" whenever the debug token is set.
- [x] **QA1-P2-25** (web-check-side): A result shows two "Check another message" buttons, one under the message and one in the slip, and on mobile they stack. Keep the one in the slip.
  - **Fixed (2026-11-29):** the left "Check another message" is hidden when the slip already has one (safe results).
- [x] **QA1-P2-26** (extension): The WhatsApp text fallback selector is the class `.selectable-text` (`whatsappSelectors.ts:10`). CLAUDE.md says never to use class names. It is a long-lived class, but log a warning when the fallback is used and prefer `[data-pre-plain-text]` descendants.
  - **Fixed: 2026-11-29 (extension):** text is found through `[data-pre-plain-text]` first (its `[dir]` child, then the container itself); `.selectable-text` is the last resort and logs a one-time `console.warn` when used (`whatsappSelectors.ts`).
- [ ] **QA1-P2-27** (docs): Several committed screenshots are stale. `ext-popup-normal.png` shows Gmail as "Coming soon", and the card shots predate calibration. Re-shoot before Devpost.
  - **Fixed (extension, 2026-11-29):** every `docs/screenshots/ext-*.png` is now from the current build (1.0.0): WhatsApp card states (checking, scam, explain with a real masked second opinion, explain loading, not a scam, check first, safe), Gmail cards (checking, scam, normal/large text, safe, narrow), link cards and guard, all welcome steps and family screens (padlock icon on "Masked before anything leaves"), and all popup states. The four `ext-report-*.png` shots are from an hour earlier (same UI; only the hint grey is now the darker `--ink-3` #5D6973, matching the web fix). The obsolete `ext-popup-foundation.png` and `ext-welcome-foundation.png` were removed. Store shots: `docs/store/`.
- [ ] **QA1-P2-28** (docs) (round 2: still open, `gh repo view` gives `homepageUrl: ""`): The GitHub repo About has no website URL. Set it to https://scamshield-drgth.web.app. The license (Apache-2.0) shows correctly.
- [ ] **QA1-P2-29** (docs) (round 2: still open, no smoke check in `scripts/dev/deploy-clean.ps1`): Add a post-deploy smoke check to `deploy-clean.ps1`: fetch /community, /practice and /family, and fail if placeholder copy is present. QA saw a stale hosted build for about 10 minutes.
- [ ] **QA1-P2-30** (web-pages): The amber "Check first" stamp uses `--amber-ink` (about 2.2:1). The design system accepts this because the h2 carries the meaning. Make sure every amber stamp has an h2 or label next to it, including history rows and family alerts.
  - **Fixed (web-pages):** history rows with the amber "Check first" stamp now also say "Check first" in `--ink-2` text above the category. Family alerts are always scams (red tag with text). Practice only uses red and green stamps next to a right or wrong h2. Other pages belong to the other builder.

### Hackathon requirements check

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 1 | Firebase AI Logic hybrid, imported and called at runtime | **Pass** | `apps/web/src/lib/firebase.ts:12,85-105` (`getGenerativeModel` with `ONLY_ON_DEVICE` / `PREFER_ON_DEVICE` / `ONLY_IN_CLOUD`); hosted request reqid 98 `x-goog-api-client: gl-js/3.1.0 fire/3.1.0 hybrid` → `gemini-3.5-flash-lite:generateContent` 200 |
| 2 | Gemini Nano via Prompt API + cloud fallback through same SDK | Pass (code) | `runOnDevice` guards with `LanguageModel.availability()` and checks `inferenceSource`; I could not verify on-device in MCP tabs (quirk) |
| 3 | App Check | **Pass** | Hosted request carries `x-firebase-appcheck` with `"provider":"recaptcha_enterprise"`; extension uses debug-token flow (`apps/extension/src/lib/firebase.ts:30-36`) |
| 4 | Public repo, Apache-2.0 LICENSE at root, shown in About | **Pass** | `gh repo view`: PUBLIC, licenseInfo apache-2.0 |
| 5 | README sections | **Fail** in round 1, **Pass** in round 2 | QA1-P0-03; accuracy fixes in QA2 |
| 6 | No secrets | **Pass** | `git grep` found no private keys or debug tokens, `.env.local` is not tracked, and `.gitignore` covers env/service accounts. The only key-like strings are the public Firebase web config and the public reCAPTCHA site key (in PROGRESS.md). The hosted bundle (24 chunks) has no UUID debug token. Fixture phone numbers all use `0000` blocks |
| 7 | English | Pass | |
| 8 | Hosted demo | Pass, with a risk | Works; see QA1-P0-04 (quota) and QA1-P0-02 (no extension download) |

### Privacy checks

- Cloud request bodies (hosted): numbers, the account and the detected name were masked. An undetected full name leaked (QA1-P0-01).
- Masking over all 120 fixtures (offline, masked path with only the local detector): **0 leaks** of the labelled PII strings.
- Screenshots: on-device only, with no hybrid or cloud path (`packages/core/src/screenshot.ts:1-2`, `firebase.ts` `runOnDeviceImage` guard).
- Browser storage (hosted):
  - `sessionStorage["scamshield.session.v1"]` holds the raw message, so back-navigation works. It stays local and is cleared with the tab.
  - `scamshield.checklog.v1` holds only the masked preview.
  - IndexedDB holds only Firebase auth and App Check tokens.
  - History (dev) holds raw text in IndexedDB, local only, as the spec says.
- Report writes: `toReportFields()` writes only category, maskedText, site, language, createdAt and uid. The rules reject 7+ digit runs and emails (`firestore.rules`). See QA1-P2-23 on `uid`.
- Extension: card HTML escapes every model string (`card.ts` `esc()`). `feedback` with notScam tells offscreen to forget the text. Storage keeps only stats, settings, site toggles and onboarding state.

### What's strong

- The hybrid routing is genuinely visible. The quick-look state ("This looks like a scam at first glance... Gemini in the cloud is reading the masked message now", with "Stop waiting and keep the quick look") is a lovely touch. The provenance tag and latency appear on every verdict, and "218 bytes of masked text sent to Gemini" with "See what was sent" is exactly the right idea.
- The /check scam result and /check/explain match designs 02 and 03 closely: a stamped slip with a red top edge, flags underlined and numbered in the message, the meter, the yellow-vs-blue "stayed / sent" boxes with a legend.
- Privacy engineering is careful. Raw text only goes to `ONLY_ON_DEVICE`, the `inferenceSource` guard is in place, `containsPii` is checked before any cloud call, images are device-only, and unmasking and contact-stripping happen on the client.
- Keyboard and focus are good. The skip link works, a 2px ink focus ring shows on every control I tabbed through, focus moves to the verdict h2 after a check, live regions announce results, and filter chips are real radios.
- No horizontal scroll at 375px on any page. The mobile menu collapses cleanly.
- Empty, error and 404 states are designed and written in calm, plain English ("This link doesn't go anywhere", "Nothing to explain yet").
- The community board, history, practice and family dashboard all read as one product in the same quiet system. Spot the scam works offline with a practice set when Nano is missing.
- Remote Config is live on Under the hood with "Listening for changes", which shows that config changes behaviour without a release.

---

## QA round 2 — part 1 (extension + docs) (2026-11-29)

**Scope and method.**

- **Extension, live.** Dev build (`build:dev`, 1.0.0) loaded with `load-ext.mjs` into the dev Chrome on port 9222. I drove it over raw CDP, because the Chrome DevTools MCP is attached to a different browser that other agents use. Mock pages were served on :5199.
- **Network.** A monitor attached to the offscreen document logged every network request with its body.
- **Model budget.** About 6 real on-device verdicts. Then Gemini Nano hung at the browser level: even a bare `LanguageModel.create()` in the offscreen document timed out after 30 to 90 s, including after **Restart checker**. My guess is a stuck session from another tab in the same Chrome (`localhost:5173/check?mode=screenshot` was open the whole time). So I checked the Gmail card, and the no-Nano path, by stubbing `LanguageModel.availability()` to `"unavailable"` in the offscreen document (stub restored afterwards).
- **Cloud calls:** exactly 2, both `gemini-3.5-flash-lite` 200:
  1. "Why is this a scam?" on s02 with Nano available.
  2. "Check with Gemini in the cloud (masked)" on s04 with Nano stubbed unavailable.
- **Report:** stopped at the preview, so nothing was written to Firestore.
- **Afterwards:** extension uninstalled, mock server stopped, prod rebuilt (`pnpm --filter @scamshield/extension build`, exit 0, no :5199 match in `dist/manifest.json`).
- **Screenshots:** `docs/screenshots/qa2/`.
- **Docs.** I checked every path, script, number and link in README.md, docs/SUBMISSION.md and docs/architecture.svg against the code, `docs/eval/*.json`, Firestore and GitHub.

**Setup steps, run for real.**

| Step | Result |
|---|---|
| `pnpm install --frozen-lockfile` | Exit 0 ("Already up to date") |
| `pnpm typecheck` | Exit 0 (core, extension, web) |
| `pnpm test` | Exit 0: core 117, web 98, extension 119 |
| `pnpm --filter @scamshield/core accuracy` | Matches the README exactly: 120/120 direction, 111/120 exact, 60/60 masking |
| `node scripts/check-no-secrets.mjs` | OK |
| Hosted https://scamshield-drgth.web.app | 200 |
| Release `releases/latest/download/scamshield-extension.zip` | 200, 790 KB, valid MV3 zip with `manifest.json` at its root |

### P0: blocks the demo

None found in this part. The privacy invariant held everywhere I could observe:

- With Nano unavailable, a scam message produced **no** cloud request until the tap. The body sent after the tap held only `[PERSON_1]`, `[PHONE_1]` and `[ACCOUNT_1]`: no "Bilal", no `0321 0000917`, no `0110 0000 4455`.
- `chrome.storage.local`, `sync` and `session` held no message text, names, numbers or `data-id`s after the whole session. Scanned for Bilal, 0321, 0000917, 4455, Mubarak, BISP, Ammi, g00gle, wallet-verify and `false_`.

### P1: visible to judges

- [x] **QA2-P1-01: Links in a message stay live while it waits for its check (20 to 25 s here), so a scam link can be opened before the card arrives** (extension)
  - **What:**
    - While the slim "ScamShield is checking this message…" line shows, the message's link is still a normal blue link. The check takes 20 to 25 s on this laptop.
    - Requests also queue one at a time, newest first. So an older message can wait through a whole other check before its own starts.
    - I added a message with `https://g00gle.com/forms` and then u04. I clicked the link while the first message was still queued: **`https://g00gle.com/forms` opened in a new tab**.
    - About 20 s later, the same message got a SCAM card, "Dangerous link… We've turned off the link."
    - The stage-0 rules already flag that domain instantly (the hover card said "Check first: swaps letters for numbers"). The click guard only covers `high` links in messages that have finished checking.
  - **Evidence:**
    - `docs/screenshots/qa2/qa2-wa-checking-1440.png`: live link under "checking".
    - `qa2-wa-suspicious-1440.png`: the same message later stamped SCAM.
    - CDP target list showed a new `https://g00gle.com/forms` tab.
  - **Fix:** In the content script, treat links in a pending (checking or queued) message as guarded:
    1. On click, show the click-guard dialog with "ScamShield is still checking this message. Open anyway?" and "Don't open it" as the default.
    2. Better still, have the service worker answer with the stage-0 result first (it's instant). Apply `disableLinks` right away when stage 0 says scam or a link is `high`/`check`, and relax it when the model says safe.
  - This is also the demo script's own step ("Hover the struck-through link, click it: nothing opens"). It only works if the presenter waits.
  - **Fixed (extension, 2026-11-29):** the content script runs core stage 0 the moment a message (or opened email) appears (`src/content/quickLook.ts`). A clear scam loses its links at once and shows the card with "Quick check, still checking on this laptop" (no Report / "It's not a scam" until the check answers; a safe answer restores the links). Links in any message still waiting for its check open a confirm first: "ScamShield is still checking this message", "Don't open it" is the default and Esc. Measured on the practice chat: quick card and link off **334 ms** after the message arrived (`docs/screenshots/ext-practice-chat-quick.png`, `ext-practice-pending-guard.png`; no new tab, no request to the link host). Tests: `apps/extension/test/qa2.test.ts`.
- [ ] **QA2-P1-02: No timeout on the on-device verdict. If Nano stalls, the card says "checking" forever, and the instant rules verdict is never shown** (extension, core)
  - **What:**
    - With Nano hung, the Gmail mock's s03 email showed "ScamShield is checking this email on your laptop…" for **over 10 minutes**. The link stayed clickable all that time.
    - The rules-only path, which I forced with the availability stub, decides the same email in **8 ms**: SCAM, "Fake account warning", links disabled.
    - Nothing in `router.ts`, the offscreen `handler.ts` or the controllers bounds the `runOnDevice` call. Only the link check has `LINK_MODEL_TIMEOUT_MS`.
    - A judge on a laptop where Nano is slow or wedged (first download, low memory, GPU driver issue) would see the extension do nothing.
  - **Evidence:**
    - `qa2-gmail-checking-1440.png` and `qa2-gmail-scam-large-1440.png`: still "checking" after 91 s.
    - `qa2-gmail-scam-nonano-1440.png`: the same email on the rules path.
    - Offscreen probe: `LanguageModel.create()` gave "create timeout 30003".
  - **Fix:**
    1. Race stage 1 against a budget, about 45 to 60 s (Remote Config `on_device_timeout_ms` if you want it tunable). On timeout, return the stage-0 result with `source: "rules"` and the "Quick check" tag. Offer the masked cloud check through the existing ask-first block.
    2. Count it in `stats.errors`, so the popup can say so.
    3. Same for the web app's `/check` (web owners: check that `checkSession.ts` has a bound).
  - **Fixed (extension, 2026-11-29):** the offscreen document passes `onDeviceTimeoutMs: 45000` to core (reason `model_timeout`, never the cloud) and races a 50 s backstop. On timeout the card shows the rules result, "Gemini Nano is busy on this laptop, so this is a quick check only.", the "Quick check" tag, and offers "Check with Gemini in the cloud (masked)" with the exact masked text (never sent on its own). Counted in `stats.errors`. Seen live: with Nano stuck, both practice pages answered after ~45 s with this card (`ext-practice-chat-scam.png`, `ext-practice-email-scam.png`). Web `/check` is the web owners' item.
- [x] **QA2-P1-03: Keyboard focus is lost after "Why is this a scam?" and "Check with Gemini in the cloud (masked)"** (extension, accessibility)
  - **What:**
    - I focused the card button and pressed Enter. Afterwards the accessibility tree shows no focused node: focus fell to the document.
    - This happened on the WhatsApp scam card, the no-Nano ask block (`data-action="ask"`) and the Gmail card.
    - A keyboard or screen-reader user has to Tab from the top of WhatsApp again, which means walking through every chat.
    - "Show less", "Report", Esc in the report panel, "It's not a scam" and "Undo" all keep focus correctly. The card re-renders its shadow content and drops the active element.
  - **Evidence:** CDP `Accessibility.getFullAXTree` after each action. Focused after explain: `RootWebArea` only. Focused after "Show less": `button "Why is this a scam?"`.
  - **Fix:** after re-rendering, restore focus to the element with the same `data-action`. Or move focus to the new "What gave it away" heading (`tabindex="-1"`), and announce the second opinion through the existing live region when it lands.
  - **Fixed (extension, 2026-11-29):** "Why is this a scam?" moves focus to the new section heading ("What gave it away", `tabindex="-1"`); "Check with Gemini in the cloud (masked)" moves it to the second-opinion region (`aria-live="polite"`), and every re-render keeps focus on the same element (`WarningCard.render`). Unit-tested; not re-checked with a screen reader.
- [x] **QA2-P1-04: The welcome tab promises "You see the masked copy first", but with Gemini Nano available the cloud is called without a preview, and the extension has no "ask me first" switch** (extension, copy)
  - **What:**
    - Welcome step 1, third row: "Masked before anything leaves. Phone numbers, CNICs, account numbers and the names we find. **You see the masked copy first.**"
    - With Nano available (`askFirst` false), tapping "Why is this a scam?" sent the masked text to Gemini **immediately**. The request went out at 01:34:42, about 0.5 s after the tap, and the masked text was only viewable afterwards under "See what was sent".
    - Low-confidence and Urdu-script on-device verdicts are also escalated in the background with no tap (`handler.ts:197`).
    - The popup's Settings has no "Ask me before using the cloud" row. `settings.askBeforeCloud` is `null` (automatic), and the web app's `/privacy` switch doesn't reach the extension. So a user with Nano can't opt in to seeing it first.
  - **Evidence:** `qa2-welcome-step1-1440.png`, `qa2-wa-explain-1440.png`, the netlog timestamps, `qa2-popup-settings-open.png`.
  - **Fix:** do both:
    1. Change the copy to what is always true: "You can always see exactly what was sent."
    2. Add an "Ask me before using the cloud" switch to the popup Settings and welcome step 3, writing `settings.askBeforeCloud`. With it on, "Why is this a scam?" shows the existing ask block.
  - This is a privacy promise on the first screen after install, so it should be exactly right.
  - **Fixed (extension, 2026-11-29):** welcome step 1 now says "You can always see exactly what was sent." The popup Settings has "Ask me before using the cloud": Automatic (default: asks when Gemini Nano isn't ready), Always ask (also before "Why…" second opinions, and no background escalation), Never ask (`ext-popup-family-settings.png`). Not added to welcome step 3.
- [ ] **QA2-P1-05: SUBMISSION.md gives a Nano accuracy figure that no eval supports** (docs)
  - **What:** `docs/SUBMISSION.md:87` says "Nano got the direction right on 101 of 105 messages (96.2%), with a median of 17.2 s on-device". No file in `docs/eval/` or `docs/modules/core.md` has 101/105 or 17.2 s. The full run is **114/120 (95.0%), median 16.6 s, p90 41.7 s** (`nano-eval-2026-11-29.json`). The 96.2% belongs to the 26-message targeted re-run (25/26). The file itself says "Don't add claims that aren't in those files", and judges read this text first.
  - **Evidence:** `docs/eval/*.json` `summary` blocks; README.md:209-214 has the correct numbers.
  - **Fix:** replace it with "On a CPU-only laptop, Nano got the direction right on 114 of 120 messages (95.0%), with a median of 16.6 s on-device". Optionally add "after calibration, a re-run of the 26 it got wrong removed every safe-called-scam". In the same paragraph, change "about 100 core tests" to 117.
- [ ] **QA2-P1-06: Judges have no realistic way to try the extension** (docs, extension)
  - **What:**
    - The release build only runs on `web.whatsapp.com` and `mail.google.com`. The mock pages are dev-only.
    - Testing step B4 says "have someone send you a message". A judge would need a second phone or a second email account.
    - Emailing the example to yourself does **not** work: the Gmail script skips messages from the signed-in account (spec §2.3). Nothing tells the judge this, so they will conclude the extension is broken.
    - The welcome tab's last step only offers "Open WhatsApp Web" or "Try it on the website first".
  - **Evidence:** release `manifest.json` content-script matches; `docs/SUBMISSION.md:173-178`; README "Try it > Chrome extension" step 5; `qa2-welcome-done-1440.png`.
  - **Fix (pick one, in this order):**
    1. Publish a "practice chat" page on the hosted site (for example `/try/chat`). It should copy the WhatsApp mock's structure, be clearly labelled "Practice chat, not WhatsApp", and have buttons that "receive" the example messages. Add that origin and path to the **release** content-script matches, and link it from the welcome "You're all set" step ("Try it on a practice chat") and from testing step B.
    2. At minimum, add to the testing steps: "Send it from a different email address. ScamShield doesn't check emails you sent yourself."
  - **Extension + pages (2026-11-29):** practice pages `apps/web/public/try/chat.html` and `email.html` (+ `try.js`, `try.css`, no inline script or style) copy the mock DOM attributes, are labelled "Practice chat — invented messages for trying the ScamShield extension. Not WhatsApp." and have buttons for invented scam, link and ordinary messages. The release manifest matches `https://scamshield-drgth.web.app/try/chat.html*` (WhatsApp controller) and `/try/email.html*` (Gmail controller); dev builds add `http://localhost:5173/try/…`. On practice pages there is no Report button and no family alert (`practice: true` on the check). Welcome "You're all set" now offers "Try it on a practice chat". Verified on the dev server with real Nano. **Open:** deploy, then check the hosted CSP doesn't block the card fonts (`font-src 'self'`; the card falls back to system fonts if it does), and update testing step B in README/SUBMISSION (docs).

### P2: polish

- [x] **QA2-P2-01** (extension, visual): **On every welcome step, and on the report panel title, the step heading shows a heavy focus box on arrival.**
  - **What:** On load (and after Next), the h2 gets programmatic focus and a 2px ink outline that hugs the text. On step 1 that's a black box around "ScamShield checks your messages for scams, right on this laptop.", the first thing a judge sees after install. In the report panel the ring is clipped by the scroll box (only the bottom and left edges show). Moving focus to the heading is right; the ring styling is what looks unfinished.
  - **Evidence:** `qa2-welcome-step1-1440.png`, `qa2-welcome-step2-1440.png`, `qa2-welcome-done-1440.png`, `qa2-wa-report-preview-1440.png`.
  - **Fix:** `h2[tabindex="-1"]:focus{outline:none}` (headings aren't interactive). Or give it `outline-offset:6px; border-radius:6px`, and only for `:focus-visible` after a keyboard action.
  - **Fixed (2026-11-29):** no focus box on headings that receive focus from code (welcome steps, report panel, card sections).
- [x] **QA2-P2-02** (extension): Mask chips in the card leave a gap before punctuation: "it's me Person 1 . My phone…", "Phone 1 . I'm". The web fixed this in round 1 (QA1-P2-14), but the extension card didn't get the fix. Evidence: `qa2-wa-nonano-ask-1440.png`. Fix: no whitespace text nodes around the chip, and `margin-inline:0 .1em`.
  - **Fixed (2026-11-29):** tighter, non-wrapping mask chips in the card.
- [x] **QA2-P2-03** (extension): The "Report it" rows (for example "Report the number to PTA", "Complain to FIA's cybercrime wing") are grey filled boxes that look like buttons but do nothing when clicked. On the Gmail card the line is "Report the number to PTA.", but an email has no number. Evidence: `qa2-wa-explain-1440.png`, `qa2-gmail-explain-ask-1440.png`. Fix: render them as a plain bulleted list. For the email variant, use "Report it as phishing in Gmail (the three-dot menu > Report phishing)".
  - **Fixed (2026-11-29):** "Report it" is a plain bulleted list; the Gmail card says "Report it as phishing in Gmail: open the three-dot menu next to Reply, then choose Report phishing."
- [x] **QA2-P2-04** (extension, copy): The expanded card is about 1,070 px tall at 1440 and has three separate "what to do" blocks:
  1. the card line;
  2. "What the check on this laptop said: Do not click the link or share your CNIC. Report this message.";
  3. four numbered steps.
  - **Fixed (2026-11-29):** "What the check on this laptop said" is hidden once a second opinion is shown, and never shown for rules results.

  The design rule is "one plain next step". Evidence: `qa2-wa-explain-1440.png`. Fix: once a second opinion is shown, hide "What the check on this laptop said". Or show only the first 2 steps, with "More steps".
- [x] **QA2-P2-05** (extension): A keyboard-opened link hover card stays open about 300 ms after focus moves on, and covers the next focused button ("Why is this a scam?"). Evidence: `qa2-wa-scam-focus-1.png`. Fix: on `focusout` to an element that isn't a link, close it at once (keep the delay for pointer leave only).
  - **Fixed (2026-11-29):** keyboard focus leaving a link closes the link card at once (the 300 ms delay is for the pointer only).
- [x] **QA2-P2-06** (extension, copy): The card says "We've turned off the link." when all 3 links in the message were disabled. Evidence: `qa2-wa-links-msg-1440.png`. Fix: say "the links" when there are 2 or more.
  - **Fixed (2026-11-29):** "We've turned off the links." when 2 or more were turned off.
- [x] **QA2-P2-07** (extension, copy): The offline popup promises "Second opinions will be sent when you're back online". The feature spec's status says the offline queue isn't built, so nothing will be sent later. Evidence: `qa2-popup-offline.png`. Fix: "Second opinions need the internet. Checks on this laptop still work."
  - **Fixed (2026-11-29):** popup: "Every message is checked on this laptop. Second opinions need the internet."; card: "You're offline. More detail needs the internet. The check on this laptop still stands."
- [x] **QA2-P2-08** (extension): The no-Nano (rules, "Quick check") card's expanded view has no "What gave it away" list, although stage 0 found signals. So the numbered red flags (a core design rule) disappear exactly when a judge has no Nano. Evidence: `qa2-wa-nonano-ask-1440.png`. Fix: build numbered flags from the heuristic signal quotes (core already has signal ids and matches).
  - **Fixed (2026-11-29):** core rules-only results now carry numbered red flags from the stage-0 matches; the card lists them under "What gave it away" (also in the quick card).
- [ ] **QA2-P2-09** (docs): README's Remote Config table says the `prompt_version` default is `v3`. `remoteconfig.template.json` and both apps use `v4`. All three `docs/eval` runs are `promptVersion: "v3"`, so the shipped v4 prompt has never been measured. Fix: put `v4` in the table, and add "measured with prompt v3" to the accuracy section heading.
- [ ] **QA2-P2-10** (docs): The README says the community board "starts with 12 invented example reports". Firestore has 52 (`reports/seed-01` to `seed-52`), and `scripts/seed-reports.ts` defines 53. The README and SUBMISSION say "about 100 tests" for core; the real count is 117 (core.md says 120). Fix: update all three to the real numbers.
- [ ] **QA2-P2-11** (docs): `docs/architecture.svg` and README "How it works" step 2 show "Nano not available → mask → `PREFER_ON_DEVICE`" as automatic. The default is ask-first: nothing is sent until the user taps, and they see the masked text first. This is the strongest privacy behaviour in the product, and the diagram leaves it out. Fix: add a small gate box between "Mask first" and "Stage 1: hybrid": "Ask first (default): show the masked text, send only on tap". Add one line to step 2.
- [ ] **QA2-P2-12** (docs, release): The latest GitHub Release is tagged **v0.9.0**, but its `scamshield-extension.zip` has `"version": "1.0.0"`. The repo About still has no website (QA1-P2-28). Fix: publish v1.0.0 with this zip (already planned) and set the homepage to https://scamshield-drgth.web.app.
- [ ] **QA2-P2-13** (core): `92 300 0000123` (a +92 phone without the plus) is still masked as `[ACCOUNT_1]`, so the chip says "Account 1" for a phone number. It is masked either way, so this is only a labelling issue. Fix: treat `^92\s?3\d{2}` as a phone in `redact.ts`.
- [x] **QA2-P2-14** (extension): The Gmail masked preview renders the sender as `From: Wallet Support < Link: wallet-verify-pk.top >`. The link chip sits inside angle brackets with spaces around it. Evidence: `qa2-gmail-explain-ask-1440.png`. Fix: for the preview, build the `From:` line as `From: Wallet Support (wallet-verify-pk.top)`, or skip link-chipping inside the From line.
  - **Fixed (2026-11-29):** the Gmail text is built as `From: Wallet Support (wallet-verify-pk.top)`, so the masked preview reads "From: Wallet Support (Link: wallet-verify-pk.top)".
- [x] **QA2-P2-15** (extension): "Undo" after "It's not a scam" re-disables the links, but doesn't decrement `stats.markedNotScam` (it stayed 1). The design's toolbar badge (a red count on the ScamShield icon in 04-chat) isn't built: `chrome.action.getBadgeText` was `""` after 5 scams. Fix: decrement on undo. A badge is optional.
  - **Fixed (2026-11-29):** "Undo" decrements `markedNotScam`. No toolbar badge (optional).

### Hackathon requirements (part 1 view)

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 1 | Firebase AI Logic hybrid called at runtime | **Pass** (extension) | Offscreen `firebasevertexai.googleapis.com/.../gemini-3.5-flash-lite:generateContent` 200 (twice), via `getGenerativeModel` modes in `apps/extension/src/lib/firebase.ts` |
| 2 | Nano via Prompt API + cloud fallback, same SDK | **Pass** | s02, links, class-notes and u04 verdicts tagged "Checked on this laptop" (`onDevice: 5`); cloud only through `ONLY_IN_CLOUD` after masking |
| 3 | App Check | **Pass** | Offscreen `exchangeDebugToken` 200 before any AI call; the release zip has the release token, which is not in git |
| 4 | Apache-2.0, public | **Pass** | `gh repo view`: PUBLIC, apache-2.0 |
| 5 | README sections | **Pass** | Value proposition, hybrid usage with file paths, features, setup, testing, "Built during the hackathon" all present; number fixes in QA2-P1-05, P2-09 and P2-10 |
| 6 | No secrets | **Pass** | `git grep` for the dev debug token printed by the SDK and for the release token prefix: no hits. No `.env*` tracked except `.env.example`. `check-no-secrets.mjs` OK |
| 8 | Hosted demo | **Pass** | 200 |

### Docs truthfulness: checked and correct

- Every path the README links exists, including the `trackedAdapters.ts`, `cloudFallback.ts` and `remoteConfig.ts` files, `check-no-secrets.mjs`, `seed-reports.ts`, the rules-tests README, `nano-eval.mjs`, `names.ts`, and the `rc-*.png` and screenshot files.
- Scripts `pnpm check`, `ship`, `e2e`, `dev:web`, core `accuracy` and `test:node` exist.
- `firebase@13.4.0` and `@firebase/ai@3.1.0` match the lockfile.
- These README numbers match the files:
  - The stage-0 table matches the accuracy script output.
  - The Nano table matches `docs/eval` (114/120, 93/120, 5, 44/54, 110/10, 16.6/41.7 s; re-run 25/26, 14/26, 0, 3/4, 15.7/37.4 s).
  - The practice bank has 28 items.
  - The example button labels ("BISP prize" … "Ordinary message") match `apps/web/src/lib/examples.ts`.
  - The first commit is `7974516`.
- No invented helplines or statistics in the extension copy. "Call the helpline printed on your card" is generic. "Report the number to PTA" and "FIA's cybercrime wing" name real bodies with no numbers.

### What's strong (extension)

- **The card is close to the design.** The WhatsApp card matches `04-chat.html`: red left rule, rotated SCAM stamp, Bitter title, three buttons, footer with the green "Checked on this laptop" tag, the link struck through with "ScamShield turned off this link". Its copy is our own plain sentence, not raw model output (QA1-P1-12 confirmed fixed). See `qa2-wa-scam-1440.png`.
- **The popup is close to the design.** It matches `05-popup.html`: Bitter numbers, green and blue split bar with an honest key, ink toggles, footer. All nine emulated states render clean copy with no overflow. Settings fold away, so the popup stays within 600 px until opened. See `qa2-popup-*.png`.
- **The ask-first block is the best privacy UX in the product.** "This is exactly what Gemini will see:", then the masked text with Person, Phone and Account chips, then one explicit button. The request body matched the preview exactly.
- **Report preview** shows a "This is all that will be shared" box with a link chip that keeps only the domain, plus kind, site and language. Focus starts on its title, and Esc returns focus to "Report".
- **Large text** scales the card, popup (to 460 px) and welcome with no horizontal scroll. At a 760 px window the card stacks to one column. See `qa2-wa-scam-largetext-1440.png` and `-760.png`.
- **Other details:**
  - Re-render and duplicate handling held.
  - "It's not a scam" turns the links back on, and "Undo" turns them off again, with focus kept.
  - The safe "Eid" message (n27) no longer gets a false "Check first".
  - The live region announces "ScamShield: this message looks like a scam."

---

## QA round 3: hosted judge path, /judges tour, extension on the practice pages (2026-11-29)

**Scope and method.**

- **Target:** production https://scamshield-drgth.web.app (the build with /judges, commit `8efe120`), reviewed as a judge would on a first visit: `/`, then `/judges` with every step followed, then every page at 1280 and 390.
- **Two browser paths:**
  1. **Normal tabs** in the dev Chrome (port 9222), driven over raw CDP with a scratch driver modelled on `scripts/dev/page-shot.mjs`. Gemini Nano is **available** there, so this is the on-device path.
  2. **A DevTools MCP isolated context.** Nano is reported unavailable there, so this is the no-Nano path: quick look, then ask first, then masked cloud. Most judges will see this path.
- **Extension:** release zip `apps/extension/release/scamshield-extension-1.0.0.zip`, unzipped and loaded with `load-ext.mjs`, then tried on the hosted `/try/chat.html` and `/try/email.html` in normal tabs. Uninstalled afterwards (`uninstall.mjs`); the tabs I opened are closed.
- **Cloud budget:** exactly **3** cloud calls, all `gemini-3.5-flash-lite`, all returned 200:
  1. Normal tab: "Explain in detail" on the tour example s03 (`ONLY_IN_CLOUD`).
  2. MCP: masked verdict on s04 "Family emergency" (`PREFER_ON_DEVICE`, hybrid SDK).
  3. MCP: "Explain in detail" on s04. It was sent without a second dialog, because the same masked text had already been approved.
- **Accessibility:** axe-core 4.14.1 injected into the hosted pages (WCAG 2.0/2.1 A+AA plus best-practice), on 12 routes at both widths plus a /check result. Lighthouse (mobile) on /judges. Keyboard-only walks on /judges and /check.
- **Screenshots:** `docs/screenshots/qa3/` (prefix `qa3-`).

### Summary

- **P0: 1.** On this demo laptop, the extension's on-device verdict times out on every scam message, so its cards always say "Gemini Nano is busy… quick check only". The web app in the same Chrome gets on-device verdicts in 16 to 46 s.
- **P1: 6.**
  - The on-device "Check first" downgrade turns a scam link back on.
  - The tour example has nothing to mask, so step 2 can't show masking.
  - The on-device headline is raw Nano advice.
  - The quick look underlines the first 4 signs, not the strongest 4.
  - Under the hood scrolls sideways at 390.
  - Judges with Nano have no sample screenshot to try.
- **P2: 17** polish items.
- **Privacy held:** request bodies were clean. axe reported **0 violations** on every route at both widths, and Lighthouse gave /judges 100 / 100 / 100 (a11y / best practices / SEO). There were no console errors or CSP violations.

### Privacy verification (network)

| Call | What the page showed | What left the laptop | Result |
|---|---|---|---|
| s03 on-device verdict (normal tab, Nano ready) | "Checked on this laptop in 45.9 s. Nothing was sent." | No `generateContent` request in the network log for the whole check | Clean: "0 bytes" is true |
| Cloud call 2: s04 masked verdict, `x-goog-api-client: gl-js/3.1.0 fire/3.1.0 hybrid`, App Check `provider: recaptcha_enterprise` | "Ammi, it's me Bilal… 0321 0000917… 0110 0000 4455" | Body: 0 matches for `Bilal`, `0321`, `0000917`, `0110`, `4455`; contains `[PERSON_1]`, `[PHONE_1]`, `[ACCOUNT_1]` | Clean |
| Cloud call 1: s03 second opinion, `ONLY_IN_CLOUD` | The link `wallet-verify-pk.top/update` | `Link: wallet-verify-pk.top` (path stripped) | Clean |
| Cloud call 3: s04 explain | Footer: "1 name, 1 phone number and 1 account number were swapped back in on your laptop" | Body not captured separately. It is the same masked text approved for call 2, and the "Sent to Gemini" box showed only placeholders | Clean as far as visible |

- **Ask first:** with Nano unavailable, nothing was sent until **Send the masked copy**. The dialog shows the exact masked text.
- **Extension:** the practice pages made no AI requests from the page. All checks ran in the offscreen document or as rules.

### P0: blocks the demo

- [x] **QA3-P0-01: On this laptop, the extension never shows "Checked on this laptop" for a scam. Every scam card ends with "Gemini Nano is busy on this laptop, so this is a quick check only."** (extension, core)
  - **Repro:**
    1. Load the release zip.
    2. Open https://scamshield-drgth.web.app/try/chat.html in a normal tab.
    3. Click "A fake prize message", then "A wallet "account blocked" threat", then "A message with links".
  - **Expected:** the quick card appears at once (it does, with links off). Then the on-device verdict replaces it with the green "Checked on this laptop" tag, which is the product's core idea and the demo video's main shot.
  - **Actual:**
    - All three cards show "Gemini Nano is busy on this laptop, so this is a quick check only." with the grey "Quick check" tag.
    - Timing on the links message: still "Quick check, still checking on this laptop" at about 30 s, and "busy" by about 44 s.
    - `chrome.storage.local.stats` afterwards: `{ rules: 4, onDevice: 1, errors: 3 }`. The only on-device answer was the short ordinary message.
  - **Nano itself is healthy:**
    - In the offscreen document, `LanguageModel.availability()` returned `available` in 0 ms, and `create()` plus `prompt("Say OK.")` took 0.9 s.
    - In the same Chrome, the web app's `ONLY_ON_DEVICE` verdicts for s03 took 45.9 s, 16.8 s and 38 s.
    - So the 45 s budget (`ON_DEVICE_TIMEOUT_MS = 45_000`) is simply shorter than a scam verdict takes on this CPU-only laptop. The Nano eval has p90 41.7 s, before any queueing.
  - **Evidence:**
    - Prize, wallet and links timelines: `qa3-ext-chat-prize-final-1280.png`, `qa3-ext-chat-wallet-card-1280.png`, `qa3-ext-links-10s-1280.png`, `qa3-ext-links-30s-1280.png`, `qa3-ext-links-44s-1280.png`.
    - Popup: `qa3-ext-popup.png` ("5 checked on this laptop", with no sign of the 3 timeouts).
  - **Suggested fix:**
    1. Start the budget when the model call starts, not when the message is queued.
    2. Raise it to about 90 s. The quick card already protects the user (links off), so a longer wait costs nothing.
    3. If the on-device answer arrives after the timeout, still upgrade the card instead of dropping it.
    4. Check whether the link-hover model or the welcome page's warm-up holds the session.
    5. Consider a lighter extension prompt or schema (at most 3 red flags, shorter advice) to cut output tokens.
    6. Re-record the extension shots once a real on-device card appears.
  - **Files:** `apps/extension/src/offscreen/handler.ts` (`ON_DEVICE_TIMEOUT_MS`, backstop race), `packages/core/src/router.ts` (`onDeviceTimeoutMs`).
  - **Fixed (extension):**
    - The offscreen handler runs one Nano call at a time, and a check's 90 s budget starts when it gets the model.
    - Link reads don't run while a check is running or waiting. The welcome and popup only create a session on the download click.
    - A late answer is kept for up to 2 more minutes and upgrades the card through `check-late`.
    - Verified in a normal tab on the hosted practice pages: prize 52–61 s, wallet 28–43 s and parcel 40 s, all "Checked on this laptop" (`ext-chat-ondevice-1280.png`, `ext-email-parcel-ondevice-1280.png`).
    - Item 5 (a lighter prompt) is not done; it is in core.

### P1: visible to judges

- [x] **QA3-P1-01: The on-device verdict downgrades a clear scam to "Check first" and turns the scam link back on** (core, extension)
  - **Repro:**
    1. With the extension loaded, open https://scamshield-drgth.web.app/try/email.html.
    2. Click "Parcel held at customs".
    3. Wait about 50 s.
  - **Expected:** the result stays "Scam / Fake delivery fee". The `parcel-delivery-pk.online/pay` link stays off.
  - **Actual:**
    - At once: a SCAM "Fake delivery fee" card, "We've disabled the links in this email", and the link struck through.
    - About 50 s later, Nano replaces it with **CHECK FIRST**, "This email has warning signs", "Checked on this laptop". The underlines disappear, and the fake payment link is blue and clickable again.
    - The AI result is less safe than the instant rules result, on a fee demand with a lookalike domain.
  - **Evidence:** `qa3-ext-email-parcel-quick-1280.png` → `qa3-ext-email-parcel-50s-1280.png`.
  - **Fix:**
    1. In `calibrateVerdict`, add a floor: when stage 0 has hard evidence (`upfront_fee` / `fee_to_release` / `money_request`) **and** a `suspicious_domain` or `lookalike_domain`, a model "suspicious" stays "scam".
    2. In the extension, never re-enable a link that the link rules rate `high`, whatever the verdict.
    3. Show the stage-0 underlines on Check-first cards as well.
  - **Files:** `packages/core/src/router.ts` (`calibrateVerdict`, `HARD_EVIDENCE`), `apps/extension/src/content/` (the controller's link re-enable path).
  - **Fixed (extension part):**
    - A link that `analyzeLink` rates high stays off whatever the final verdict.
    - A "Check first" result after a quick scam look keeps the stage-0 underlines and numbers (`src/content/verdictLinks.ts`, both controllers; `test/qa3.test.ts`).
- [x] **QA3-P1-02: The tour's example has nothing to mask, so step 2 ("See exactly what was sent") contradicts itself** (web-pages)
  - **Repro:** go to `/judges`, then step 1 "Check the example message", then step 2 "Open the second opinion".
  - **Expected (step 2's own copy):** "the yellow words stayed on this laptop, the blue placeholders are all Gemini saw. Real names are put back into the answer on this laptop."
  - **Actual:**
    - The example is s03 ("account blocked"). It has no name, phone or account number.
    - The page shows the same text twice, with "We found no names or numbers to hide".
    - It has no yellow/blue legend.
    - The footer says "This message had no names or numbers, so it was sent as it is."
    - The masking, which is the privacy proof and what design `03-explain.html` shows with the Bilal message, never appears on the tour.
  - **Evidence:** `qa3-explain-ask-1280.png`, `qa3-explain-result-1280.png`. Compare `qa3-explain-family-1280.png`, the same page with s04, which matches the design.
  - **Fix:** use s04 "Family emergency" (Bilal, phone, account) as the tour example. Or give step 2 its own button that starts s04 and opens /check/explain. s04 also has "new number" and "Don't call" underlines, so step 1 still shows every kind of flag.
  - **Files:** `apps/web/src/pages/JudgesPage.tsx` (`TOUR_EXAMPLE`).
- [ ] **QA3-P1-03: The on-device verdict headline is raw Gemini Nano advice. It varies every run, is sometimes a semicolon chain or alarming, and sits above a second "What to do" step** (web-check-side, core)
  - **Repro:** run `/judges` step 1 twice with Nano available.
  - **Headlines seen for the same message:**
    - "Do not click on the link. Contact your mobile wallet provider directly."
    - "Do not click the link; your wallet will likely be compromised." This is semicolon-chained, and alarming for a worried parent.
  - **Red-flag reasons are verbatim and sometimes ungrammatical:** "Threats account blocking with a short timeframe.", "Misleading explanation for needing verification."
  - **Two next steps:** under the headline, "What to do" gives a different step ("Delete it. If you're worried, open your wallet or bank app yourself…"). That breaks "one plain next step", and QA1-P1-08 comes back on the on-device path.
  - **A missed flag:** on one run, Nano left out the PIN request ("enter your 4-digit PIN"), although the quick look shown seconds earlier listed "Asks for a code, PIN or password." The AI result looked dumber than the rules.
  - **Evidence:** `qa3-check-ondevice-result-1280.png`, `qa3-check-ondevice-keyboard-focus-1280.png`, `qa3-check-ondevice-loading-1280.png`.
  - **Fix:**
    1. For scam and suspicious results, make the h2 the hand-written `NEXT_STEP_BY_CATEGORY` line (as quick-look results already do). Drop the "What to do" box, or put the model's advice under "What Gemini Nano said".
    2. Append strong stage-0 signals the model omitted (`credential_ask`, `cnic_ask`, `money_to_number`) as extra numbered flags with their quotes.
    3. Optionally, tighten the prompt for red-flag reasons: one short, plain sentence each.
  - **Files:** `apps/web/src/components/VerdictSlip.tsx:63-64`, `apps/web/src/lib/verdictLabels.ts`, `packages/core/src/router.ts`, `packages/core/src/prompts.ts`.
- [x] **QA3-P1-04: The quick look underlines the first 4 signs by position, not the 4 that matter, so the PIN request on the tour example isn't underlined** (core)
  - **Repro:** use an MCP or no-Nano browser. Go to `/judges`, then "Check the example message".
  - **Actual:**
    - Underlined: "BLOCKED", "in 2 hours", "biometric" (labelled "Asks you to verify or update your details") and the link.
    - "Asks for a code, PIN or password." is an unnumbered bullet, and "4-digit PIN" isn't marked in the message.
  - **Cause:** `heuristics.ts:189-197` keeps the first 4 matches by position and stops.
  - **Evidence:** `qa3-check-nonano-quicklook-1280.png`, `qa3-check-nonano-quicklook-lower-1280.png`.
  - **Fix:** choose the 4 by priority (`HARD_EVIDENCE` / `STRONG_SIGNALS` first, then weight), then sort by position for numbering. Also make the `verify_update` quote cover "verification" or "Update now" rather than "biometric".
  - **Files:** `packages/core/src/heuristics.ts`, `packages/core/src/router.ts`.
- [x] **QA3-P1-05: Under the hood scrolls sideways on phones** (web-pages)
  - **Repro:** open `/under-the-hood` at 390 px.
  - **Actual:**
    - `document.documentElement.scrollWidth` is **547**.
    - The cause is the button "Run a family emergency and explain it (sends a masked, invented message)", which has `white-space: nowrap` and is 531 px wide.
    - Scrolling it into view shifts the whole page left with no gutter.
    - This is a regression from round 2 (390 was clean then): the label got longer in the QA2W-P2-08 fix.
  - **Evidence:** `qa3-uth-sample-overflow-390.png`.
  - **Fix:** let `.btn` wrap inside `.uth` samples (`white-space: normal; text-align: left`). Or shorten the label to "Run a family emergency and explain it" and put "Sends a masked, invented message" in a hint line under it.
  - **Files:** `apps/web/src/pages/UnderTheHoodPage.tsx` and its CSS.
- [x] **QA3-P1-06: Judges with Gemini Nano can't try the screenshot check, because there is no sample image and no example** (web-check-side)
  - **Repro:** in a normal tab with "Gemini Nano ready", open `/check?mode=screenshot` (or `/judges` step 5, "Check a payment screenshot").
  - **Actual:**
    - The page shows only the drop zone and "Check a message instead".
    - "See an example result" exists only when Nano is unavailable (`ScreenshotCheck.tsx:250-274`).
    - A judge has no invented fake-payment screenshot to hand, so the Tier 2 feature with the best on-device story (images never leave) can't be tried.
    - The right column stays empty beside a 740 px tall grey drop zone, which looks unfinished next to design 06.
  - **Evidence:** `qa3-screenshot-1280.png`. For comparison, the no-Nano example works: `qa3-screenshot-example-1280.png`.
  - **Fix:** always offer **Try it with our example screenshot**. It should load `/examples/fake-payment-example.png` into the real on-device path when Nano is ready, and show the recorded example when it isn't. Keep "Check a message instead" as the secondary action.
  - **Files:** `apps/web/src/pages/check/ScreenshotCheck.tsx`.

### P2: polish

- [x] **QA3-P2-01 (web-check-side; the "known" heading-focus question): drop the outline on headings that take focus from code.**
  - **What I saw:**
    - With a real pointer click (CDP mouse events), the verdict h2 gets focus with **no** ring: `:focus-visible` false, outline none.
    - After keyboard activation (Enter on "Check the example message"), or a synthetic `element.click()`, a 2px ink box hugs the h2 (`qa3-check-ondevice-keyboard-focus-1280.png`, `qa3-check-nonano-cloud-result-1280.png`, `qa3-screenshot-example-1280.png`).
  - **Judgment: hide it.** These headings are `tabindex="-1"` targets that move the screen-reader position. They are not operable controls, so WCAG 2.4.7 doesn't require a ring, and the box makes the verdict look selected or broken. The extension already did this (QA2-P2-01).
  - **Fix:** `h1[tabindex="-1"]:focus, h2[tabindex="-1"]:focus { outline: none; }` in `apps/web/src/styles/components.css`. Keep the live-region announcement. Every real control keeps its ring; the keyboard walks on /judges and /check showed a ring on all 29 stops.
- [x] **QA3-P2-02 (web-check-side): the ask dialog starts focus on the inline link "change this in Privacy".**
  - Pressing Enter right away leaves the page.
  - Round 2 found focus on the primary action, so this is a regression.
  - Fix: start focus on "Send the masked copy" (or the dialog title). Evidence: `qa3-check-ask-dialog-1280.png`.
- [x] **QA3-P2-03 (web-check-side): wrong explain copy when only the link was trimmed.**
  - "We found no names or numbers to hide" and "This message had no names or numbers, so it was sent as it is." are both shown, but the link path was removed.
  - Fix: "Only the link was shortened to its website name." File: `ExplainPage.tsx:125,388`.
- [x] **QA3-P2-04 (web-check-side, core): explain-page answer copy.**
  - "Before you send anything" heads the steps for every scam, including "account blocked", where nothing is being sent. Use a per-category heading, or "What to do now". File: `ExplainPage.tsx:22`.
  - The model's title keeps straight quotes ("This is a "family emergency" scam."). Apply `curly()` there too.
  - "Report the number to PTA" appears for a link-only message (`qa3-explain-result-1280.png`).
- [x] **QA3-P2-05 (core, web-check-side): the quick-look counts disagree on one screen.**
  - The pending view lists 6 bullets.
  - The result says "7 warning signs" (4 numbered plus 3 bullets).
  - Under the hood says "7 signals".
  - "Contains a link", "The link goes to an unusual website" and "The link looks like a fake copy of a real website" read as one sign counted three times.
  - Fix: fold `has_link` into the domain signals when they fire, and count what is shown.
- [x] **QA3-P2-06 (web-check-side): wrong report label on a "Check first" result.** The result offers "Report this scam" (sofa probe). Fix: "Report this message".
- [x] **QA3-P2-07 (web-check-side): "Check another message" keeps the scroll position.** The h1 and the top bar stay scrolled off (`qa3-check-empty-nonano-1280.png`). Fix: `scrollTo(0,0)` on reset.
- [x] **QA3-P2-08 (web-pages): /judges copy and order.**
  - Step 1's h2 says "Check a scam on this laptop" even when Nano is unavailable. Make it status-aware, or just "Check a scam".
  - "the Family circle example is not real alerts" is ungrammatical. Use "the Family circle example shows made-up alerts".
  - The chip says "Gemini Nano not on this laptop" while the line below says "This browser can't run Gemini Nano". Pick one.
  - At 390 the "Gemini Nano on this browser" status card comes last, after all five steps (`qa3-judges-390.png`). Put a one-line status under the header on small screens.
  - With large text at 390, the h1 breaks as "a 2-" / "minute tour" (`qa3-judges-largetext-390.png`). Use a non-breaking hyphen.
- [x] **QA3-P2-09 (web-pages, practice pages): the practice chat doesn't scroll new messages into view.**
  - A new message and its card land below the fold (`qa3-ext-chat-wallet-55s-1280.png`).
  - The chat list times (10:42, 10:15) don't match the bubble times (07:53…).
  - Fix: in `apps/web/public/try/try.js`, scroll the list to the bottom after adding, and use one invented clock.
  - **Fixed:**
    - One invented clock: new messages arrive at 10:42, 10:43 and so on, and the chat list shows the newest time.
    - The list follows the newest message, and the card that appears under it, for 4 s.
    - Checked locally. The hosted page needs a Hosting deploy.
- [x] **QA3-P2-10 (extension): the popup hides the timeouts.**
  - It says "5 checked on this laptop", but 4 of the 5 were rules-only quick checks (3 of them Nano timeouts). `stats.errors = 3` is shown nowhere.
  - The split bar is all green.
  - Fix: count only Gemini Nano verdicts as "checked on this laptop", show quick checks separately, and add a line such as "Gemini Nano was busy for 3 messages" (`qa3-ext-popup.png`).
  - **Fixed:**
    - Three-part bar: Nano, quick checks and cloud. Quick checks have their own count.
    - The "Gemini Nano was busy for N messages, so they got a quick check only." line uses `stats.busy` + `stats.errors`.
    - A late answer moves its message to on-device (`ext-popup-honest-counts.png`, `ext-popup-nano-busy.png`).
- [x] **QA3-P2-11 (web-pages): bidi problems in the community board's Urdu row.** In the "Account blocked" row, the opening and closing quotes and the link chip land in the wrong places (`qa3-community-1280.png`). Fix: wrap the snippet in `<bdi dir="auto">`, with the quotes inside it.
- [x] **QA3-P2-12 (no change: measured same size as /check, 36px) (web-pages): the practice "LOOKS SAFE" stamp is far larger than the slip stamps on /check.** It is about 280 px wide (`qa3-practice-feedback-1280.png`), so on the first, safe, practice message it is the loudest thing on the page. Fix: reuse the /check two-word stamp size (36px).
- [x] **QA3-P2-13 (web-pages): Under the hood App Check card.**
  - It reads "gemini-3.5-flash-lite (masked verdicts), gemini-3.5-flash-lite (second opinions). If one is over its daily limit, we try the other once." With both the same, the fallback sentence is meaningless. Show "Both use gemini-3.5-flash-lite" when they are equal (`UnderTheHoodPage.tsx:258`).
  - At 390, log rows drop the Mode and Sent columns, the two things judges look for.
- [x] **QA3-P2-14 (web-check-side): screenshot example pin hides the evidence.** Pin 2 sits on "14:72" and hides its last digit (`qa3-screenshot-example-1280.png`). Fix: offset pins outside the highlight box.
- [x] **QA3-P2-15 (web-check-side): mobile result button alignment.** On mobile /check results, "It's not a scam" is a left-aligned text button under two full-width buttons (`qa3-check-ondevice-result-390.png`). Fix: centre it or make it full width.
- [x] **QA3-P2-16 (web-pages): example labels differ.** The landing try-box examples ("Fake prize", "New number, send money") use different names from /check ("BISP prize", "Family emergency") for the same messages.
- [x] **QA3-P2-17 (docs, human): the repo About still has no website.** QA1-P2-28 is still open: `gh repo view` gives `homepageUrl: ""`. The latest release is now v1.0.0, which fixes the version half of QA2-P2-12.

### Earlier findings: sample re-verified on the hosted build

| Item | Status | Evidence |
|---|---|---|
| QA1-P0-01 names reach the cloud | **Still fixed** | Call 2 body: placeholders only |
| QA1-P1-06 slip first on mobile | **Still fixed** | `qa3-check-ondevice-result-390.png` |
| QA2W-P1-01 green stamp on an unchecked message | **Fixed** | The sofa / bank-details probe now gives CHECK FIRST, "Asks for your bank, card or account details." |
| QA2W-P1-03 quick-look flags numbered and underlined | **Fixed**, with the selection issue in QA3-P1-04 | `qa3-check-nonano-quicklook-1280.png` |
| QA2W-P1-04 practice tag overflow | **Fixed** | The tag sits on its own line under the stamp |
| QA2W-P1-05 screenshot dead end without Nano | **Fixed** for no-Nano; QA3-P1-06 covers the Nano path | `qa3-screenshot-example-1280.png` |
| QA2W-P1-06 courier fee: "send money to a number" | **Fixed** | Courier quick look lists the fee, send money, rush and link signs only |
| QA2W-P2-01 approving the same masked text twice | **Fixed** | Explain sent without a second dialog after approval |
| QA2W-P2-03 explain heading tense | **Fixed** | "What we'd send for a second opinion" before sending |
| QA2W-P2-09 empty /check contradicts the chip | **Fixed** | "This browser can't run Gemini Nano, so numbers and recognised names are masked first…" |
| QA2W-P2-11 / P2-12 / P2-13 footer, extension label, "6-digit" | **Fixed** | Screenshots of the landing page and footer |
| QA2-P2-12 release tag vs zip version | **Fixed** (v1.0.0 is latest); homepage still open (QA3-P2-17) | `gh release list` |

### Hackathon requirements (round 3 view)

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 1 | Firebase AI Logic hybrid called at runtime | **Pass** | Hosted `firebasevertexai…/gemini-3.5-flash-lite:generateContent` 200 with `x-goog-api-client … hybrid` |
| 2 | Nano via the Prompt API, plus cloud fallback | **Pass on the web; at risk in the extension** | Web on-device verdicts with 0 requests. Extension: QA3-P0-01 |
| 3 | App Check | **Pass** | The `x-firebase-appcheck` token has `provider: recaptcha_enterprise` |
| 4 | Apache-2.0, public | **Pass** | `gh repo view`: PUBLIC, apache-2.0 |
| 6 | No secrets | **Pass** | `scripts/check-no-secrets.mjs` OK; only `.env.example` is tracked |
| 8 | Hosted demo | **Pass** | All routes 200; the zip, `/try/*.html` and `/examples/fake-payment-example.png` all return 200 |

### What's strong

- **The /judges page is a good idea, well executed.** It is calm, it uses the same system, it changes copy to the browser's Nano status, the "What's real and what's an example" card is honest, and axe and Lighthouse are clean. Fix QA3-P1-02 and it tells the whole story in 2 minutes.
- **The on-device web path is convincing:**
  - the quick look arrives in under 0.1 s with "Reading it on this laptop with Gemini Nano… 2 s" and "Stop waiting and keep the quick look";
  - the result says "0 bytes sent to any server", and the network log agrees;
  - Under the hood shows `ONLY_ON_DEVICE` / "Nothing sent" next to `ONLY_IN_CLOUD` / "211 bytes of the message, masked / 2.0 KB prompt in all".
- **The no-Nano path matches the privacy promise exactly.** The ask dialog shows the masked text, the request body matches it, and /check/explain with s04 is very close to design 03, with names swapped back in locally.
- **No horizontal scroll on any page at 390, except Under the hood (QA3-P1-05).** There were no console errors or CSP violations, empty and error states are designed (404, "Nothing to explain yet", family signed out), and the practice chat and inbox are a clever answer to "judges can't install WhatsApp test data".

## QA round 4: real on-device paths, the /judges tour both ways, extension v1.0.1 (2026-11-29)

**Scope and method.**

- **Targets:** hosted https://scamshield-drgth.web.app (bundle `index-Dn_wH8dz.js`, commit `b1059c9`), and extension **v1.0.1** from `apps/extension/release/scamshield-extension-1.0.1.zip` (SHA-256 `f195b10f…`, identical to `releases/latest/download/scamshield-extension.zip`). The zip was unzipped into a fresh scratch folder, loaded with `load-ext.mjs`, and uninstalled afterwards (`uninstall.mjs` returned `{}`). Every tab I opened is closed.
- **Nano path:** normal tabs in the dev Chrome (port 9222), driven over raw CDP by a scratch driver modelled on `page-shot.mjs` (open, click, wait, screenshot at 1280 and 390, eval). A CDP network logger recorded request bodies. `LanguageModel.availability()` returned `available`. Gemini Nano stayed healthy for the whole session: no "service is not running" error in normal tabs.
- **No-Nano path:** a DevTools MCP isolated context (chip: "Gemini Nano not on this laptop").
- **Cloud budget: exactly 3 calls, all `gemini-3.5-flash-lite`, all 200:**
  1. Nano tab, /judges step 2, "Explain in detail" on s04 (`ONLY_IN_CLOUD`).
  2. MCP, /judges step 2, "Open the second opinion", then "Send the masked copy" on s04 (`ONLY_IN_CLOUD`).
  3. Extension, practice inbox, "Why is this a scam?" on the parcel email. It was sent with **no confirmation**; see QA4-P2-07.
- **Accessibility:**
  - axe-core 4.14.1 on 12 hosted routes, plus /check in the pending and result states: **0 violations**.
  - Keyboard-only walks on the /check result and the extension popup: every stop had a visible 2px ring.
- **Screenshots:** `docs/screenshots/qa4/` (prefix `qa4-`).

### Summary

- **P0: 1.** On the hosted build, the screenshot check fails for every image when Gemini Nano is available, including "Try it with our example screenshot". The CSP blocks the Firebase AI Logic SDK's internal `fetch("data:…")`. The QA3-P1-06 fix works locally, but not in production.
- **P1: 4.**
  - The on-device web verdict sometimes downgrades the wallet PIN + phishing-link message to "Check first". This happened in 1 of 3 runs. The rule floor doesn't cover PIN + link.
  - On-device red-flag reasons are still raw Nano text. They can be wrong ("locked for inactivity"), duplicated (two PIN flags) or mislabelled (the link labelled "Requests PIN"). The AI result also shows fewer signs than the quick look.
  - The extension calls a friend's google.com/maps link "Dangerous link / Check first".
  - On the no-Nano path, step 2 of the tour says to press "Explain in detail", but that button doesn't exist there.
- **P2: 10.**
- **What held up:**
  - The tour on the Nano path, end to end: SCAM in 45 s, 0 requests, then the masked explain with yellow and blue.
  - The tour on the no-Nano path.
  - Extension cards: every scam card reached "Checked on this laptop", with 0 busy and 0 errors.
  - High-risk links stay off, by click and by keyboard.
  - Popup counts are honest.
  - Privacy: both captured cloud bodies contain no PII.
  - The round-3 layout fixes: Under the hood at 390, the Urdu row, the landing example names and the /judges copy.

### Privacy verification (network)

| Call | What the page showed | What left the laptop | Result |
|---|---|---|---|
| s04 on-device verdict, Nano tab, /judges step 1 | "Checked on this laptop in 45.3 s. Nothing was sent." | CDP log: **no** `generateContent` request during the check. Only App Check, Auth and Remote Config traffic | Clean |
| Cloud 1: s04 explain, Nano tab | "Ammi, it's me Bilal… 0321 0000917… 0110 0000 4455" | Body: 0 matches for `Bilal`, `0321`, `0000917`, `0110` or `4455`. It contains `[PERSON_1]`, `[PHONE_1]` and `[ACCOUNT_1]` | Clean |
| Cloud 2: s04 explain, MCP (no Nano) | Same message | Same: 0 PII matches. Headers: `x-firebase-appcheck` (`provider: recaptcha_enterprise`) and `x-goog-api-client: gl-js/3.1.0 fire/3.1.0` | Clean |
| Cloud 3: extension parcel "Why is this a scam?" | The parcel email has no personal data | Offscreen request, not captured | Nothing to leak; the consent issue is QA4-P2-07 |

- The answers were unmasked locally: "1 name, 1 phone number and 1 account number were swapped back in on your laptop."
- No unmasked text reached a cloud path.

### Round-3 items re-verified on the hosted build

| Item | Status | Evidence |
|---|---|---|
| QA3-P0-01 extension never on-device | **Fixed.** Prize, wallet, links and family cards, and the wallet and parcel emails, all reached "Checked on this laptop". Popup `stats`: `busy 0, errors 0` | `qa4-ext-chat-prize-final-1280.png`, `qa4-ext-chat-wallet-55s-1280.png`, `qa4-ext-chat-family-70s-1280.png`, `qa4-ext-email-wallet-70s-1280.png` |
| QA3-P1-01 parcel downgraded, link back on | **Fixed in the extension.** The parcel stays SCAM and `parcel-delivery-pk.online/pay` stays struck through. A dispatched click and a keyboard Enter on a disabled link both left the page where it was, and no tab opened | `qa4-ext-email-parcel-64s-1280.png`, `qa4-ext-chat-links-75s-1280.png` |
| QA3-P1-02 tour masking | **Fixed.** Step 2 shows Bilal, the phone and the account in yellow and the placeholders in blue, on both paths | `qa4-judges-s2-explain-1280.png`, `qa4-judges-s2-nonano-ask-1280.png` |
| QA3-P1-03 raw Nano headline | **Headline fixed:** the h2 is now the hand-written step on scam, check-first and quick-look results. **Reasons not fixed:** see QA4-P1-02. (The round-3 checkbox is still `[ ]`.) | `qa4-judges-s1-nano-result-1280.png` |
| QA3-P1-04 quick-look underline choice | **Fixed.** s03 underlines BLOCKED, in 2 hours, the link and 4-digit PIN. s04 underlines new number, the account, urgently and Don't call | MCP eval, `qa4-judges-s1-nonano-quicklook-1280.png` |
| QA3-P1-05 Under the hood at 390 | **Fixed.** `scrollWidth` is 390, the button wraps, and log rows show Mode and Sent | `qa4-uth-after-tour-390.png` |
| QA3-P1-06 example screenshot with Nano | **Not fixed in production.** See QA4-P0-01 | `qa4-screenshot-nano-example-error-1280.png` |
| QA3-P2-01 heading focus ring | **Partly fixed.** See QA4-P2-01 | `qa4-judges-s2-explain-1280.png` |
| QA3-P2-02 ask dialog focus | **Fixed.** Focus starts on "Send it and explain" | `qa4-judges-s2-ask-dialog-1280.png` |
| QA3-P2-04 explain copy | **Fixed.** "What to do now" heading; curly quotes in the title | `qa4-judges-s2-explain-1280.png` |
| QA3-P2-05 quick-look counts | **Partly fixed.** The link signs are folded, but the money sign is double-counted. See QA4-P2-03 | `qa4-judges-s1-nonano-quicklook-1280.png` |
| QA3-P2-06 report label on Check first | **Fixed.** "Report this message" | `qa4-check-nano-s03-1280.png` |
| QA3-P2-08 /judges copy | **Fixed.** Step 1 heading "Check a scam"; a one-line status under the header at 390; non-breaking hyphen; "shows made-up alerts" | `qa4-judges-nano-390.png` |
| QA3-P2-09 practice chat clock and scroll | **Fixed.** 10:42, 10:43…; the list shows the newest time; the new card scrolls into view | `qa4-ext-chat-*.png` |
| QA3-P2-10 popup honesty | **Fixed.** "8 checked on this laptop / 1 quick check / 1 second opinion" | `qa4-ext-popup-final.png` |
| QA3-P2-11 Urdu row | **Fixed.** The quotes and the link chip sit correctly in RTL at 1280 and 390 | `qa4-community-1280.png`, `qa4-community-390.png` |
| QA3-P2-13 App Check card | **Fixed.** "masked verdicts and second opinions both use gemini-3.5-flash-lite" | `qa4-uth-after-tour-1280.png` |
| QA3-P2-14 / P2-15 pins, mobile buttons | **Fixed** | `qa4-screenshot-nonano-example-390.png`, `qa4-judges-s1-nano-result-390.png` |
| QA3-P2-16 landing example names | **Fixed.** BISP prize / Family emergency / Ordinary message | `qa4-landing-1280.png` |
| QA3-P2-17 repo homepage | **Fixed.** `homepageUrl` is the hosted URL | `gh repo view` |

### P0: blocks the demo

- [x] **QA4-P0-01 (CSP fixed in 34a939c; on-device time on this CPU laptop is a separate item): With Gemini Nano available, the hosted screenshot check fails on every image, including "Try it with our example screenshot". The CSP blocks the SDK's `fetch("data:…")`.** (web-check-side, hosting)
  - **Repro:**
    1. In a normal Chrome tab with "Gemini Nano ready", open https://scamshield-drgth.web.app/check?mode=screenshot (or /judges step 5, "Check a payment screenshot").
    2. Click **Try it with our example screenshot**.
  - **Expected:** about 10 to 60 s of "checking on this laptop", then the CHECK FIRST / "Looks edited" result with numbered pins (design 06).
  - **Actual:**
    - After about 10 s: "We couldn't read this screenshot. Try a clearer screenshot, or type what it says instead." with "Try again" and "Type it instead". It blames the user's image, and here the image is our own example.
  - **Console:**
    - `Connecting to 'data:image/png;base64,iVBORw0…' violates … connect-src`
    - `Fetch API cannot load data:image/png;base64,…`
    - `Screenshot check failed Failed to fetch`
  - **Cause:**
    - The Firebase AI Logic on-device adapter turns `inlineData` into a blob with `fetch(\`data:${mimeType};base64,${data}\`)` (in `@firebase/ai`'s ChromeAdapter; the local copy is at `index.esm.js:1188`).
    - The hosted CSP `connect-src` allows `'self'` and the Google APIs, but not `data:`. In the hosted tab, `fetch('data:text/plain,hi')` is also blocked.
    - Dev and e2e have no CSP, so the round-3 fix passed locally.
  - **Impact:**
    - The Tier-2 feature with the strongest privacy story is broken for exactly the judges who have Gemini Nano.
    - /judges step 5 advertises it.
    - The no-Nano recorded example still works.
  - **Fix:**
    1. Add `data:` to `connect-src` in `firebase.json` (line 25), and redeploy Hosting. `blob:` is harmless to add too.
    2. Add an e2e or preview check that runs under the production CSP (for example `firebase emulators:start --only hosting`, or a Vite preview with the same header).
    3. Change the error copy so it doesn't blame the image when the failure isn't about the image. For example: "We couldn't check this screenshot on this laptop. Try again, or see the example result." Then offer the recorded example as a fallback.
  - **Files:** `firebase.json` (CSP header), `apps/web/src/pages/check/ScreenshotCheck.tsx:428`.
  - **Evidence:** `qa4-screenshot-nano-empty-1280.png`, `qa4-screenshot-nano-example-error-1280.png`.

### P1: visible to judges

- [x] **QA4-P1-01: The on-device web verdict can turn the classic "wallet BLOCKED + enter your 4-digit PIN + wallet-verify-pk.top" message into "Check first", after the quick look already said SCAM** (core)
  - **Repro:**
    1. In a normal tab with Nano, open `/check`.
    2. Click the example **Account blocked** (s03). Repeat 3 times.
  - **Expected:** SCAM every time. The rules see `credential_ask` + `threat_block` + `suspicious_domain` + `urgency`.
  - **Actual:**
    - Run 1 (16.7 s): the quick look showed **SCAM**, then the on-device result showed **CHECK FIRST / Some warning signs** with the meter at "Very sure".
    - Runs 2 and 3: SCAM.
    - History shows earlier runs today as SCAM, so the result is nondeterministic. A judge who hits it sees the AI being less safe than the rules on the tour's best-known scam.
    - "Check first" next to "How sure we are: Very sure" also reads as a contradiction.
  - **Cause:**
    - The `calibrateVerdict` floor only fires for `FLOOR_MONEY_SIGNALS` (`upfront_fee`, `fee_to_release`, `money_request`) plus a suspicious or lookalike domain.
    - `credential_ask` / `cnic_ask` + `suspicious_domain` (the phishing pattern) has no floor.
  - **Fix:**
    1. Extend the floor: `credential_ask` or `cnic_ask` together with `suspicious_domain`, `lookalike_domain` or `threat_block` keeps "scam". Add s03 to the floor tests.
    2. For "Check first" results, label the meter by the verdict ("Some warning signs") rather than "Very sure", or hide it.
  - **Files:** `packages/core/src/router.ts` (`calibrateVerdict`, `FLOOR_*`), `apps/web/src/components/VerdictSlip.tsx` (meter label).
  - **Evidence:** `qa4-check-nano-s03-1280.png` (Check first) against `qa4-check-nano-s03-run2-1280.png` (SCAM).
- [x] **QA4-P1-02: On-device red flags are still raw Nano text: wrong, duplicated, mislabelled, and fewer than the quick look found** (core)
  - This is the reasons half of QA3-P1-03.
  - **Repro:** run s03, s04 and s06 on /check with Nano. Compare the numbered flags with the quick-look list shown seconds earlier.
  - **Actual, hosted:**
    - **s03, run 1:**
      - 2 "Claims account will be locked for inactivity." This underlines "due to incomplete biometric verification", and the message never mentions inactivity.
    - **s03, run 2:**
      - 3 "Asks for PIN, updates account details, urgent threat of account blocking."
      - 4 "Specifically asks for a PIN."
      - That is two PIN flags, and the link is not flagged.
    - **s03, run 3: only 2 flags:**
      - 1 "Requests PIN, code, or CNIC." This one underlines **the link**.
      - 2 "Asks for a code, PIN or password." This is the appended rule flag.
      - The result has 2 signs where the quick look had 5 (`qa4-check-nano-s03-run3-1280.png`).
    - **s06 courier:**
      - 1 "Inflammatory claim without verification." This one is on "Your parcel is held at customs".
      - 3 "Calls for payment without specifying the purpose." This one is on the link, and the purpose ("to release it") is stated.
      - The fee-to-release sign, which is the scam, is never named (`qa4-check-nano-s06-1280.png`).
    - **s04:**
      - "Urgency and monetary request without context." underlines "Rs 35,000".
      - "Attempts to deflect concern." is jargon for a worried parent.
  - **Why it matters:** the AI verdict looks less precise than the instant rules, on the screen judges spend most time on.
  - **Fix:**
    1. When a model flag's quote overlaps a stage-0 match, use the rule's plain label (`signalLabel`) as the reason, and keep the model's text only when no rule matches.
    2. Dedupe flags whose reasons map to the same signal.
    3. Add `fee_to_release`, `upfront_fee`, `suspicious_domain` and `lookalike_domain` to `MUST_SHOW_SIGNALS`.
    4. When the model returns fewer flags than the quick look's numbered ones, fill up to 4 from the quick look.
    5. Optionally, put Nano's own wording in a collapsed "What Gemini Nano said".
  - **Files:** `packages/core/src/router.ts` (`addMissingRuleFlags`, `MUST_SHOW_SIGNALS`, `cleanFlags`).
- [x] **QA4-P1-03: Extension: "A friend shares a link" (a google.com/maps link) gets "CHECK FIRST / Dangerous link"** (core, extension)
  - **Repro:**
    1. With the extension loaded, open `/try/chat.html`.
    2. Click "A friend shares a link". The message is "Here is the place for Sunday lunch, see you at 1: https://www.google.com/maps".
  - **Expected:** no card (safe), or at most a quiet note. `analyzeLink` rates this link `low`, and the practice button exists to show a harmless link.
  - **Actual:**
    - After about 40 s, an amber **CHECK FIRST** card with the heading **"Dangerous link"**.
    - The advice is "Don't send money or codes yet. Check with the person or company yourself…", but nobody asked for anything.
    - Popup: `suspiciousToday: 1`.
    - In the "message with links" card, `https://www.google.com/maps` is also underlined as a warning sign, next to the two bad links.
  - **Cause:**
    - Nano says "suspicious".
    - `calibrateVerdict` keeps it because `has_link` is in `STRONG_SIGNALS`.
    - The extension maps the category `phishing_link` to the title "Dangerous link" even for a "Check first" verdict.
  - **Fix:**
    1. In calibration, don't count `has_link` as strong evidence when every link in the message is rated `low` by `analyzeLink`. With no other risky signal, "suspicious" becomes "safe".
    2. Don't underline or number low-risk links.
    3. For a suspicious verdict, use a softer title ("Check this link first").
  - **Files:** `packages/core/src/router.ts` (`calibrateVerdict`), `packages/core/src/heuristics.ts` (link signals), `apps/extension/src/lib/labels.ts:13`.
  - **Evidence:** `qa4-ext-chat-share-ordinary-1280.png`, `qa4-ext-chat-links-75s-1280.png`.
  - **Fixed (extension part):**
    - A "Check first" link verdict is titled "Check this link first" (`verdictTitle`, `src/lib/labels.ts`).
    - Links that `analyzeLink` rates low are never struck out, underlined or numbered (`src/content/verdictLinks.ts`, both controllers; `test/qa4.test.ts`).
    - Verified live:
      - "A friend shares a link" gets no card, and the Maps link stays clickable (`qa4fix-ext-chat-share-1280.png`).
      - In "A message with links", only the two bad links are off (`qa4fix-ext-chat-links-1280.png`).
- [x] **QA4-P1-04: No-Nano tour, step 2 copy points at a button that isn't there** (web-pages)
  - **Repro:**
    1. In the MCP (no-Nano) context, open `/judges`.
    2. Click "Check the example message".
    3. Read step 2: "On the result, press **Explain in detail**."
  - **Actual:**
    - The quick-look result offers "Check with Gemini in the cloud (masked)", "Report this scam" and "It's not a scam". There is no "Explain in detail".
    - A judge without Nano (most judges) is stuck unless they go back and use "Open the second opinion". That button does work: it shows the masked preview and "Send the masked copy".
  - **Fix:** make step 2 status-aware. Without Nano, say: "Press **Open the second opinion** below (or **Check with Gemini in the cloud** on the result)". Alternatively, add "Explain in detail" to the quick-look result.
  - **Files:** `apps/web/src/pages/JudgesPage.tsx` (step 2).
  - **Evidence:** `qa4-judges-s1-nonano-quicklook-1280.png`, `qa4-judges-s2-nonano-ask-1280.png`.

### P2: polish

- [x] **QA4-P2-01 (web): heading focus rings are back on keyboard activation.**
  - The global `:is(h1,h2,h3)[tabindex="-1"]:focus{outline:none}` (app.css:14) is overridden by later rules that reinstate the ring:
    - `.slip h2:focus-visible` (components.css:81);
    - `.answer h2:focus-visible` (explain.css:22);
    - `.shot-side .verdict h2:focus-visible` (screenshot.css:37).
  - After Enter on "Send it and explain", or on "Try it with our example screenshot", a 2px box hugs the explain title and the screenshot verdict. This repeats the QA3-P2-01 judgement.
  - **Fix:** delete those three `:focus-visible` rules.
  - **Evidence:** `qa4-judges-s2-explain-1280.png`, `qa4-judges-s2-explain-390.png`, `qa4-screenshot-nonano-example-390.png`.
- [x] **QA4-P2-02 (web): "It's not a scam" drops to its own line at 1280 on Check-first results.**
  - With the longer "Report this message" label, the third action wraps under the first two and sits indented and alone.
  - **Fix:** let the row wrap with `gap` and `justify-content: flex-start`, or put the text button at the end of the row.
  - **Evidence:** `qa4-check-nano-s03-1280.png`. File: `VerdictSlip.tsx` / components.css.
- [x] **QA4-P2-03 (core): the money sign is counted twice in the quick look.**
  - s04 lists "Asks you to send money to a number or account." (numbered) **and** "Asks you to send money." (bullet), so it reports "5 warning signs".
  - The s04 pending list also has both "Asks you to send money." and "Asks you to send money to a number.".
  - **Fix:** fold `money_request` into `money_to_number` when both fire (like the link fold in QA3-P2-05).
  - **Evidence:** `qa4-judges-s1-nonano-quicklook-1280.png`, `qa4-judges-s1-nano-pending-1280.png`.
- [x] **QA4-P2-04 (core): courier quick-look quotes are attached to the wrong words.**
  - Flag 1 "Asks for a fee to release a parcel." underlines "parcel is held".
  - Flag 2 "Asks you to send money." underlines "Pay Rs 1,450".
  - **Fix:** take the `fee_to_release` quote from the pay phrase ("Pay Rs 1,450 … to release it"). File: `packages/core/src/heuristics.ts`.
- [x] **QA4-P2-05 (web, core): the cloud answer's "Report it" list is model-written.**
  - It shows "Complain to FIA cybercrime wing", "Notify local authorities…" and "Report the number to your mobile network operator".
  - CLAUDE.md says not to invent facts in UI copy. Agency names and remits change, and a wrong one is the kind of detail a judge from Pakistan will notice.
  - The rows also look like plain text, not actions.
  - **Fix:** map `reportTo` to a fixed, generic client-side list per category (for example "Report the number to PTA", "Tell your bank or wallet using the number on your card"). Show it as a plain list with no row lines, or drop it.
  - Files: `apps/web/src/pages/ExplainPage.tsx`, `packages/core/src/prompts.ts`.
- [x] **QA4-P2-06 (web): explain-page copy at phone width.**
  - The ask panel says "Gemini will only see the blue version **on the left**". At 390 the boxes are stacked.
  - Also at 390, the h1 "What we sent for a second opinion" sits above Gemini's answer, and the "what was sent" boxes come only after it.
  - **Fix:** say "the blue version" (or "below" or "beside", depending on the breakpoint). At 390, show the two boxes first, or retitle the h1 "Second opinion". File: `ExplainPage.tsx:270`.
- [x] **QA4-P2-07 (extension): "Why is this a scam?" sends a masked copy to the cloud with no confirmation and no hint.**
  - With Nano ready and the default "Automatic" ask setting, one click sent the parcel email to `ONLY_IN_CLOUD`. The card then showed "Second opinion, masked".
  - The web app, in the same Chrome with Nano ready, shows the "Send a masked copy to Gemini?" dialog first. The two surfaces disagree.
  - The data was masked, so this is not a privacy breach, but it is a consent and expectations gap.
  - The open panel's "What gave it away" also lists only 1 sign, where the rules found a fee and a link.
  - **Fix (either one):**
    - Show the masked preview inline before the first cloud call;
    - Or add one line under the button: "Gets a second opinion from Gemini in the cloud. Names and numbers are masked first."
  - Files: `apps/extension/src/content/card.ts`, `gmailController.ts` / `whatsappController.ts` (`fetchOpinion`).
  - Evidence: `qa4-ext-email-parcel-why-1280.png`.
  - **Fixed:**
    - "Ask me before using the cloud" is on by default. "Why is this a scam?" opens an inline confirm with the exact masked text, plus "Send the masked copy" and "Not now".
    - No background second opinion runs without that tap.
    - With "Never ask", a line under the buttons says a masked copy goes to Gemini in the cloud.
    - Verified live with one cloud call: `qa4fix-ext-email-ask-1280.png`, `qa4fix-ext-email-opinion-1280.png`. The hint line was seen live in a card, and its icon size is fixed; `qa4fix-ext-card-hint-render.png` is a render of the built card. Gemini Nano was then contended by other tabs: `qa4fix-ext-chat-nano-busy-1280.png` shows the honest busy fallback.
- [x] **QA4-P2-08 (web): History rows are inconsistent.**
  - "Check first" rows carry an extra small "Check first" eyebrow above the title, and "Warning signs found" is a generic title. Scam rows have neither.
  - **Fix:** drop the eyebrow (the stamp already says it), and use the category label as the title.
  - **Evidence:** `qa4-history-1280.png`.
- [x] **QA4-P2-09 (web): small wording mismatches.**
  - The quick-look stamp says "Quick look" on scams but "Quick check" on the safe result; the source tag says "Quick check, no AI". Pick one term.
  - /judges step 3 renders "( `ONLY_ON_DEVICE` , `PREFER_ON_DEVICE` or `ONLY_IN_CLOUD` )" with spaces inside the parentheses, from the code-chip padding (`qa4-judges-nano-1280.png`).
- [ ] **QA4-P2-10 (web, no Nano): console warning on the no-Nano path.**
  - "Unable to create a text session because the service is not running." was logged 3 times in the MCP context.
  - It is harmless, but it shows in DevTools for judges without Nano.
  - **Fix:** don't create a session (or warm up) unless `availability()` is `available`.

### Hackathon requirements (round 4 view)

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 1 | Firebase AI Logic called at runtime | **Pass** | 2 captured `firebasevertexai…/gemini-3.5-flash-lite:generateContent` 200s with `gl-js/3.1.0 fire/3.1.0`; on-device verdicts through the SDK with 0 requests |
| 2 | Nano via the Prompt API, plus cloud fallback | **Pass for text; screenshot broken on hosted** (QA4-P0-01) | Web s03, s04, s06 and u01 on-device in 11–45 s; extension cards on-device |
| 3 | App Check | **Pass** | `x-firebase-appcheck` with `provider: recaptcha_enterprise` |
| 4 | Apache-2.0, public, About website | **Pass** | `gh repo view`: PUBLIC, apache-2.0, homepage set |
| 5 | README | **Pass** | v1.0.1 mentioned at lines 9, 269 and 442; matches the release |
| 6 | No secrets | **Pass** | `scripts/check-no-secrets.mjs` OK; only `.env.example` tracked |
| 8 | Hosted demo | **Pass** | All routes 200; no horizontal scroll at 390 on 12 routes |

### What's strong (round 4)

- **The Nano tour is now the product's best two minutes:**
  - SCAM stamp with "Call them on the number you already have…" as the headline;
  - 4 underlined, numbered signs;
  - "0 bytes / 45.3 s", with the network log agreeing;
  - one click to the masked side by side (yellow Bilal, blue `Person 1`);
  - Under the hood showing `ONLY_ON_DEVICE / Nothing sent` next to `ONLY_IN_CLOUD / 186 bytes of the message, masked`.
- **The extension finally tells the hybrid story on its own:**
  - an instant quick card with links off;
  - then "Checked on this laptop" on every scam within about 30–70 s;
  - links that never come back on;
  - a popup whose three-part bar matches `chrome.storage` exactly.
- **Accessibility:** axe is clean everywhere, every keyboard stop has a ring, and the popup toggles are named switches.

---

## QA round 5: a first-time judge with 10 minutes, docs vs. product, release zip, extension "Never ask" hint (2026-11-29)

**Persona and method.**

- I started only from what a judge gets: the GitHub repo page (`gh repo view`, the rendered page at 1280), `README.md`, and `docs/SUBMISSION.md` section 3 (the Devpost testing instructions). I followed A1–A7 and B1–B6 literally.
- **Targets:** hosted https://scamshield-drgth.web.app (hosted = 857e97d), and the release asset `releases/latest/download/scamshield-extension.zip`. The asset's SHA-256 is `26853d5f…20bd2c`, identical to `apps/extension/release/scamshield-extension-1.0.2.zip`. I unzipped it into a scratch folder, loaded it with `load-ext.mjs`, and removed it with `uninstall.mjs`, which returned `{}`.
- **Nano path:** normal tabs in the dev Chrome (9222), driven over raw CDP by a scratch driver. The driver logs every request and request body to `generateContent`, plus console errors and warnings. `LanguageModel.availability()` returned `available`.
- **No-Nano path:** a DevTools-MCP isolated context, whose chip showed "Gemini Nano not on this laptop".
- **Cloud budget: 2 calls, both `gemini-3.5-flash-lite`, both 200:**
  1. Nano tab, A4: "Explain in detail", then "Send it and explain" on the family emergency example (`ONLY_IN_CLOUD`).
  2. No-Nano tab, A4: "Check with Gemini in the cloud (masked)", then "Send the masked copy" (`PREFER_ON_DEVICE`, header `x-goog-api-client: gl-js/3.1.0 fire/3.1.0 hybrid`).
  - The extension hint was shot with **0** cloud calls.
- **Screenshots:** `docs/screenshots/qa5/` (prefix `qa5-`). The requested hint shot is `docs/screenshots/qa5-ext-never-ask-hint-1280.png`, with a copy in `qa5/`.

### Summary

The product holds up on the judge path:

- **BISP prize:** SCAM on-device in 47.4 s, 0 bytes, 0 AI requests.
- **Family emergency:** SCAM on-device in 18.4 s, then the masked explain worked (2.3 s).
- **No-Nano path:** masked cloud verdict in 2.7 s, 186 bytes.
- **Ordinary message:** instant "Looks safe", with no model call.
- The release zip matches the instructions.
- Every link in README.md and SUBMISSION.md resolves.

**What a judge would trip over is the paperwork:**

- The testing instructions never mention the `/judges` tour.
- Step A4 names buttons that don't exist on the no-Nano path, which is the path most judges will be on.
- The README's three headline screenshots show an older build that contradicts the README's own claims.
- Several numbers are stale: prompt v4, the 60 s time limit, the 15–40 s latency and the test counts.

**Counts: P0 1 (owned by a human), P1 5, P2 9.**

### Link and release check

| Item | Result |
|---|---|
| External URLs in README.md and SUBMISSION.md (11) | All **200**: repo, `.git`, releases, `releases/latest/download/scamshield-extension.zip` (redirects to the v1.0.2 asset), `/`, `/check`, `/try/chat.html`, `/try/email.html`, `/under-the-hood`, web.whatsapp.com. Only the `localhost:5173/5199` local-dev URLs don't resolve, as expected |
| Relative links in README (33 files and folders) | All tracked in git; all 14 `#anchors` match headings |
| GitHub About | Public, **Apache-2.0** shown in the sidebar, homepage = hosted URL, 5 topics (`qa5-github-repo-1280.png`) |
| Releases | v1.0.2 is **Latest**, tag = `b5842ea`, one asset `scamshield-extension.zip` (797,632 B); the body has install steps and the SHA |
| Zip contents vs B1–B2 | `manifest.json` is at the zip root (version **1.0.2**, min Chrome 139, permissions `storage` and `offscreen`, hosts WhatsApp, Gmail and `/try/chat.html` and `/try/email.html`). "Choose the folder with manifest.json" is correct. The welcome tab opened on load (B3). The popup shows counts and the split (B6) |
| Secrets | `git grep` finds no `AIza…` keys and no UUID tokens in tracked files. Release zips are gitignored (`apps/extension/.gitignore: release/`). The App Check debug token is only in the release asset, which is documented and revocable. `check-no-secrets.mjs` says OK |

### Privacy verification (network)

| Call | Page showed | Request body | Result |
|---|---|---|---|
| BISP, Nano tab | "Checked on this laptop in 47.4 s. Nothing was sent." | **No** `generateContent` request during the check | Clean |
| Family emergency explain, Nano tab (`ONLY_IN_CLOUD`) | Bilal / 0321 0000917 / 0110 0000 4455 | 0 matches for `Bilal`, `0321`, `0000917`, `0110` or `4455`. It contains `[PERSON_1]`, `[PHONE_1]` and `[ACCOUNT_1]` | Clean |
| Family emergency masked verdict, no-Nano (`PREFER_ON_DEVICE`) | Same | 0 PII matches; App Check header `provider: recaptcha_enterprise` | Clean |
| Extension parcel email, "Never ask" set | Card "Checked on this laptop" | Nothing was sent (the card waits for "Why is this a scam?") | Clean |

Console: the Nano tabs had **0** errors or warnings. The no-Nano tab shows only the known QA4-P2-10 warning ("Unable to create a text session…", ×2), which was left on purpose.

### P0: blocks the submission

- [x] **QA5-P0-01: There is no demo video. The README says "Demo video: coming soon".** (docs, human)
  - Devpost requires a video, and the README's second line points at it. A judge reading the repo sees an unfinished submission.
  - **Fix:**
    - Record it using SUBMISSION.md section 2, then replace line 8 of README.md with the link.
    - Until then, change the line to something neutral, or remove it. Don't leave "coming soon" at submission time.
  - **Files:** `README.md:8`, `docs/SUBMISSION.md` checklist.

### P1: visible to judges

- [x] **QA5-P1-01: The testing instructions never mention the `/judges` 2-minute tour, the best entry point for a judge.** (docs)
  - The landing page has "For judges: a 2-minute tour", and the footer has "For judges". But SUBMISSION.md section 3, the README "Try it" and the README feature list don't mention `/judges` anywhere (`grep judges` only finds "judges accept").
  - A judge with 10 minutes follows 13 dense steps instead of one guided page that already adapts to Nano or no Nano. Round 4 fixed the tour's own copy for both paths.
  - **Fix:**
    - Make A1: "**Start here: https://scamshield-drgth.web.app/judges**. It is a 2-minute guided tour that works with or without Gemini Nano."
    - Move the current A1–A7 under "Want to explore more?".
    - Add the same line near the top of the README, next to Hosted demo.
  - **Files:** `docs/SUBMISSION.md` §3, `README.md:7–9` and "Try it".
- [x] **QA5-P1-02: Step A4 (and README "Try it" step 4) names buttons that don't exist on the no-Nano path.** (docs)
  - **Repro:** in the no-Nano context, open /check, tap **Family emergency**, then look for **Explain in detail**.
  - **Actual:**
    1. The quick-check result offers **Check with Gemini in the cloud (masked)**, **Report this scam** and **It's not a scam** (`qa5-check-family-nonano-1280.png`).
    2. That button opens "Send a masked copy to Gemini?" with **Send the masked copy**, not "Send it and explain" (`qa5-check-family-nonano-ask-1280.png`).
    3. Only after the masked cloud verdict (2.7 s) does **Explain in detail** appear. It needs a second consent and a second cloud call to reach the side-by-side page (`qa5-check-family-nonano-cloud-result-1280.png`).
  - **Expected:** steps that match what a judge without Nano sees. Most judges are on a fresh profile, and the instructions say Nano "can take a while".
  - **Fix:** write A4 for both paths. For example:
    - "With Nano: **Explain in detail**, then **Send it and explain**."
    - "Without Nano: **Check with Gemini in the cloud (masked)**, then **Send the masked copy**. Then **Explain in detail**, then **Send it and explain**."
    - Or point to `/judges` step 2, which already handles both.
  - **Files:** `docs/SUBMISSION.md` §3 A4, `README.md:262`.
- [x] **QA5-P1-03: The three main README screenshots show an older build and contradict the README.** (docs)
  - **`docs/screenshots/check-result-scam.png` (the hero, the first image a judge sees):**
    - The header says "Install the extension" and has no "More" menu.
    - The flags are raw Nano text ("Claims a prize from BISP without providing legitimate verification").
    - The headline is "Report this message to the relevant authorities".
    - A blue "Getting a second opinion. Gemini Nano works best with English…" box appears on an **English** message.
    - Today's build shows plain rule labels, the hand-written next step and no auto cloud call (`qa5-check-bisp-nano-1280.png`).
  - **`docs/screenshots/under-the-hood-1440.png`:**
    - The Remote Config card says **"Source: built-in defaults. Remote Config isn't connected in this build yet."**, with `prompt_version v3`.
    - The README section right above it says "Remote Config drives the routing… the web app listens for real-time updates". A judge checking the claim sees the opposite.
    - Today's page shows 7 live keys "From Remote Config" (`qa5-uth-1280.png`).
  - **`docs/screenshots/explain-result.png`:**
    - "Report the scam number 0321 0000917 to PTA by **dialing 8866** or visiting their complaint portal" and "File a report with the FIA Cybercrime Wing". That is an invented helpline number, which CLAUDE.md forbids, and exactly what QA4-P2-05 removed from the product.
    - The subtitle "Your laptop removed everything that could identify you" is old over-claiming copy.
    - Today: generic report rows and "masked every number and the names it recognised" (`qa5-explain-result-1280.png`).
  - `ext-whatsapp-card-scam.png` shows a **Report** button on the card. The v1.0.2 card has **Why is this a scam?** and **It's not a scam**, and Report sits inside the expanded panel (`qa5-ext-never-ask-hint-1280.png`). This one is minor.
  - **Fix:**
    - Re-shoot the four images on the hosted build at 1440. You can reuse `qa5-check-bisp-nano-1280.png`, `qa5-explain-result-1280.png` and `qa5-uth-1280.png` as they are.
    - Update the alt text: the hero alt says "19.2 s" and "four red flags".
    - This is the open SUBMISSION checklist item "Screenshots in the README re-shot on the final build (QA1-P2-27)".
  - **Files:** `docs/screenshots/{check-result-scam,explain-result,under-the-hood-1440,ext-whatsapp-card-scam}.png`, `README.md:11,166,170`.
- [x] **QA5-P1-04: Stale technical facts in the README, SUBMISSION and the diagram.** (docs)

  | Claim | Where | Truth |
  |---|---|---|
  | `prompt_version` default `v4` | README:109 (RC table) | `remoteconfig.template.json` and the live Under the hood: **v7** (`packages/core/src/prompts.ts:4`) |
  | "the shipped prompt is v4 and has not been re-measured" | README:221, README:459, SUBMISSION "Real Gemini Nano" | Shipped is **v7** |
  | On-device time limit "60 s by default" | README:59, `docs/architecture.svg` (desc and the box "No answer in time (60 s)") | `DEFAULT_ON_DEVICE_TIMEOUT_MS = 90_000` (`router.ts:408`), extension `ON_DEVICE_TIMEOUT_MS = 90_000` |
  | "The extension does it [the second opinion] in the background when Nano is available" | README:63 | v1.0.2 never does: `handler.ts:238–241` asks first unless "Never ask" |
  | "Extension: when Nano is available, tapping **Why is this a scam?** sends the masked text" | README:195 | v1.0.2 shows the masked text inline with **Send the masked copy** first (default "Always ask") |
  | Test counts "core about 120, web about 100, extension about 120, plus 30 Playwright" | README:346 | 167 / 114 / 150 / 37 (HANDOFF). "330+" is now "430+" |
  | "Two independent QA rounds" | README:452 | Four, now five |
  | Built with "`gemini-3.5-flash`" | SUBMISSION "Built with" | Both RC cloud models are `gemini-3.5-flash-lite`; flash is only a possible setting |

  - **Why P1:** the judging criterion is technological implementation. A judge who opens Under the hood (prompt v7, 90 s) next to the README (v4, 60 s) sees docs that weren't kept up. Two of the rows understate the privacy behaviour, which is the core idea.
  - **Fix:** update the rows above. Then either re-run `nano-eval.mjs` on the 120 fixtures with v7 (see top-5 #4), or say plainly "measured with prompt v3; shipped v7".
- [x] **QA5-P1-05: The latency promise is too optimistic, so a judge may think it has hung.** (docs)
  - A3 says "On a laptop without a GPU, an on-device check can take 15 to 40 s". The README says "about 17 s warm, 35 s cold".
  - Measured today on the hosted site, Nano warm:
    - BISP 47.4 s;
    - family emergency 18.4 s;
    - example screenshot 50.6 s.
  - HANDOFF records 52.6 s for the /judges tour.
  - **Fix:**
    - Say "can take up to about a minute on a laptop without a GPU. The quick look shows straight away, and **Stop waiting and keep the quick check** is always there."
    - Mention that the first check after a browser restart is the slowest.
    - In the video script, change "Real time: 18 s" to the real time measured on the recording.
  - **Files:** `docs/SUBMISSION.md` §3 A3, §2 note, `README.md:243–244,458`.

### P2: polish

- [ ] **QA5-P2-01 (docs): example chips run the check straight away. There is no "Check this message" step.**
  - A3, the README "Try it" step 2 and the video script (0:25) say "Tap **BISP prize**, then **Check this message**".
  - Tapping a chip starts the check immediately. The "Check this message" button disappears and the quick look appears (`qa5-check-bisp-pending-1280.png`).
  - A literal judge looks for a button that isn't there.
  - **Fix:** "Tap the **BISP prize** example. It is checked straight away."
- [x] **QA5-P2-02 (web-check-side): the screenshot result's pin rail sits on top of the image, repeats labels, and doesn't point at anything.**
  - **Evidence:** `hosted-screenshot-ondevice.png`, `qa5-screenshot-nano-result-1280.png`, `qa5-screenshot-nano-result-390.png`.
  - **Actual:**
    - When Nano returns no `box`, `.pin-rail` is placed `position:absolute; right:.75rem; top:.75rem` inside the stage. Measured at 1280: the rail spans x 373–476 px and the image x 119–417 px, so the chips cover 44 px of the picture. That is the "4G 82%" status bar, which is itself evidence for a clock-mismatch finding.
    - At 390 they cover "4G 82%" completely.
    - The labels are the area name only, so two time findings read "1 Time", "2 Time". Today's run read "1 Time", "2 Reference".
    - Design 06 puts each pin **next to a ring on the actual row**. A rail stuck in the corner reads as a leftover.
  - **Judgement:** it looks unfinished, and it is the most visible defect on the strongest on-device multimodal screen.
  - **Fix, in order of value:**
    1. **The example image is ours, so give it known regions.** Add a static map for the bundled example, area to box: `time` = the "Time 14:72" row, `clock` = the status-bar clock, `reference` = the Reference row, `amount` = the "Rs 25,000" line. When a finding has no `box` but its `area` is in the map, draw the ring and pin there, as in design 06. That way the example, which every judge uses, always matches the design.
    2. **For user images with no boxes, take the rail off the image.** Render it as a one-line legend under the picture, inside the stage below the `<img>`, or drop it. The numbered list on the right already carries the findings. Never use `position:absolute` over the image.
    3. **Label each chip with the finding's value, not just the area.** For example "1 Time 14:72", "2 Clock 9:41". Merge findings that share an area.
  - **Related (core):** today's second finding, "Reference: TX-00213 — Reference number seems inconsistent with a typical payment transaction", is vague and unsupported. The real second giveaway, the 9:41 clock against 14:72, was missed. Consider dropping findings whose reason has no concrete value or contradiction (no digit, time or amount in the quote), the way prompt v7 already filters invented ones.
  - **Files:** `apps/web/src/pages/check/ScreenshotCheck.tsx:272,516–523`, `apps/web/src/pages/check/screenshot.css:21–23`, `packages/core/src/screenshot.ts`.
- [x] **QA5-P2-03 (extension): the "Never ask" hint line, re-shot live. It works but reads detached.**
  - **Setup:** v1.0.2 release, popup Settings > "Never ask" (`settings.askBeforeCloud: false`), /try/email.html in a normal tab, "Parcel held at customs".
  - **What happened:**
    - The quick card appeared in about 3 s, with "Quick check, still checking on this laptop".
    - The final card showed SCAM / "Fake delivery fee" / "Checked on this laptop" within 75 s.
    - Under the buttons: a cloud icon and "Gets a second opinion from Gemini in the cloud. Names and numbers are masked first." (`qa5-ext-never-ask-hint-1280.png`). No cloud call was made.
  - **Judgement:** it is the right content in the right place, and the icon size is fixed. Two issues:
    - The sentence has no subject, so it isn't clear which button it describes. It sits under both "Why is this a scam?" and "It's not a scam".
    - Grey text next to a blue icon makes it look like a status line, not a note about a button.
  - **Fix:**
    - Reword as "**Why is this a scam?** sends a masked copy to Gemini in the cloud. Names and numbers are hidden first."
    - Tie it to the button with `aria-describedby`.
    - Optionally put it on one line at 12–13 px, aligned with the button's left edge.
  - **File:** `apps/extension/src/content/card.ts:317`.
  - **Fixed:**
    - The line reads "**Why is this a scam?** sends a masked copy to Gemini in the cloud for a second opinion. Names and numbers are hidden first." On "Check first" cards it names "Why should I be careful?" instead.
    - The button points at the line with `aria-describedby="ss-cloud-hint"`.
    - The button name is in ink, semibold (`test/qa4.test.ts`).
- [ ] **QA5-P2-04 (web-pages): Under the hood's top row is unbalanced at 1280.**
  - The Remote Config card is about 590 px tall (7 keys stacked, each with a "From Remote Config" line). Gemini Nano, App Check and This session are about 230 px, leaving a large empty area under three of the four cards (`qa5-uth-1280.png`).
  - **Fix:** keep three status cards in the row. Move Remote Config to a full-width card below, laid out as a 2–3 column key/value grid with one "All values from Remote Config, fetched just now" line instead of seven.
  - **File:** `apps/web/src/pages/UnderTheHoodPage.tsx` and its CSS.
- [ ] **QA5-P2-05 (web-pages, docs): the Under the hood log is per tab.**
  - `checkLog.ts` uses sessionStorage, and entries are copied only to tabs that are already open.
  - The README links straight to `/under-the-hood`, so a judge who opens it from the README or a new tab sees "1 check" or an empty log. In this run the log held only that tab's check, not the BISP and family checks from other tabs.
  - **Fix:**
    - Say "in the same tab" in A6.
    - Or keep the masked log in localStorage or IndexedDB, like History. It already holds masked previews only.
- [x] **QA5-P2-06 (core): the on-device BISP result underlines "Congratulations" for "Says you won a prize".**
  - The prize claim itself ("has won Rs 50,000 in the BISP lucky draw") is left plain (`qa5-check-bisp-nano-1280.png`).
  - **Fix:** take the `prize` quote from the win phrase, as was done for the courier fee quote in QA4-P2-04.
  - **File:** `packages/core/src/heuristics.ts`.
- [x] **QA5-P2-07 (extension): the popup's empty state doesn't mention the practice pages.**
  - The empty state says "Open WhatsApp Web or Gmail and ScamShield will start checking new messages."
  - The instructions send judges to `/try/chat.html`.
  - **Fix:** add "Or try it on the practice chat", linking to the hosted page.
  - **File:** `apps/extension/src/popup/`.
  - **Fixed:** the popup's empty state adds "Try it on the practice chat (invented messages, opens in a new tab)". It links to https://scamshield-drgth.web.app/try/chat.html with `target="_blank"` (`emptyLines` in `src/popup/state.ts`, tested in `test/popup.test.ts`; `qa5fix-ext-popup-empty.png`).
- [ ] **QA5-P2-08 (docs): B4 wording.** B4 says "a scam gets a card underneath". In the practice inbox (and Gmail) the card sits **above** the email body, and the page itself says "A warning appears above scam emails". Say "under the message (above the email body in Gmail)".
- [ ] **QA5-P2-09 (docs): the testing instructions are too long for a 10-minute judge.**
  - Section A has 7 steps with nested bullets, B has 6, plus three paragraphs: about 650 words before the judge sees anything.
  - **Fix:** after P1-01, keep at most 5 short lines for A ("/judges; or /check, then a chip, then Explain in detail; Under the hood") and 4 for B. Move the Nano download explanation into a single "If the chip says 'not on this laptop'" line.

### Earlier rounds: checked again and still fixed

- QA4-P2-05 (no invented report rows): the explain page shows "Report the sender's number to PTA if it came by SMS or WhatsApp." and "Tell your family…". The prompt still gives "Complain to FIA's cybercrime wing" as an example, but the UI maps report rows to its own fixed list.
- QA4-P2-07 (extension consent): the default is "Always ask"; "Never ask" shows the hint, and no call is made without a tap.
- QA4-P0-01 (screenshot CSP): fixed. The hosted example screenshot runs on-device (50.6 s) with 0 console errors.
- The family example in the ask dialog: Person 1, Phone 1 and Account 1 are masked, "Ammi" (a kinship word) is kept, and focus starts on "Send it and explain".

### Judged against the criteria

- **Technological implementation (strong).**
  - The routing is correct and visible: on-device verdicts send 0 requests, the hybrid call carries the SDK's `hybrid` client tag, the explain call goes to `ONLY_IN_CLOUD`, and no body contains PII.
  - Every verdict states where it ran and how many bytes left, and "See every step of this check" links to the log.
  - Weak spots: docs that lag the code (P1-04) and an accuracy table measured on prompt v3.
- **Design (good, almost finished).**
  - The verdict slip, the explain side by side, the landing page, the welcome tab and the extension card are coherent with the design system.
  - The rough edges a judge will see: the screenshot pin rail (P2-02), the unbalanced Under the hood row (P2-04) and the stale README images (P1-03).
- **Potential impact (strong).**
  - Real local scams in English, Roman Urdu and Urdu, calm copy for parents, Family circle and practice.
  - It would land harder with a short "who this is for" moment in the video.
- **Quality of idea (strong and clear).**
  - "Raw text only to ONLY_ON_DEVICE, masked text anywhere else, ask first" is easy to grasp, and the yellow/blue side by side makes it obvious in one screen.

### Top 5 things that would most raise the score (under 10 hours in total), ranked

1. **Send judges to `/judges` first, and make the instructions match both paths** (P1-01, P1-02, P2-01, P2-09): about 45 min. It is the cheapest change with the biggest effect on what a judge actually experiences in 10 minutes.
2. **Record and link the demo video** (P0-01): about 3 h. It is required, and judges often score from the video alone. Show the on-device stamp, the masked side by side and the extension card, and caption the real latency.
3. **Re-shoot the README screenshots and fix the stale facts** (P1-03, P1-04, P1-05): about 1 h. Right now the hero image shows the old raw-Nano output, the Under the hood image says Remote Config "isn't connected", and the explain image has an invented "8866" helpline. These undercut exactly the claims the README makes.
4. **Re-run the real-Nano evaluation with prompt v7 and publish it** (`scripts/dev/nano-eval.mjs`, 120 fixtures, cloud blocked): about 1 to 2 h of machine time plus 20 min to update the tables. "Measured on the shipped prompt" turns the accuracy section from a projection into evidence for the technical criterion.
5. **Finish the screenshot check's on-image pins** (P2-02): about 1.5 h. Use known regions for the bundled example, take the rail off the image, and label pins with values. It is the only on-device multimodal feature and the most "AI-visible" screen. Also balance the Under the hood top row (P2-04, about 30 min) while in the web app.


---

## QA round 6: phones and assistive technology (2026-11-29)

**Method and targets.**

- **Web:** hosted https://scamshield-drgth.web.app (14d876c).
- **Phone and tablet sweep:** a raw-CDP driver in normal dev-Chrome tabs (9222) ran 12 routes at 360x780, 390x844, 430x932, 768x1024 and landscape 844x390, with mobile and touch emulation on. Each route got an in-page audit: overflow, interactive boxes under 44 px, text under 16 px, fixed and sticky elements, headings, landmarks, Urdu `lang`/`dir`, link text and unnamed controls.
- **Large text:** the same sweep at 390 with `largeText: true`. The settings were restored afterwards.
- **Keyboard and screen reader (Nano path):** a keyboard-only /check flow in a normal tab. A MutationObserver logged every live-region change with its timestamp, as a proxy for what a screen reader would hear. I also took full AX-tree dumps, the focus position and ring after every Tab, and the dialog trap, Escape and return focus. The dialog was then shrunk to 390x420 (on-screen keyboard) and turned to 844x390.
- **No-Nano path:** a DevTools-MCP isolated context, covering the quick result, report sheet, ask dialog, offline cloud error, screenshot example, practice, menu, an Urdu message, and forced-colors plus reduced-motion emulation.
- **Extension v1.0.4:** unzipped from `apps/extension/release/scamshield-extension-1.0.4.zip`, loaded with `load-ext.mjs` and uninstalled with `uninstall.mjs`, which returned `{}`. It was tested on `/try/chat.html` in a normal tab: closed-shadow HTML through `DOM.getDocument({pierce:true})`, the AX tree, keyboard focus read from the AX `focused` node, and forced colors.
- **Cloud budget: 1 call.** One "Explain in detail" on the family example, on the Nano path. The request body (2,737 B) had 0 matches for `Bilal`, `0321`, `0000917`, `0110` or `4455`; it held only `[PERSON_1]`, `[PHONE_1]` and `[ACCOUNT_1]`. A second `generateContent` entry with no inline body was logged next to it. It is probably the same call seen twice by the Network domain, but I did not check its method. The Nano checks made 0 AI requests.
- **Screenshots:** `docs/screenshots/qa6/` (prefix `qa6-`). Route shots are named `qa6-<route>-<WxH>.png` (full page at 360 and 390) and `qa6-<route>-large-390.png`.

### Summary

The layout is solid on phones:

- No horizontal scroll on any route at any width or orientation, in default or large-text mode.
- Large-text mode leaves 0 text under 16 px.
- Every page has one `h1`.
- Every keyboard stop shows a 2 px ring.
- Dialogs start on the primary action, close on Escape and return focus to their trigger.

The two real problems are elsewhere:

- **Windows high contrast (forced colors):** the verdict stamp and the underlined warning words disappear.
- **Screen-reader announcements on /check:** the quick verdict is never announced, but a seconds counter is announced every second.

**Counts: P0 0, P1 5, P2 10.**

### P0: blocks the demo

None.

### P1: visible to judges / blocks assistive-tech users

- [x] **QA6-P1-01: In forced colors (Windows high contrast), the underlined warning words disappear from the message.** (web, shared)
  - **Repro:**
    1. In DevTools, set Rendering, then "Emulate CSS forced-colors: active" (or use the MCP `emulate forcedColors=active`).
    2. Open `/check` at 390 and click **Account blocked**.
    3. Scroll to "The message you got".
  - **Expected:** the flagged words stay readable and visibly marked.
  - **Actual:**
    - The message reads "your mobile wallet account will be ___ due to … Update now: ___ and enter your ___ to keep your account active". **BLOCKED**, the link and **4-digit PIN** are invisible. Only the superscript numbers remain.
    - Computed `mark.flag`: `color: rgb(0,0,0)` (forced `MarkText`) on a black Canvas, with `background-color: rgba(255,255,0,0)`. The underline is a `linear-gradient` background image, and forced colors strips those.
    - The same `mark.flag` is used on /practice, so it has the same risk.
  - **Fix:** in `apps/web/src/styles/tokens.css`, after line 60, add:
    `@media (forced-colors: active){ mark.flag{background:none;color:CanvasText;text-decoration:underline 2px;text-underline-offset:3px} mark.flag sup{color:CanvasText} }`
    - The extension card is fine here: its highlights keep the system Mark colours (`qa6-ext-prize-forced-colors-1280.png`).
  - **Evidence:** `qa6-forced-colors-message-flags-390.png`.
- [x] **QA6-P1-02: In forced colors, the verdict stamp is invisible on every surface, including the extension card.** (web, extension)
  - **Repro:** use the same emulation, then open `/` (hero), or `/check` with any example, or a card on `/try/chat.html` with the extension.
  - **Expected:** a bordered "SCAM" / "CHECK FIRST" stamp.
  - **Actual:**
    - An empty gap where the stamp should be. The AX name ("Verdict: Scam. Quick check") is still there, so screen readers are fine, but low-vision high-contrast users lose the one loud element.
    - **Cause:** `.stamp { mix-blend-mode: multiply }` together with `-webkit-text-fill-color: var(--red)` and the grain mask. In forced colors the text and border become white, and white multiplied on a black Canvas is black.
  - **Fix:** add
    `@media (forced-colors: active){ .stamp{mix-blend-mode:normal;-webkit-mask-image:none;mask-image:none;border-color:CanvasText;outline-color:CanvasText} .stamp .big,.stamp .small{-webkit-text-fill-color:CanvasText;color:CanvasText} }`
    - **Files:** `apps/web/src/styles/components.css` (the `.stamp` rules) and the card stylesheet in `apps/extension/src/content/` (the `.stamp`/guard CSS injected into the shadow root).
  - **Evidence:** `qa6-forced-colors-quick-result-390.png`, `qa6-forced-colors-landing-hero-390.png`, `qa6-ext-prize-forced-colors-1280.png`.
- [x] **QA6-P1-03: Screen readers hear a seconds counter every second, but never the quick verdict. The explain page doubles the counter and then reads the whole answer.** (web: check, explain, screenshot)
  - **Repro (Nano path, keyboard only):**
    1. On `/check`, Tab to **Family emergency** and press Enter.
    2. Log changes to `[role=status],[aria-live],[role=alert]` (logger in `scratchpad/qa6/flow.mjs`).
  - **Actual (logged, with times):**
    - **4.1 s:** the LiveSummary says "Checking the message."
    - **4.1–46.2 s:** `div.pending-box[role=status]` changed **42 times**: "Reading it on this laptop with Gemini Nano… 0 s / 1 s / 2 s …", each time with "On this laptop / Stop waiting and keep the quick check" in the text. It sits inside `article[aria-busy=true]`. Depending on the screen reader, that is either 42 announcements or none.
    - **Never announced:** the quick result. The red "SCAM, This looks like a scam at first glance" and its 4 signs are only on screen. The LiveSummary has no text for the pending-with-quick state.
    - **46.3 s:** "Result: Scam, very likely. Call them on the number you already have…" At the same moment, focus moves to the h2 with the same text, so it is read twice.
    - **On `/check/explain`:** `aside.answer[aria-live=polite]` wraps `p.loading-line[role=status]`, so each second's "…It only sees the blue placeholders. 1 s" changes 2 live regions. When the answer lands, the whole aside (about 600 characters of explanation and steps) is announced, again while focus moves to its h2. `/check?mode=screenshot` has the same pattern (`.shot-result aria-live` around the whole result).
  - **Expected:** one short announcement per stage:
    - "Quick check: this looks like a scam, 4 warning signs. Gemini Nano is still checking."
    - Then "Checked on this laptop: scam, very likely."
    - No ticking counter.
  - **Fix:**
    1. `CheckPage.tsx:542`: remove `role="status"` from `.pending-box` and put `aria-hidden` on the `<b className="elapsed">`. Announce `slowNote` once at most.
    2. `LiveSummary` (`CheckPage.tsx:439`): when `view.kind === "pending" && view.quick`, say the quick verdict and the number of signs.
    3. For the final result, either announce or move focus, not both. The simplest is to keep the focus move and make the live text short ("Result ready.").
    4. `ExplainPage.tsx:165`: drop `aria-live` from `aside.answer` and announce "Gemini’s answer is ready" through a `vh` status. Line 284: hide the seconds.
    5. `ScreenshotCheck.tsx:295`: the same change as step 4.
- [x] **QA6-P1-04: Keyboard focus falls to `<body>` after starting a check, and again after a failed cloud check.** (web: check)
  - **Repro:**
    1. On `/check`, Tab to an example button (or type and Tab to **Check this message**) and press Enter. `document.activeElement` is `BODY` 1.5 s later, because the focused button unmounts.
    2. On the no-Nano path: **Check with Gemini in the cloud (masked)**, go offline, then **Send the masked copy**. The error card shows, and focus is on `BODY` again.
  - **Impact:**
    - A screen-reader or keyboard user is dropped to the top of the page, and the next Tab goes to "Skip to content".
    - During the 15–60 s on-device wait, they have no way to find the result except by searching.
  - **Fix:** in `submit()`/`startCheck`, move focus to the result aside (`<aside className="check-side" tabIndex={-1}>`) or to the quick slip's h2 as soon as the pending view renders. In the model-error branch, focus the error title.
  - **File:** `apps/web/src/pages/CheckPage.tsx` (submit, `PendingSlip`, `ErrorState` usage at lines 343–360).
- [x] **QA6-P1-05: Urdu-script messages render left to right with `lang="en"` on /check and the other message views.** (web)
  - **Repro:** in the no-Nano context, paste
    `آپ کا موبائل والیٹ اکاؤنٹ دو گھنٹے میں بند ہو جائے گا۔ ابھی wallet-verify-pk.top پر جا کر اپنا 4 ہندسوں کا PIN درج کریں۔`
    into `/check` and press **Check this message**.
  - **Actual:**
    - The textarea is `direction: ltr`.
    - The checked message (`p.msg-text`) is LTR, left-aligned and inherits `lang=en`.
    - The full stop "۔" and the warning-sign superscripts land on the wrong side of their words, and lines start mid-sentence.
    - A screen reader reads it with the English voice.
    - /community's Urdu row has `dir="auto"` but `lang=en`.
  - **Expected:** `dir="auto"` on the message views, plus `lang="ur"` when the text is mostly Arabic script. Urdu is a headline audience for this product and the reason the router escalates to the cloud.
  - **Fix:**
    - Add `dir="auto"` to the `<textarea id="check-text">` (`CheckPage.tsx:246`) and to `<p className="msg-text">` (`MessageWithFlags.tsx:22`).
    - Add `lang={isArabicScript(text) ? "ur" : undefined}`. Core already detects script for routing.
    - Do the same in `CommunityBoard.tsx:104` (`<bdi>`), `HistoryRow.tsx:53`, `FamilyViews.tsx:137` and the explain page's two boxes.
  - **Evidence:** `qa6-check-urdu-message-ltr-390.png`.

### P2: polish

- [ ] **QA6-P2-01: Tap targets under 44 px on phones in default text size.** (web)
  - **Under 44 px tall (the full list is in the route audit):**
    - Every `Button size="sm"` is 36 px tall at 360–430. That covers Menu; the five example buttons; Check a screenshot; Explain in detail, Report this scam, It’s not a scam and Check with Gemini in the cloud on the result; Check another message; Show filters; Delete all checks; Refresh values; Clear log; Share with ScamShield; and the 404 buttons.
    - Footer links are 33 px.
    - Community filter chips and report-sheet "Where you got it" chips are 32 px.
    - Under the hood log "details" toggles are 30 px.
    - /judges "Want to explore more" links are 24 px.
    - Privacy switches are 38×22. The row label is not a click target.
  - **Very small:**
    - /family "See an example dashboard" is 197×16.
    - "See every step of this check" is 17 px.
    - "Back to the verdict" is 21 px.
  - **Note:** large-text mode fixes most of these (chips 40, toggles 48×28).
  - **Fix:** `@media (pointer: coarse){ .btn.sm, .chip, .row-toggle{min-height:2.75rem} footer nav a{padding-block:.375rem} .toggle{…48×28…} }`. Give the link-style buttons `padding-block` so the hit area reaches 44.
  - **Files:** `components/chips.css`, `styles/components.css` (`.btn.sm`), `layout` footer CSS, `components/Toggle.tsx` CSS, `pages/family/family.css`.
- [ ] **QA6-P2-02: Body text under 16 px on phones in default mode.** (web)
  - **13–14 px:** source tags (13), history time and site (13.5), footer copy (13.5), the empty slip's step copy (14), privacy setting descriptions (14), the screenshot drop hint (13.5), and explain `.cap` and foot (13.5).
  - **15–15.5 px:** most `p`/`li` copy.
  - **11 px:** the flag superscript numbers in the message (`mark.flag sup{font-size:0.6875rem}`). These are the numbers the whole "numbered signs" idea depends on.
  - **Note:** large-text mode clears all of it (0 nodes under 16 px).
  - **Fix:** at `max-width:640px`, set body copy to 1rem and the sup to about 0.8125rem.
  - **File:** `styles/tokens.css:61`.
- [ ] **QA6-P2-03: On phones, the visual order and the reading or Tab order disagree on /check, and the numbered signs point at underlines about 900 px below.** (web)
  - **Order:**
    - At 390 the result is first on screen (aside top 88 px, message top 963 px, by CSS order).
    - The DOM, and so the screen reader and Tab order, is message, Check another, Check a screenshot, provenance, then the result.
  - **Numbering:**
    - The result's "1 … 4" refer to underlines the user can't see without scrolling past the whole slip.
    - /practice has the same problem: after answering, the page scrolls to "You got it right" and the underlined message is off screen (`qa6-practice-feedback-390.png`).
  - **Fix:** keep verdict-first, but render the aside first in the DOM at phone widths (or drop the CSS reorder). Under the flags list on phones, add "The numbers match the underlined words in your message below" with a "Show the message" link.
  - **Evidence:** `qa6-fam-result-390.png`, `qa6-fam-result-full-390.png`.
- [ ] **QA6-P2-04: /history skips a heading level.** An expanded row's `<h3>Warning signs</h3>` and `<h3>What to do</h3>` sit directly under the h1 (`HistoryRow.tsx:73,88`). **Fix:** add a visually hidden `<h2>Your past checks</h2>` above the list, or use h2 in the rows.
- [ ] **QA6-P2-05: In forced colors, masked placeholders lose their box.**
  - In the ask dialog, report sheet and explain page, "Person 1", "Phone 1" and "Link: wallet-verify-pk.top" become plain inline text. The copy still says "Blue boxes hide names…", and the yellow highlights on the explain page also vanish.
  - **Fix:** `@media (forced-colors: active){ .mask,.pii{border:1px solid CanvasText;padding:0 .25em} }` (MaskedText CSS).
  - **Evidence:** `qa6-forced-colors-ask-dialog-390.png`.
- [ ] **QA6-P2-06: When a masked cloud check fails, the red quick verdict is replaced by a grey error, and the copy is wrong when offline.**
  - **Repro (no Nano):**
    1. Run Family emergency.
    2. Choose **Check with Gemini in the cloud (masked)**.
    3. Go offline.
    4. Choose **Send the masked copy**.
  - **Actual:**
    - The SCAM card disappears, and the screen says "We couldn’t reach Gemini in the cloud. Only masked text was sent." Nothing was sent, because the browser was offline.
    - A worried user is left with no verdict on screen.
  - **Fix:** keep the quick result and add an inline amber notice. When `!navigator.onLine`, say "Nothing was sent. Check your internet and try again."
  - **File:** `CheckPage.tsx:343–358`.
  - **Evidence:** `qa6-nonano-cloud-error-offline-390.png`.
- [ ] **QA6-P2-07: The on-screen keyboard (short viewport) and landscape views hide the main actions.**
  - **Dialog at 390×420:** the confirm dialog scrolls internally (scrollHeight 556, clientHeight 381). The focused **Send it and explain** button sits at y 458–502, below the visible area, and nothing scrolls it into view (`qa6-fam-dialog-short-390x420.png`).
  - **Landscape 844×390:** the /check textarea fills the screen and **Check this message** is below the fold (`qa6-check-844x390.png`). At 844×390 the dialog itself fits (`qa6-fam-dialog-844x390.png`).
  - **Fix:**
    - Make `.confirm-acts` sticky at the dialog bottom (`position:sticky;bottom:0;background:var(--surface)`).
    - Give the textarea `height:min(14rem,40dvh)`.
- [ ] **QA6-P2-08: Modals don't lock page scroll.** With the confirm dialog or report sheet open, `html` and `body` overflow stay `visible`, so on touch the page behind scrolls under the modal. **Fix:** `html:has(dialog[open]){overflow:hidden}`.
- [ ] **QA6-P2-09 (extension): the on-device upgrade isn't announced.**
  - The quick card's `role=status` "Quick check, still checking on this laptop" is removed when Nano finishes. "Checked on this laptop" appears as plain text. The page-level live line stays at "ScamShield: this message looks like a scam."
  - That is fine when the verdict is unchanged. I did **not** test a verdict change (scam to check first), where silence would be wrong.
  - **Fix:** when the source upgrades, update the page-level live text once ("Checked on this laptop: still looks like a scam."), and always do so when the verdict changes. Files: `apps/extension/src/content/card.ts` and the controllers.
- [ ] **QA6-P2-10 (web, 768 tablet): the empty result slip is narrower than the column above it.** Its right edge is at 688 px against 720 px for the textarea and buttons (`qa6-check-768x1024.png`). **Fix:** remove the `max-width` on `.slip-empty` at the single-column breakpoint.

### Verified good (round 6)

| Area | Result | Evidence |
|---|---|---|
| Horizontal scroll | None: 12 routes × (360, 390, 430, 768, 844×390), plus large text at 390. `scrollWidth` equals the viewport everywhere | `qa6-*-360x780.png` … `qa6-*-844x390.png` |
| Sticky and fixed elements | None on any route, so nothing overlaps in landscape | route audit |
| Large text at 390 | Root 20 px, 0 text nodes under 16 px, no overflow on any route | `qa6-*-large-390.png` |
| Headings and landmarks | One h1 per route; header, `nav "Main"` (the duplicate desktop copy is `display:none`), main, `aside "Result"`, footer, `nav "More pages"`; skip link works | AX dumps |
| Verdict order in the slip | Stamp (`role=img`, "Verdict: Scam. Very likely"), then category, then h2 = the one next step, then meter, then "Warning sign 1: …" list, then actions, then "Where this was checked" | `qa6-fam-result-390.png` |
| Flag numbers for screen readers | Each mark reads "new number, warning sign 1" (`vh` text inside the `sup`) | AX snapshot |
| Focus ring | 2 px ink outline on every stop; cyan system outline in forced colors | flow report |
| Dialogs | Focus starts on **Send it and explain** / **Send the masked copy**; Tab and Shift+Tab stay in the dialog (plus browser chrome, as native `<dialog>` does); Escape closes and returns focus to the trigger. The report sheet does the same, its chips are a labelled `radiogroup`, and "Anything else to hide?" is labelled | `qa6-fam-dialog-390.png`, `qa6-nonano-report-sheet-390.png` |
| Menu (390) | `aria-expanded`/`aria-controls`; focus goes to the first link; 52 px items; Escape returns focus to Menu | `qa6-menu-open-390.png` |
| Reduced motion | Global `animation-duration:.01ms`; stamp `animation: none`; indeterminate bars stopped | `components.css:158` |
| Practice | 56 px answer buttons; focus to "You got it right."; one concise status ("You got it right. This was a scam. 2 warning signs.") | `qa6-practice-feedback-390.png` |
| Explain at 390 | h1, then "Stayed on your laptop", then "Sent to Gemini", then the answer (QA4-P2-06 holds); 1 name, 1 phone and 1 account swapped back in locally | `qa6-explain-result-full-390.png` |
| Extension card (keyboard, AX) | `region "ScamShield warning: Scam"`, h3 title, **Why is this a scam?** with `aria-expanded`. Enter moves focus to the h4 "What gave it away", whose signs are listed with quotes. The inline cloud ask is a labelled group with **Send the masked copy** / **Not now**. The scam link is `aria-disabled` and struck through. The page-level live text says "ScamShield: this message looks like a scam." once | `qa6-ext-prize-quick-1280.png`, `qa6-ext-prize-final-1280.png`, `qa6-ext-prize-why-open-1280.png` |
| Privacy | Explain request: placeholders only, 0 PII; on-device checks: 0 AI requests | network log |

### Not covered this round

- **Extension popup** (keyboard and AX tree) and the **onboarding welcome tab**.
- **Gmail practice inbox card.**
- **Some web states:**
  - `/family` signed-in and the example dashboard at phone widths;
  - `/history` delete-all dialog;
  - Under the hood "Run …" buttons at phone widths;
  - the screenshot check with a real upload on Nano.
- **The on-device 90 s timeout state.** I couldn't reproduce it; I used the offline cloud error instead.
- **A real screen reader** (NVDA or Narrator). Live-region behaviour is inferred from DOM changes and the Chrome AX tree, including whether Chrome suppresses updates inside `aria-busy`.
- **430 and 768** were checked only by the automated audit, not by eye.

## Round 9: ask family, scam wave, chat-list markers, learned check (2026-11-30)

Scope: web `/check` and `/under-the-hood` run in dev (rules quick check, `fetch` to non-local hosts stubbed to fail; none attempted), extension by code plus existing screenshots (no unpacked extension run). Browser, tab and dev server closed.

**Verdict: no P0, no privacy leak found.** The ask-family text, the on-device preview path and the learned line are all clean.

### P0
None.

### P1
- **QA9-P1-01 `/check` wave banner: "Hide this for a week" is a 13 px, 20 px-high text link.** Below the 16 px text rule and a poor tap target for the older users this serves. It is also far from the message it hides, top right on desktop. `apps/web/src/components/ScamWaveBanner.tsx` (`.wave-hide link-btn`). Shot: `docs/screenshots/qa9-wave-en-1280.png`. Fix: 16 px, min-height 44 px (or a secondary button), keep the focus ring (verified 2 px ink).
- **QA9-P1-02 Banner text runs into its link.** "…app or website.See scams this week" has no space or break before the link in English (inline span then inline anchor). Shot `qa9-wave-en-1280.png`. Fix: put the link on its own line (`display:block`, margin-top 4 px) or add a space.
- **QA9-P1-03 Urdu banner is cramped.** At 390 the Nastaliq title, body and both links are packed with a tight line-height (about 1.5, marks of one line touch the next) and the 13 px hide link is the smallest text on the page. Not clipped, but it looks dense next to the roomy check form. Shot `qa9-wave-ur-390.png`. Fix: line-height at least 1.9 and 16 px+ for `lang=ur` in `.wave-text`, 8 px gap between lines. Note: the DevTools window could not go below 501 px wide, so 390 was checked by eye at about 500; overflow was not reproduced at that width.
- **QA9-P1-04 Chat-list marker eats the preview (extension).** On the practice chat the marker ("SCAM  Looks like a scam…") truncates its own label and leaves a clipped "A" of the real preview beside the badge. It never covers the unread badge, time or chevron, which was the real risk. Shot `docs/screenshots/ext-chatlist-marker.png`, code `apps/extension/src/content/chatList.ts:59-139`. Fix: when there is little room, show only the mini stamp (no label; the aria-label already carries the words), or hide the preview fragment completely. Real WhatsApp rows are still unverified (Needs human item in whatsapp-warning.md 2a).

### P2
- **QA9-P2-01 Wave banner arrives late and shifts the page.** It is rendered only after the Firestore read resolves. On a cold load it took many seconds, then pushed the check box down by about 110 px (the box is never covered, but it jumps while the user starts typing). `ScamWaveBanner.tsx` `loadReports()` has no timeout and no reserved space. Fix: a 3 s timeout, and insert the banner without moving the input (below the form, or reserve its height).
- **QA9-P2-02 Wave count wording.** "3 masked reports in the last 7 days" is shown for a forced category with real counts of 3 only by coincidence in dev; check that `BODY_CONFIG` ("config" reason, 0 reports) never prints a made-up number. Code path is correct (`scamWaveText`), only noting for the hosted run.
- **QA9-P2-03 `/under-the-hood` learned line.** Honest ("Learned check (on this device): score 0.89 · shown for information, not used for the verdict") and never says "trained on real scams". But the bare "score 0.89" has no scale or meaning for a judge. Add "0 to 1, higher looks more like a scam" and a link or line saying "trained on a public spam set plus invented examples". Shot `qa9-uth-learned-1280.png`. The three `scam_wave_*` rows show with defaults (true, 3, auto).
- **QA9-P2-04 Ask-family copy status.** The "Copied. Paste it…" status sits in a `<span role=status>` beside the button with no spacing rule on the desktop row, and after the click `window.open` pushes the user to wa.me before they can read it. Fine on phones (share sheet). Fix: show the status for 6 s and keep it visible when the tab regains focus.
- **QA9-P2-05 Ask-family stops at 160 characters mid-sentence** ("…Don't…"). Acceptable, but cut at the sentence end where possible.
- **QA9-P2-06 Extension popup wave banner (Urdu).** The two links ("see scams this week", "hide for a week") sit on one line with only a space between them. Give them a gap or stack them. Shot `ext-popup-wave-ur.png`.

### Checked and fine
| Area | Result |
|---|---|
| Ask family on `/check` | Shows on Scam and Check first only (the "Ordinary message" example: no button). Copied text for the "Family emergency" example: `…it's me [Person 1]… new number [Phone 1]… to [Account 1]…`. A rules-only run (no names list) also masked "Dear Ahmed Khan", "Sana Malik", email, CNIC, IBAN, `+92` phone and every link to `[link]` in 4 extra cases (en + Urdu text); `buildAskFamilyMessage` throws `PrivacyViolation` otherwise. No cloud call. |
| Wave on `/check` | `?wave=courier_fee` shows "Going around this week: Courier fee", correct step text, working link; focus ring 2 px on the link and on Hide; Hide removes it and survives a reload (`scamshield.scamWave.hidden=courier_fee:<week>`); never overlaps the check box (banner bottom 177 px, textarea top 225 px). Sentence case, no all-caps. |
| Privacy, web | The wave reads only masked community reports; nothing from the user's own text. Ask family builds the text on the device. No unmasked text in any request. |
| Privacy, extension | `preview-check`: offscreen runs rules, then Nano `ONLY_ON_DEVICE` only when idle; `runHybrid` and `runCloud` throw, `cloudEscalationEnabled:false`, a cloud result is mapped to rules, and the service worker returns only `{verdict, source}` (rejects anything not rules or on-device). Not counted or stored. `ask-family`: text built in the offscreen document, only masked text returned. |
| Chat-list vs open chat | Watcher is constructed in its own try/catch in `whatsapp.ts:75-85`; ignores `#main`; separate observer; a miss is a no-op plus one `console.warn`. Open-chat cards still appear (`ext-chatlist-opened.png`, `ext-card-askfamily-copied.png`). |
| Design system | No emoji, no gradients; stamp text is the only uppercase. Urdu lines in the popup and banner are not clipped. |

### Not covered
Real WhatsApp Web (chat-list selectors unverified), real Nano previews, the unpacked extension in this round, and `?lang=ur` at a true 390 px viewport.
