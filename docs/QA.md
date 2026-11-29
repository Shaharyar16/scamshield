# QA findings

Independent review by the qa-reviewer agent. Each round is dated. Priorities:
**P0** = broken, privacy, or a hackathon requirement (blocks the demo). **P1** = visible to judges: quality, accessibility failures, design mismatches. **P2** = polish.
Owners: `web-check-side` (/check, /check/explain, report sheet, screenshot check), `web-pages` (landing, history, community, privacy, under-the-hood, practice, family, shell), `extension`, `core`, `docs`.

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
