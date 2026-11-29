# QA round 2: web app (hosted)

Independent review by the qa-reviewer agent, 2026-11-29 (about 06:40 to 07:05 PKT).

**Target.** Production https://scamshield-drgth.web.app (bundle `index-DA4ITiQ_.js`). I tested it as a judge would on a first visit: a fresh isolated browser context (`qa2web`) in Chrome DevTools MCP, at 1440x900 (DPR 1) and 390x844 (DPR 2, mobile + touch). MCP tabs report Gemini Nano as unavailable, so every model path I tested was the **no-Nano path**: quick look first, then ask-before-cloud, then a masked cloud verdict. Most judges will hit the same path on their first visit.

**Build note.** Commit `21c2c92` ("stage-0 matches with verbatim quotes; rules-only verdicts carry numbered red flags") landed at 06:39 PKT and is **not deployed** on the hosted build I tested. On the hosted build, quick-look results still have no underlines. See QA2W-P1-03 for an integration risk once it ships.

**Cloud budget used: 3 of the 4 allowed real calls.** All three returned 200 from `gemini-3.5-flash-lite`:
- reqid 109: masked verdict, `PREFER_ON_DEVICE`, `x-goog-api-client … hybrid`.
- reqid 113: second opinion (Explain in detail), `ONLY_IN_CLOUD`.
- reqid 536: the Under the hood sample "Run a family emergency and explain it".

I did not confirm a report write.

Screenshots are in `docs/screenshots/qa2/web/` (prefix `qa2w-`).

Owners: `web-check-side` (/check, /check/explain, report sheet, screenshot check), `web-pages` (landing, history, community, privacy, under-the-hood, practice, family, shell), `core`.

---

## Summary

- **P0: none.**
  - Privacy held on every cloud request. The request bodies contained only placeholders.
  - Ask-before-cloud stopped every call until I confirmed.
  - App Check (reCAPTCHA Enterprise) was on every AI Logic request.
  - No CSP violations and no console errors.
- **P1: 6 items.** Most are on the quick-look result, which is the first thing a no-Nano judge sees: a green "Looks safe" on messages no AI read, a generic headline, untrue "You asked us" copy and no underlines. The others are one layout overflow, the screenshot-check dead end, and one wrong red-flag reason on a built-in example.
- **P2: 20 items** of polish.

---

## Privacy verification (network)

| Call | Visible text (raw) | Request body (what Gemini saw) | Result |
|---|---|---|---|
| reqid 109, verdict, `PREFER_ON_DEVICE` (hybrid SDK, cloud fallback) | "…Easypaisa to 0312 0000839. Ask for Qudsia Tirmazi at the front desk…" | "…Easypaisa to [PHONE_1]. Ask for [PERSON_1] at the front desk…" | Clean: 0 matches for Qudsia, Tirmazi, 0312, 0000839 |
| reqid 113, second opinion, `ONLY_IN_CLOUD` | same | same placeholders | Clean |
| reqid 536, UTH sample (s04 Bilal) | "Ammi, it's me Bilal … 0321 0000917 … 0110 0000 4455" | "Ammi, it's me [PERSON_1] … [PHONE_1] … [ACCOUNT_1]" | Clean |

- **Name detection on the masked path has clearly improved since round 1.** On the hosted build, the ask dialog masked every name in this probe: "Salam, this is Officer Tariq Jameel … contact Jibran Malik. My mother's name is Shamim Akhtar. Regards, Zorawar". It became "Officer Person 2 … contact Person 3 … name is Person 1 … Regards, Person 4" (`qa2w-check-ask-dialog-1440.png`). Because every name was caught, I could not trigger the residual-name warning on the hosted build.
- **Ask-before-cloud gate.** It is ON by default. The quick look, "See what would be sent", and the dialog itself made **zero** `generateContent` requests until I pressed **Send the masked copy**. The dialog shows exactly the masked text, and Escape returns focus to the trigger.
- **Answers are unmasked locally.** The explain footer reads "1 name and 1 phone number were swapped back in on your laptop", and the left box highlights the real values.
- **"Report it" rows are plain text**, not links: "Report the number to PTA" and "Complain to FIA's cybercrime wing". These come from the prompt's own generic examples, not invented facts.
- **Report sheet.** "Hide it" re-masks a typed word in the preview. I did not confirm a write.

