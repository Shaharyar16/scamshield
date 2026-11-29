# Feature: Check a message (web `/check`, text)

Tier 1. Owner: `web-builder` (+ `core-engineer` for `labels.ts`). Design: `docs/design/02-scan.html`.

## 1. User story

As a worried parent or older relative in Pakistan who just got a message like "your wallet will be BLOCKED" or "Ammi, new number, send money", I want to paste it and get a plain answer (scam, check first, or looks safe) with the exact words that gave it away and one thing to do next, so I don't send money or a code to a stranger. I also want to see that my message stayed on my laptop.

## 2. Flow and UI states

Flow:
1. User opens `/check` (from the landing CTA, nav, or landing "try it" box which pre-fills the text and starts the check).
2. Pastes or types into the message box. Presses **Check this message** (or Ctrl+Enter).
3. The page calls `checkMessage()` (stage 0, then stage 1). While running, the slip area shows which stage is running.
4. The verdict slip appears: stamp, category line, heading (= `advice`), confidence meter, numbered red flags, "What to do", actions. The message box switches to read mode with red flags underlined and numbered.
5. If `shouldEscalate()` is true, the cloud second opinion starts automatically in the background (see `second-opinion.md`); the slip shows "Getting a second opinion" and then **Read the second opinion**.
6. **Check another message** returns to an empty editable box (focus in box).

States (exact copy; sentence case):

| State | What shows |
|---|---|
| Empty | Label "The message you got", hint "Paste the text of the message". Placeholder: "Paste the message here, for example: Your parcel is held at customs…". Button **Check this message** disabled (`aria-disabled`, hint "Paste a message first"). Below: "Try an example" with ghost buttons **Account blocked** (fixture s03), **Family emergency** (s04), **Ordinary message** (n09). Right column: empty slip with "Your result will appear here." and the three-step mini legend (quick look, on this laptop, cloud only if needed). |
| Typing | Button enabled. Character counter appears after 3,500: "3,612 of 4,000 characters". |
| Too long (> 4,000) | Button disabled. Inline: "That's a long message. We can check up to 4,000 characters. Paste the part that asks for money, codes or a link." |
| Checking: stage 0 | Usually < 5 ms, no UI. |
| Checking: on-device | Skeleton slip + line "Checking on this laptop with Gemini Nano…" + green tag "On this laptop". |
| Checking: masked cloud | Skeleton slip + "Masking names and numbers, then checking with Gemini in the cloud…" + blue tag "Cloud, masked". |
| Result: scam | Red stamp "Scam", small "Very likely" (confidence ≥ 0.85) or "Likely". Slip top border red. |
| Result: suspicious | Amber stamp "Check first", small "Some warning signs". Slip top border `--amber-ink`. Primary action **Explain in detail**. |
| Result: safe (model) | Green stamp "Looks safe", small "No warning signs". Heading = advice. No red-flag list; line "We didn't find anything that looks like a scam." Actions: **Check another message** only (+ "It's a scam" text button for feedback). |
| Result: rules-only, ordinary | (`source:"rules"`, `needsModel` false) Green stamp "Looks safe", small "Quick check". Where line: "Checked instantly on this laptop. Nothing was sent." |
| Result: rules-only fallback | (`source:"rules"` but `analyzeHeuristics(text).needsModel` true — model could not run) Stamp per verdict. Banner (amber wash): "This was a quick check only." + reason line (see next rows). Warning signs listed from `SIGNAL_LABEL` (not numbered, no underlines). Button **Check with Gemini in the cloud** (when allowed). |
| On-device downloading | Top bar tag "Gemini Nano downloading". If `cloudWhileDownloading`: masked cloud path; slip banner "Gemini Nano is still downloading, so this check used Gemini in the cloud. Names and numbers were masked first." If off: rules-only fallback, reason "Gemini Nano is still downloading on this laptop." |
| On-device unavailable | Top bar tag "Gemini Nano not on this laptop". Banner: "This browser can't run Gemini Nano, so we checked in the cloud with names and numbers masked." |
| Ask before cloud | Setting on and on-device unavailable: rules-only fallback, reason "You asked us to check with you before using the cloud." Button **Check with Gemini in the cloud**, under it a disclosure **See what would be sent** showing `redact(text).masked` with placeholders as `.mask` chips. |
| Cloud disabled (RC `cloud_escalation_enabled=false`) | Rules-only fallback when on-device unavailable, reason "Cloud checks are switched off right now." **Explain in detail** hidden. |
| Offline | Detect `navigator.onLine === false`. On-device available: normal on-device result + small note "You're offline. This check ran on your laptop." Otherwise rules-only fallback, reason "You're offline, so we could only do a quick check." **Explain in detail** disabled with hint "Needs the internet". |
| Error (on-device stage) | ErrorState in slip: heading "We couldn't finish this check", body "Something went wrong on this laptop. Nothing was sent anywhere." Buttons **Try again**, **Show the quick check**. |
| Error (cloud stage) | Heading "We couldn't reach Gemini in the cloud", body "Only masked text was sent. Check your internet and try again." Buttons **Try again**, **Show the quick check**. |
| Privacy violation refused | `PrivacyViolation` caught. Heading "We stopped this check to protect your privacy", body "We couldn't hide every name and number in this message, so we didn't send it to the cloud. Nothing left your laptop." Button **Show the quick check**. |
| Feedback given | After **It's not a scam**: slip footer "Thanks for telling us. This note stays on your laptop." with **Undo**. |