---

## P0: blocks the demo

None found.

---

## P1: visible to judges

- [x] **QA2W-P1-01: A green "LOOKS SAFE" stamp appears on messages no AI has read** (core, web-check-side)
  - **What:** On the no-Nano path, ask-before-cloud stops the model, so any message without rule hits gets a large green **LOOKS SAFE** stamp, "Ordinary message", and the h2 "No obvious warning signs." I tested this with "Hi, I saw your ad for the sofa. Can you send me your bank details so I can pay the advance today?", a classic phishing opener. Only a small note says it was a quick check. For the audience (worried parents), a green safe stamp on an unchecked message is the most harmful thing the product can show. CLAUDE.md says stage 0 should return safe only for *clearly ordinary* chat.
  - **Evidence:** `docs/screenshots/qa2/web/qa2w-check-bankdetails-looks-safe-1440.png`, `apps/web/src/pages/CheckPage.tsx:584-586`, `packages/core/src/router.ts` `rulesOnlyVerdict()`.
  - **Fix:**
    - When the rules find nothing but the message is *not* in the "clearly ordinary" class (for example, it mentions bank, details, pay, account or advance), don't stamp. Show a neutral "Not checked yet" slip with the h2 "We haven't checked this with Gemini yet" and the primary button "Check with Gemini in the cloud (masked)".
    - Keep the green stamp for the stage-0 "ordinary" result only (the dinner example).
    - Optionally add a `bank_details` / `send your details` signal to `heuristics.ts`.
- [x] **QA2W-P1-02: The quick-look scam result has a generic headline, two next steps and untrue copy** (core, web-check-side)
  - **What:** Every quick-look scam has the same h2, "Be careful: don't share codes or send money until you've checked another way." This was true for BISP prize, Account blocked, Courier fee, Family emergency and the officer message alike.
    - Right under it, "What to do" gives a different, category-specific step (family emergency: "Call them on the number you already have…"). That breaks "one plain next step", and QA1-P1-08 comes back on this path.
    - The h2 uses straight apostrophes (don't, you've) while the rest of the UI uses curly ones.
    - The amber notice says "You asked us to check with you before using the cloud." A first-time judge never asked; the setting is a default. The same line appears in the ask dialog and on /check/explain.
  - **Evidence:**
    - Screenshots: `qa2w-check-quicklook-1440.png`, `qa2w-check-report-entry-1440.png` and `qa2w-check-largetext-390.png`.
    - `packages/core/src/router.ts:314` (advice string).
    - "You asked us…" copy: `apps/web/src/lib/checkOptions.ts:66`, `CheckPage.tsx:387`, `ExplainPage.tsx:245`.
  - **Fix:**
    - For rules-only results, use the category's next step from `NEXT_STEP_BY_CATEGORY` as the h2 and drop the "What to do" box. Or keep a short h2 per category, such as "Don't send the code or your CNIC." for a fake prize.
    - Change the notice to "We check with you before using the cloud. Gemini hasn't read this yet." (and the same in the dialog and on the explain page).
    - Use curly apostrophes.
- [x] **QA2W-P1-03: Quick-look results don't underline or number red flags, and the pending core fix will produce mismatched numbers** (web-check-side, core)
  - **What:** The design rule says red flags are underlined in the message and numbered. On the hosted build, quick-look results show plain bullets and an unmarked message (`qa2w-check-quicklook-1440.png`). This is the first result every no-Nano judge sees.
    - Commit `21c2c92` (not deployed) makes `rulesOnlyVerdict()` return `redFlags` with exact quotes. `MessageWithFlags` will then underline and number them 1..n (`CheckPage.tsx:238`).
    - The slip, though, still lists `signalLabels(result.signals)` as **unnumbered bullets** (`CheckPage.tsx:584-586`), and the stat counts signals (`:746`). After the deploy, the message will show sup numbers that match no list. The counts can also differ: signals without a quote, such as `money_to_number`, have no underline.
  - **Fix:**
    - When `source === "rules"`, render the slip list from `result.redFlags` (numbered, same order as the underlines), and count `redFlags.length`.
    - Show signal-only items (no quote) after them without numbers.
    - Redeploy and re-shoot `check-quicklook`.