**Show the quick check** = re-run `checkMessage(text, adapters, { ...opts, askBeforeCloud: true })` (returns the rules-only verdict without touching the cloud).

## 3. UI spec

Match `docs/design/02-scan.html`. Reuse (from `apps/web/src/styles/tokens.css` = base.css): `.bar`, `.nav a.on`, `.btn`, `.btn.ghost`, `.btn.sm`, `.stamp` (+ `.amber`, `.green`), `.where`, `.tag.local`, `.tag.cloud`, `mark.flag` + `sup`, `.mask`. Page-local styles from the design: `.lbl`, `.msg`, `.row`, `.prov`, `.slip`, `.kind`, `.sure`, `.meter`, `.flags`, `.do`, `.acts`, `.hint`.
Components (Phase 1): `Stamp`, `SourceTag`, `VerdictSlip`, `MessageWithFlags`, `Meter`, `EmptyState`, `ErrorState`, `Skeleton`, `Button`.

- Edit mode: `<textarea>` styled like `.msg` (18px, line-height 1.75, min-height 236px, auto-grow to 480px). Read mode: `MessageWithFlags` renders the text with each red flag's first case-insensitive occurrence wrapped in `<mark class="flag">…<sup>n</sup></mark>`; numbers follow order of appearance; the `.flags` list uses the same numbers.
- `.prov` row (3 stats): (1) `redFlags.length` (or signals count for rules-only) "warning signs found in the message"; (2) on-device/rules: "0 bytes" "sent to any server for this check"; cloud: "{n} bytes" "of masked text sent to Gemini" with **See what was sent** disclosure (n = UTF-8 length of `result.sentToCloud`); (3) latency "0.4 s" "to check, on this laptop" / "in the cloud". (The design's "41 reported this week" stat comes in Tier 2 with `/community`; do not show an invented number.)
- Where line under the box: on-device "Checked on this laptop in {s} s. Nothing was sent." / cloud "Checked in the cloud in {s} s. Names and numbers were masked first." / rules "Checked instantly on this laptop. Nothing was sent."
- Meter: width = confidence %, color = stamp color; label "Very sure" (≥ 0.85), "Fairly sure" (≥ 0.6), "Not sure" (< 0.6). `role="meter"` with `aria-valuenow`.
- Top bar end: model status tag (`useModelStatus()`): "Gemini Nano ready" (`.tag.local`), "Gemini Nano downloading" (neutral tag: `--sunk` bg, `--ink-2`), "Gemini Nano not on this laptop" (neutral).
- Hint under actions (always): "“Explain in detail” asks Gemini in the cloud. Names and numbers are masked first."
- 1280px: grid `1fr 500px`, gap 48px, padding `40px 48px 0 48px` (design uses 96px left at 1440). Content scrolls normally (design artboard's fixed height/overflow are not copied).
- 375px: single column, padding 16px, slip below the message, `.prov` becomes 3 compact rows, stamp `.big` 36px, buttons wrap full width, nav collapses to a **Menu** button.
- A11y: result region `aria-live="polite"` announces "Result: Scam, very likely. Don't open the link or share your PIN."; focus moves to the slip heading on result; underlines also have numbers (color not the only signal); stamp is real text; visible focus ring (2px ink outline, 2px offset) on all controls; textarea has a `<label>`.
- Motion: stamp lands with a 180 ms scale 1.15→1 "thump"; skeleton shimmer. Both off under `prefers-reduced-motion: reduce`.

## 4. Data and API contracts

- `checkMessage(text, adapters, opts): Promise<CheckOutput>` from `@scamshield/core`; `CheckOutput = { result: CheckResult; names: string[] }`.
- `shouldEscalate(result, opts)`; `analyzeHeuristics(text, extraKeywords)` (only to tell rules-only fallback from ordinary); `redact(text)` (ask-before-cloud preview).
- `opts: CheckOptions` built by `apps/web/src/lib/checkOptions.ts`: `escalationThreshold` ← RC `escalation_threshold` (0.6), `cloudEscalationEnabled` ← RC `cloud_escalation_enabled` (true), `extraKeywords` ← RC `scam_keywords_extra` (`[]`), `askBeforeCloud` ← `settings.askBeforeCloud || offline || (modelStatus is downloading/downloadable && !settings.cloudWhileDownloading)`. Until RC is wired (Tier 2) use the template defaults.
- `adapters` from `apps/web/src/lib/firebase.ts`, wrapped by `withStageEvents(adapters, onStage)` (`apps/web/src/lib/trackedAdapters.ts`) which emits `"on-device" | "cloud-verdict" | "second-opinion"` when `runOnDevice` / `runHybrid` / `runCloud` start. Drives loading copy and error copy (which stage failed).
- New pure module `packages/core/src/labels.ts` (shared with the extension): `CATEGORY_LABEL: Record<ScamCategory,string>` (fake_prize "Fake prize message", account_blocked "Fake “account blocked” message", family_emergency "“Family emergency” money request", courier_fee "Fake courier or customs fee", fake_job "Fake job offer", fake_payment "Fake payment proof", investment "Too-good-to-be-true investment", phishing_link "Link to a fake website", other "Warning signs found", none "Ordinary message"); `SIGNAL_LABEL: Record<string,string>` (e.g. credential_ask "Asks for a code, PIN or password."); `stampFor(verdict, confidence)` → `{ tone: "red"|"amber"|"green", big, small }`; `confidenceLabel(c)`; `placeholderLabel("[PERSON_1]")` → "Person 1"; `orderFlags(message, flags)`.
- Session state (in memory only): `CheckSessionContext` in `apps/web/src/state/checkSession.tsx`: `{ text, output?, opinion?, opinionState, error? }`. Used by `/check/explain`. Never written to URL, localStorage or sessionStorage.
- localStorage: `scamshield.settings.v1` `{ askBeforeCloud: false, cloudWhileDownloading: true, shareReports: true, largeText: false }` (read here; edited on `/privacy` in Tier 2). `scamshield.feedback.v1`: array (max 200) of `{ at: number, kind: "not_scam" | "is_scam", verdict, category, source }` — no message text.
- Tier 2 hook: `onCheckComplete(text, output)` is a no-op now; `/history` will write to IndexedDB there.

## 5. Privacy notes

- Raw text goes only to `runOnDevice` (ONLY_ON_DEVICE). If Nano is unavailable, core masks first and `runHybrid` gets the masked text; `result.sentToCloud` is exactly that masked text.
- The UI must never claim "Nothing was sent" unless `result.source !== "cloud"` and `result.sentToCloud === undefined`.
- The "See what was sent" disclosure renders `result.sentToCloud` verbatim (placeholders styled as chips). Known gap: in the no-Nano path names cannot be detected before the call, so a person's name may appear in it unmasked — the disclosure must show it honestly (see report to orchestrator).
- Nothing about the message is stored except the in-memory session. Feedback stores verdict metadata only.

## 6. Acceptance criteria

1. [ ] Pasting s03 with Nano available gives a red "Scam" stamp, ≥ 1 numbered underline whose number matches the list, a green "Checked on this laptop" where line, and "0 bytes".
2. [ ] n01 returns instantly with "Looks safe / Quick check" and no adapter call.
3. [ ] With Nano unavailable, s04 shows the blue tag, the masked-cloud loading copy, and a byte count equal to `sentToCloud` length; the disclosure text equals `sentToCloud`.
4. [ ] With ask-before-cloud on and Nano unavailable, no network request to the Gemini endpoint is made until **Check with Gemini in the cloud** is pressed.
5. [ ] Offline + Nano unavailable produces the rules-only fallback with the offline reason; no crash.
6. [ ] A thrown `PrivacyViolation` shows the privacy-refused state; **Show the quick check** returns a rules result.
7. [ ] Every state in the table above is reachable (dev toggle `?state=` in dev builds only) and screenshotted to `docs/screenshots/check-<state>.png` at 1280 and 375.
8. [ ] Keyboard only: paste, Ctrl+Enter, tab through flags/actions; focus is always visible; screen reader announces the result.
9. [ ] No emoji, no all-caps outside stamps, no "→" on buttons; copy matches this spec.

## 7. Test cases

- Unit (core `labels.test.ts`): `stampFor("scam",0.9)` → red/"Very likely"; `orderFlags(s03, flags)` orders by index; `placeholderLabel("[ACCOUNT_2]")` → "Account 2"; every `ScamCategory` has a label.
- Component (Vitest + Testing Library, mocked adapters): s03 on-device → 3 marks with sup 1..3; flags whose quote is not in the text are absent; n09 → safe slip with no list; u02 → amber "Check first".
- Component: adapters where `isOnDeviceAvailable` = false, `runHybrid` returns scam → blue tag, "bytes … masked" stat.
- **Privacy (component):** spy adapters; run s04, s05, s12, s13, s15 with Nano unavailable; assert no `runHybrid`/`runCloud` prompt contains any digit-bearing `pii` string from the fixture, and that the rendered disclosure equals `result.sentToCloud`.
- **Privacy (component):** ask-before-cloud on → `runHybrid` never called before the button press.
- E2E/manual (DevTools MCP, Nano ready): check s01, open Network panel, confirm no request to `firebasevertexai.googleapis.com`/`generativelanguage` during the check.
- Manual: Roman Urdu s02, s05, s14 produce scam verdicts; record results in PROGRESS.md.

## 8. Status

**Built (2026-11-29, web-builder). Not committed by the builder.**

Done:
- `/check` per this spec and 02-scan: edit mode (textarea, Ctrl+Enter, counter after 3,500, too-long state), "Try an example" (BISP prize s01, Account blocked s03, Family emergency s04, Courier fee s06, an ordinary dinner message), read mode with numbered underlines matching the slip list, where line, `.prov` stats (honest bytes from `sentToCloud` + "See what was sent"), feedback with Undo (metadata only in `scamshield.feedback.v1`).
- Instant stage-0 **quick look** slip (mini stamp + "Quick look, no AI" tag + plain signal list) while the model runs; pending line with elapsed seconds ("Reading it on this laptop with Gemini Nano… 12 s" / masked-cloud copy), a slow-start note, and **Stop waiting and keep the quick look** (the late model answer is ignored). The final stamp lands once (reduced-motion aware); focus moves to the slip heading; a polite live region announces the result.
- Rules-only results explained by `reason` + context (offline, still downloading, ask first, cloud switched off); **Check with Gemini in the cloud** opens a confirmation dialog that shows the exact masked text, then re-runs with `userConfirmed`. Model errors (on-device vs cloud copy), PrivacyViolation, generic error, each with **Show the quick check**.
- Automatic escalation (`shouldEscalate`) starts the second opinion in the background; the slip shows "Getting a second opinion… N s" (copy matches the trigger: low confidence vs language) and then **Read the second opinion**.
- Warm-up: one `runOnDevice(warmupPrompt)` on first textarea focus per page load, only when Nano is available.
- State: `src/lib/checkSession.ts` (store, stale-id guard, one in-flight opinion per check) + `hooks/useCheckSession.ts`; options from `lib/checkOptions.ts` (config defaults in `lib/config.ts`, settings in `lib/settings.ts`); `lib/trackedAdapters.ts` records stage + SDK mode + inferenceSource; `lib/checkLog.ts` keeps a masked-only log for Under the hood.
- Verified: unit tests (`checkSession.test.ts`, 12 cases incl. no PII in hybrid/cloud prompts or the log, ask-first makes no call until confirmed, escalation not duplicated); real masked cloud path in a DevTools tab (Nano reports unavailable there; request bodies contain `[PERSON_1]`/`[PHONE_1]`/`[ACCOUNT_1]` and none of the s04 values); real on-device path in a normal tab via CDP (BISP prize → Scam 15–19 s, `ONLY_ON_DEVICE`/`on_device`, 0 bytes; ordinary dinner message → Looks safe 9 s).
- Screenshots: `check-empty`, `check-quicklook`, `check-checking-ondevice`, `check-result-scam`, `check-result-safe`, `check-result-cloud`, `check-error`, `check-privacy`, `check-ask-confirm`, `check-mobile-390`.

Deviations (decided by the orchestrator): the current check is kept in **sessionStorage** (`scamshield.session.v1`, this tab only, replaced by the next check, cleared by "Check another message") so a refresh keeps it; router state carries only `{ checkId }`. Ask-before-cloud uses a confirmation dialog for **Explain in detail** too. `labels.ts` lives in `apps/web/src/lib/verdictLabels.ts` until core exports it. Dev-only `?simulate=device-error|cloud-error|busy|privacy|slow` (stripped from production) replaces the `?state=` toggle.

Remaining: Report this scam (report flow, Tier 2: hidden), Check a screenshot (Tier 2: hidden), History hook (`onCheckComplete`), Remote Config values (Tier 2 replaces `getConfig()`), component tests with Testing Library (not installed), 375px screenshots of every state (390 done for the result).

Known issues: rules-only results show no "how sure" meter (heuristic scores are rough). Nano occasionally fails an `ONLY_ON_DEVICE` call right after another prompt; core then retries with masked text on PREFER_ON_DEVICE (still ran on device in testing) and the latency roughly doubles.
- Visual QA 2026-11-29: the "The message you got" `<label for>` is only rendered while the textarea exists (after a check it is a plain span), which fixes Chrome's "Incorrect use of <label for=FORM_ELEMENT>" issue; right padding 48px applies only ≥ 1361px (it squeezed the phone layout); offline before the first check (Firebase chunk not loaded) now gives the quick look with "You're offline, so we could only do a quick check." instead of a generic error. Known gap: quick-look (rules) results list warning signs as bullets with no underlines because core heuristics give no quotes.
- QA round 2 (2026-11-29): rules-only "safe" that no model read (reason ≠ ordinary, or quick look kept) shows a neutral "Not checked yet" slip (no stamp, "Check with Gemini in the cloud (masked)" as the main button) and is not saved to history; the pending quick look never shows a green stamp. Quick-look headline = the category's next step (no second "What to do"; a details request with no link gets the generic step). Rules red flags (core 21c2c92 quotes) are underlined and numbered like model flags; signs without a quote follow unnumbered; the stat counts both. Ask-first copy: "We check with you before using the cloud, so Gemini hasn't read this yet. Change this in Privacy." (dialog: "We check with you before using the cloud (change this in Privacy)"). Curly apostrophes in slip text. Explain after an approved cloud check skips the second dialog for the identical masked text. A confirmed cloud re-check replaces the quick-look history row. "Report a scam" (`?report=1`) opens an empty box. Empty-state steps are honest without Nano. Hint after the opinion: "The second opinion came from Gemini in the cloud, masked." Route skeleton is a screen tall (CLS). `LanguageModel.availability()` is asked once when "unavailable" (it logs a warning each call). New `model_timeout` reason handled ("Gemini Nano took too long…", can ask the cloud).
- QA round 3 (2026-11-29): every scam and Check-first slip is headed by the hand-written `NEXT_STEP_BY_CATEGORY` line (`headlineFor()` in `lib/verdictLabels.ts`; generic step for a details request with no link), with no second "What to do" box, so there is one next step per verdict on every path. "Report this message" on Check-first results. "Check another message" scrolls to the top. The ask dialog starts focus on "Send the masked copy". On phones the text button in the result is full width and centred.
- QA round 4 (2026-11-29):
  - "Quick check" everywhere in the UI (the stamp, the tag and the empty steps).
  - The meter on a Check-first result reads "Not sure, check first", never "Very sure".
  - At 1280 the result actions fit on one row.
  - Heading focus rings removed (they overrode the global rule).
  - `low_risk_link` gets no label and isn't counted.
- Privacy audit M1 (2026-11-29): words the user hides ("Hide it" in the cloud dialog) now become names for the rest of the check. `startCheck` merges them into `output.names` (`withNames()` in `lib/checkSession.ts`), and `startOpinion` does the same for words hidden at that step. So the check log preview, the local history row, the history update after a second opinion, the family alert snippet and the report sheet all mask them, not only the cloud prompt. The report sheet starts with `session.hidden` already hidden. The check log sanitiser (L2) also hides any names the caller passes in (never stored); its comment now says it is a safety net. Screenshot findings (L4) are masked with `maskFindingText()` (maskText, then any word that still looks like a name) before history keeps them. Screenshot results never go to Firestore, the family alert or the cloud. `__resetForTests()` clears `completedIds`.
- QA round 6 (2026-11-29):
  - P1-03: the pending box is no longer a live region and its seconds are `aria-hidden`. The page's single status line says "Quick check: Scam. 4 warning signs. Still checking on this laptop." once, then "Result: Scam, very likely." Focus moves to the result heading, so nothing is read twice. Errors are announced by their own alert.
  - P1-04: starting a check, or a failed check, moves focus to the result side's heading (quick slip h2, result h2 or error title), never `<body>`.
  - P1-05: the textarea and the checked message have `dir="auto"`, plus `lang="ur"` when the text is mostly Arabic script (`lib/textDirection.ts`).
  - e2e: `e2e/live-regions.spec.ts`.