- [x] **QA2W-P1-04: Spot the scam: the "From the practice set" tag overflows the slip on safe answers** (web-pages)
  - **What:** With the wide two-word LOOKS SAFE stamp, the neutral tag ends at x=1347 while the slip's border is at 1328, so it hangs about 19px outside the card. The first practice message on desktop was a safe one, so a judge sees this on the first answer. Scam answers fit.
  - **Evidence:** `docs/screenshots/qa2/web/qa2w-practice-feedback-1440.png`. Measured: tag `.tag.neutral` right edge 1347, `.slip-top` inner right edge 1296.
  - **Fix:** Let `.slip-top` wrap (`flex-wrap:wrap; gap:8px 12px`), or put the origin tag on its own line under the stamp. Also add `min-width:0` to the stamp column.
  - **Fixed (web-pages):** `.pr-slip .slip-top` wraps (`flex-wrap:wrap; gap:0.5rem 0.75rem`, children `min-width:0`), so the origin tag drops under the wide LOOKS SAFE stamp instead of overflowing. Measured on the dev build: 1440, tag right edge 1045 vs slip right edge 1329; 390, 179 vs 374. Scam answers keep the tag beside the stamp. Screenshots: `docs/screenshots/practice-feedback-safe-1440.png`, `practice-feedback-safe-390.png`.
- [x] **QA2W-P1-05: Screenshot check is a dead end without Gemini Nano** (web-check-side)
  - **What:** /check?mode=screenshot says "It's checked on this laptop and never uploaded." Only after a judge uploads an image does it say "This laptop can't check screenshots privately".
    - The fallback itself is honest and well written: "Type it instead", plus "Do this instead: open your own wallet…".
    - But judges without Nano (most of them) never see the design-06 result: pins on the image, the amber "Check first / Looks edited" stamp, and the numbered findings. That is a Tier 2 feature with a full design behind it, and it is invisible on the hosted demo.
  - **Evidence:** `qa2w-screenshot-empty-1440.png`, `qa2w-screenshot-nonano-1440.png`.
  - **Fix:**
    - Before upload, when Nano is unavailable, say so in the drop zone ("This browser can't run Gemini Nano, so screenshots can't be checked here").
    - Add **See an example result**: a recorded on-device result for `docs/screenshots/fixtures/fake-payment.png`, labelled "Example, checked earlier on a laptop with Gemini Nano", like the family example dashboard.
- [ ] **QA2W-P1-06: The "Courier fee" example lists a warning sign that isn't in the message** (core)
  - **What:** The built-in Courier fee example ("Pay Rs 1,450 within 24 hours … Pay here: tcs-delivery-pk.online/pay") lists **"Asks you to send money to a number."** The message has no phone or account number. The cause is that `money_to_number` matches `\d{3,}` inside the amount "1,450". It sits on a demo button judges will click, and a wrong reason undermines trust in the right verdict. The same rule fired on the "Officer" probe, which did have a number, so the signal itself is useful.
  - **Evidence:** the result slip text from the hosted run, and `packages/core/src/heuristics.ts:49`.
  - **Fix:**
    - In `money_to_number`, require a phone- or account-shaped run (for example `\b0\d{2,3}[\s-]?\d{6,8}\b|\+92…|\d{10,}`) or "this number/account", and exclude amounts preceded by `Rs`/`PKR` or containing a thousands comma.
    - Add the courier fixture (s06) as a negative test for this signal.

---

## P2: polish

1. **QA2W-P2-01** (web-check-side): **Approving the same masked text twice.** *Fixed (web), 2026-11-29.* After the user approves the masked verdict, **Explain in detail** opens the same confirmation again for the identical masked text (`qa2w-explain-ask-1440.png`). Fix: remember approval per masked text for the session; skip the dialog or show "You approved this text a moment ago."
2. **QA2W-P2-02** (web-check-side): **Stale hint after the button changes.** *Fixed (web), 2026-11-29.* Once the second opinion exists, the button reads **Read the second opinion**, but the hint below still says "'Explain in detail' asks Gemini in the cloud…" (`qa2w-check-result-cloud-390.jpeg`). Fix: hide the hint when the opinion exists, or change it to "The second opinion came from Gemini in the cloud, masked."
3. **QA2W-P2-03** (web-check-side): **The explain heading speaks in the past tense before anything is sent.** *Fixed (web), 2026-11-29.* /check/explain keeps the h1 "What we sent for a second opinion" and "Your laptop masked … before asking Gemini" while it is still asking for confirmation (`qa2w-explain-ask-1440.png`). Fix: use "What we'd send for a second opinion" until it is sent.
4. **QA2W-P2-04** (web-pages): **One check makes two history rows.** *Fixed (web), 2026-11-29.* One check created two rows: a "Quick look" row at 06:41 and a "Cloud, masked" row for the same message (`qa2w-history-1440.png`). Fix: update the existing history row when the user approves the cloud check.
   - **Cause is in the check flow, not lib/history (web-check-side).** "Check with Gemini in the cloud" calls `startCheck(text, { userConfirmed: true })` (`apps/web/src/lib/checkSession.ts:158`). That starts a new session id without a `historyId`, so `persistHistory` (`:240-256`) saves a second record. `saveCheck` already upserts when the entry has an `id`. Suggested fix: in `startCheck`, carry the previous `historyId` when `session?.text === text` (for example `replaceHistoryId`). In `persistHistory`, pass it through `saveHistory(text, out, replaceId)`. In `hooks/useCheckSession.ts`, call `saveCheck({ ...toHistoryRecord(...), ...(replaceId ? { id: replaceId } : {}) })`.
5. **QA2W-P2-05** (web-pages): **Under the hood shows two different byte counts.** *Fixed (web), 2026-11-29.* The /check stat says "202 bytes of masked text sent to Gemini", while Under the hood says "1.5 KB, masked" for the same call. Both are true (message only vs the whole prompt), but judges will compare them. Fix: label them "202 bytes of your message (1.5 KB prompt)" in UTH, or show the message bytes in both places.
6. **QA2W-P2-06** (web-pages): **The session counter undercounts cloud calls.** *Fixed (web), 2026-11-29.* UTH "This session" says "1 in the cloud, masked" after 3 cloud calls; it counts final sources, not calls. Fix: add "3 cloud requests (2 second opinions)", or count the second-opinion rows.
7. **QA2W-P2-07** (web-pages): **The status cards stretch to the tallest one.** *Fixed (web), 2026-11-29.* At 1440, the Gemini Nano, App Check and This session cards stretch to the height of the Remote Config card, which leaves large empty boxes (`qa2w-under-the-hood-1440.png`). Fix: `align-items:start` on the card grid, or put Remote Config on its own full-width row.
8. **QA2W-P2-08** (web-pages): **The samples don't show the hybrid path without Nano.** *Fixed (web), 2026-11-29.*
   - **Run a scam message** gives only a quick look, so the samples never show a cloud *verdict*.
   - **Run a family emergency and explain it** sends to the cloud without the ask dialog, even with "Ask me before…" on. The text is invented and the button has a cloud icon, so this is acceptable, but inconsistent.
   - Fix: on the no-Nano path, make the scam sample offer **Send the masked copy**, and say on the family button "(sends a masked, invented message)".
9. **QA2W-P2-09** (web-check-side): **The empty /check state contradicts the Nano status chip.** *Fixed (web), 2026-11-29.* Step 2 says "Gemini Nano reads the whole message. Nothing is sent." while the top chip says "Gemini Nano not on this laptop" (`qa2w-check-empty-1440.png`). Fix: when it is unavailable, say "On this browser, we'll ask before sending a masked copy to Gemini."
10. **QA2W-P2-10** (web-check-side): **"Report a scam" lands on the old result.** *Fixed (web), 2026-11-29.* /community **Report a scam** goes to `/check?report=1`, but if the tab already has a check session it shows that old result, with no paste box and no report prompt (`qa2w-check-report-entry-1440.png`). Fix: with `report=1`, open edit mode (clear the view, not the stored session), or open the report sheet for the current check.
11. **QA2W-P2-11** (web-pages): **The footer makes an absolute claim.** *Fixed (web), 2026-11-29.* On every page it says "Only masked text is ever sent to Gemini in the cloud, and only when a second opinion is needed." On the no-Nano path, the *first verdict* also goes to the cloud. Fix: "Only masked text is ever sent to Gemini in the cloud, and only when it's needed."
12. **QA2W-P2-12** (web-pages): **The extension button has two names.** *Fixed (web), 2026-11-29.* The top bar says "Get the extension" (filled) on / and "Install the extension" (ghost) everywhere else. Fix: pick one label.
13. **QA2W-P2-13** (web-pages): **"6-digit" breaks at the hyphen.** *Fixed (web), 2026-11-29.* In the landing example bubble, "6-" ends one line and "digit" starts the next (`qa2w-landing-1440.png`). Fix: use a non-breaking hyphen (U+2011) in the sample text.
14. **QA2W-P2-14** (web-check-side): **"It's not a scam" sits alone on a second row.** In quick-look slips at 1440, this text button wraps onto its own row under the two buttons. Fix: give the actions row `gap` + `flex-wrap`, with the text button aligned to the start, or shorten the primary label.
15. **QA2W-P2-15** (web-check-side): **"Hide it" always labels the hidden word as a person.** *Open: needs a neutral placeholder kind in core masking (e.g. `[HIDDEN_n]`).* In the report sheet, any hidden word becomes "Person N" (I hid "nephew"). Fix: use a neutral "Hidden 1" chip for user-hidden words.
16. **QA2W-P2-16** (web-pages): **History filters fill the first mobile screen.** At 390 the filter groups fill the whole first screen before any row (`qa2w-history-390.png`). Fix: collapse the filters behind a "Filter" button below 640px.
   - **Fixed (web-pages):** below 640px, search comes first, then one "Show filters" button (`aria-expanded`/`aria-controls`; it reads "Show filters (1 on)" when a chip filter is active), and the chip groups unfold under it. The 1440 layout is unchanged. The first row now starts at y=399 at 390. Screenshots: `history-mobile-390.png`, `history-mobile-filters-390.png`.
17. **QA2W-P2-17** (web-check-side, web-pages): **The focus outline on headings looks heavy.** *Fixed (web), 2026-11-29.* Programmatic focus on the verdict or answer h2 shows a 2px ink box tight around the heading after keyboard activation (`qa2w-explain-result-1440.png`). It is fine for accessibility but looks heavy. Fix: `h2[tabindex="-1"]:focus-visible{outline-offset:4px; border-radius:4px}`, or a left bar instead of a box.
   - **Fixed for web-pages:** history and family headings and notes that take focus programmatically get `outline-offset:4px; border-radius:0.25rem`. Practice headings already show no ring (the live region announces the change). The /check and /check/explain headings belong to web-check-side.
18. **QA2W-P2-18** (web-check-side): **Repeated console warning.** *Fixed (web), 2026-11-29.* "Unable to create a text session because the service is not running." is logged 5 to 7 times per session on a no-Nano browser. Fix: don't call `LanguageModel.create()` (warm-up or probe) unless `availability()` is `available`.
19. **QA2W-P2-19** (web-check-side, web-pages): **Layout shift on mobile /check.** *Fixed (web), 2026-11-29.* Lighthouse mobile CLS on /check is **0.413** (poor).
    - The trace shows the culprit is `FOOTER.site-foot` (0.387). It jumps when the lazy route replaces the Suspense skeleton about 5.3 s into load (4x CPU, Slow 4G).
    - The Bitter 700 font swap adds a further 0.016.
    - Desktop is 0.08.
    - Fix: give the route skeleton a `min-height` close to the real page (`min-height: calc(100vh - 68px)` on `main`), and preload `bitter-latin-700-normal-*.woff2`.
20. **QA2W-P2-20** (web-pages): **"Nobody can see who reported it" overstates the anonymity.** *Fixed (web), 2026-11-29.* It appears on the report sheet, on /community and on /privacy. Reports store an anonymous `uid` that is publicly readable (accepted in QA1-P2-23). Fix: "Your name and number are never included" (drop "Nobody can see who reported it"), or move the uid off the public doc as planned.
   - **Fixed on /community (web-pages):** the aside now says "…on your laptop first. Your own name and number are never included." The other two copies belong to other owners: `apps/web/src/components/ReportSheet.tsx:20` (web-check-side) and `apps/web/src/pages/PrivacyPage.tsx:83` (privacy owner), plus the extension card `apps/extension/src/content/card.ts:263`.

---

## Lighthouse (hosted, DevTools MCP `lighthouse_audit`)

This Lighthouse tool doesn't score Performance, so I recorded performance with a DevTools trace instead.

| Page | Device | Accessibility | Best practices | SEO | Notes |
|---|---|---|---|---|---|
| / | desktop | 100 | 100 | 100 | Only failure: `ard-schema` (agentic browsing, not relevant) |
| / | mobile | 100 | 100 | 100 | same |
| /check | desktop | 100 | 100 | 100 | CLS 0.08 |
| /check | mobile | 100 | 100 | 100 | **CLS 0.413** (QA2W-P2-19) |

Performance traces (390 mobile, 4x CPU, Slow 4G, cold cache):
- **/**: CLS 0.00. The only insight was render-blocking CSS.
- **/check**: LCP 5.43 s (TTFB 565 ms, **render delay 4.86 s**; the LCP element is the restored verdict h2), CLS 0.40, plus DOM-size and forced-reflow insights.
- **Top fix:** cut the JS on the critical path for /check. Route-split the slip/explain code, and preload the route chunk from `index.html`.

Reports: run in the session scratchpad; the JSON was not committed.

---

## Accessibility pass

- **Keyboard-only on /check and /check/explain.** Every interactive element has a visible 2px ink `:focus-visible` outline: skip link, nav, More, Install, example buttons, the result actions, `See what was sent` (summary) and `See every step`.
  - Ctrl+Enter submits.
  - Focus moves to the verdict h2 after a check and to the answer h2 on /check/explain.
  - Dialogs trap focus, start on the primary action, and Escape returns focus to the trigger.
  - The mobile menu: Escape closes it and returns focus to **Menu**.
- **Live regions.** They announce "Result: Scam, quick look. …" and "New check: Scam, quick look only, under 0.1 s." on UTH.
- **Contrast (computed).** All AA:

  | Pair | Ratio |
  |---|---|
  | `--ink-3 #5D6973` on paper | 4.94 |
  | `--ink-3` on sunk | 4.54 |
  | Cloud on cloud-wash (the `.tag-lat` opacity is now 1) | 4.56 |
  | Green on green-wash | 4.57 |
  | Red on red-wash | 5.17 |
  | Amber notice text #5E4700 on its wash | 8.01 |

  `--amber-ink` (2.22) appears only on stamps and fills, with text alongside.
- **Reduced motion.** With `prefers-reduced-motion: reduce`, the stamp and every element have no animation or transition (polled 5 times over 750 ms while a result landed).
- **Large text** (/privacy toggle, also **Larger text** in the mobile menu). It scales /check at 390 with no horizontal overflow, and the "Saved" confirmation shows.
- **No horizontal scroll at 390** on /, /check, /check/explain, /history, /community, /under-the-hood and /practice (measured `scrollWidth` = 390).

## Copy rules

- No emoji, no "→" on buttons, and no all-caps outside stamps in the rendered pages or in `apps/web/src`. "→" appears only in code comments.
- **Every verdict shows where it was checked**: "Quick check, no AI · under 0.1 s", "Cloud, masked · 3.7 s", "Second opinion from Gemini · Answered in 2.4 s", the history tags, and the UTH "Where it ran" column.
- **No invented helplines or statistics.** The community board says "Includes 52 example reports added by the ScamShield team".
- **Exceptions:** "one plain next step" on quick-look results (QA2W-P1-02), "You asked us" (QA2W-P1-02), and the footer's absolute claim (QA2W-P2-11).

## Console and network

- **Console:** only the Prompt API warning (QA2W-P2-18). No errors and no CSP violations on /, /check (text and screenshot), /check/explain, /history, /community (Firestore), /privacy, /under-the-hood (Remote Config realtime), /practice, /family, /family?example=1 or the 404 page.
- **Security headers** are present: CSP, nosniff, Referrer-Policy, Permissions-Policy and `COOP: same-origin-allow-popups`.
- **`/robots.txt`** is served as `text/plain`.
- **The extension zip link** (`releases/latest/download/scamshield-extension.zip`) resolves with a 200.

---

## Round-1 web items: status on the hosted build

| Round-1 item | Status | Evidence |
|---|---|---|
| QA1-P0-01 names reach the cloud unmasked | **Fixed (web + core)** | Ask-first is on by default. No request before consent. All probe names (Tariq Jameel, Jibran Malik, Shamim Akhtar, Zorawar, Qudsia Tirmazi) are masked in the dialog and in request bodies 109/113/536. The residual-name warning could not be triggered because detection caught every name |
| QA1-P0-02 judges can't get the extension | **Fixed (web part)** | Landing `#install` has 3 steps plus **Download the extension** linking to the GitHub latest zip (HTTP 200) |
| QA1-P0-03 README | Not in scope here | Web-only review |
| QA1-P0-04 quota takes the second opinion down | **Partly verified** | No 429 occurred, so the daily-limit copy was not exercised. Caching per masked text is still open; see QA2W-P2-01 for the related double-approval |
| QA1-P1-05 UTH shows failed calls as success | Not re-tested | No failure occurred. The success rows are correct (`qa2w-under-the-hood-row-1440.png`) |
| QA1-P1-06 mobile slip first | **Fixed** | `qa2w-check-result-cloud-390.jpeg` |
| QA1-P1-07 stamp size | **Fixed** (36px), with a side effect | The wide LOOKS SAFE stamp causes QA2W-P1-04 on /practice |
| QA1-P1-08 two next steps | **Fixed for model results; open on quick look** | QA2W-P1-02 |
| QA1-P1-09 contrast | **Fixed** | Lighthouse a11y 100; ratios above |
| QA1-P1-10 nav to UTH, Practice, Family | **Fixed** | "More" menu, mobile menu, and "See every step of this check" |
| QA1-P1-11 family dashboard behind sign-in | **Fixed** | `/family?example=1` (`qa2w-family-example-1440.png`) |
| QA1-AXE-01 `.tag-lat` contrast | **Fixed** | Opacity 1, 4.56:1 |
| QA1-AXE-02/03 history contrast and row names | **Looks fixed** | Visual check only; I did not re-run axe |
| QA1-P2-14 chip gap before punctuation | **Fixed** | Measured 0px between the chip edge and "."; the visible space is the chip's own padding |
| QA1-P2-15 UTH code wrapping | **Fixed** | Model names stay on one line |
| QA1-P2-16 history subtitle and chips | **Fixed** | One subtitle; chips wrap at 390 (see QA2W-P2-16 for the remaining height issue) |
| QA1-P2-17 community 0-report rows | **Fixed** | No 0 rows; 52 example reports, labelled |
| QA1-P2-18 heading order | **Fixed** | Lighthouse a11y 100 |
| QA1-P2-19 robots.txt | **Fixed** | `text/plain` |
| QA1-P2-20 large text in the shell | **Fixed** | Footer and menu scale |
| QA1-P2-21 practice progressbar and duplicate tag | **Fixed** | `aria-valuetext="Message 1 of 10"`; the tag appears only in the slip after answering |
| QA1-P2-22 family alert styles | **Fixed** | Flat red "Scam" tags |
| QA1-P2-23 public uid on reports | Accepted (decision) | Copy still says "Nobody can see who reported it" (QA2W-P2-20) |
| QA1-P2-24 App Check mode | **Fixed** | UTH says reCAPTCHA Enterprise; request tokens have `provider: recaptcha_enterprise` |
| QA1-P2-25 duplicate "Check another message" | **Fixed** | One per result |
| QA1-P2-30 amber stamp has a label | Not reached | I hit no amber result on the hosted path |
| QA1-SEC-08 security headers | **Fixed** | Headers present; no CSP violations |
| Round-1 "label for" console issue on the screenshot page | **Fixed** | No issue logged after upload |

## Screenshots (this round)

All files are in `docs/screenshots/qa2/web/`:

| Area | Files |
|---|---|
| Landing | `qa2w-landing-1440.png`, `qa2w-landing-390.jpeg`, `qa2w-landing-hero-390.png` |
| /check: empty, quick look, ask dialog | `qa2w-check-empty-1440.png`, `qa2w-check-quicklook-1440.png`, `qa2w-check-quicklook-lower-1440.png`, `qa2w-check-ask-dialog-1440.png` |
| /check: results | `qa2w-check-result-cloud-1440.png`, `qa2w-check-result-cloud-390.jpeg`, `qa2w-check-safe-1440.png`, `qa2w-check-bankdetails-looks-safe-1440.png`, `qa2w-check-report-entry-1440.png`, `qa2w-check-largetext-390.png` |
| /check/explain and report sheet | `qa2w-explain-ask-1440.png`, `qa2w-explain-result-1440.png`, `qa2w-explain-result-390.jpeg`, `qa2w-report-preview-1440.png` |
| Screenshot check | `qa2w-screenshot-empty-1440.png`, `qa2w-screenshot-nonano-1440.png` |
| History | `qa2w-history-1440.png`, `qa2w-history-expanded-1440.png`, `qa2w-history-390.png` |
| Community | `qa2w-community-1440.png`, `qa2w-community-390.jpeg` |
| Privacy | `qa2w-privacy-1440.png`, `qa2w-privacy-largetext-1440.png` |
| Under the hood | `qa2w-under-the-hood-1440.png`, `qa2w-under-the-hood-row-1440.png`, `qa2w-under-the-hood-390.jpeg` |
| Practice | `qa2w-practice-intro-1440.png`, `qa2w-practice-feedback-1440.png`, `qa2w-practice-scam-1440.png`, `qa2w-practice-feedback-390.png` |
| Family | `qa2w-family-signedout-1440.png`, `qa2w-family-example-1440.png` |
| Shell and 404 | `qa2w-mobile-menu-390.png`, `qa2w-404-1440.png` |

## What's strong (keep it)

- **The privacy story is now demonstrably true on the judge path.** You see the quick look, then "See what would be sent", then a dialog with the exact masked text, then a masked request body. Names come back locally, and the footer counts the swaps.
- **The /check result and /check/explain closely match designs 02 and 03.** The landing and privacy pages match 01 and 08 almost pixel for pixel.
- **Under the hood is excellent for judges.** It shows live Remote Config with "Listening for changes", the App Check provider, `PREFER_ON_DEVICE` vs `ONLY_IN_CLOUD` per row, the masked payload with "Show the full prompt", and the inference source.
- **Every page has designed empty, loading, error and fallback states**, written in calm, plain English. Family has a convincing labelled example, and practice works offline.
