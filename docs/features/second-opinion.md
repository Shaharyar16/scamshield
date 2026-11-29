# Feature: Second opinion (web `/check/explain`)

Tier 1. Owner: `web-builder`. Design: `docs/design/03-explain.html`. Depends on `check-message.md` (session state, labels).

## 1. User story

As an older relative who was told "Scam" but doesn't understand why — or a son or daughter double-checking for them — I want a calm, fuller explanation of how this scam works and exact steps to take, without the real names and numbers in my chat ever leaving my laptop. I want to see, side by side, what stayed with me and what was sent.

## 2. Flow and UI states

Flow:
1. Entry points on `/check`: **Explain in detail** (manual), or **Read the second opinion** after an automatic escalation (`shouldEscalate()` true; low confidence, Urdu script or other language).
2. Route `/check/explain` reads `CheckSessionContext` (`text`, `output.result`, `output.names`, `opinion?`).
3. The left column renders immediately: "Stayed on your laptop" (original, PII highlighted yellow) → arrow "Masked on your laptop before sending" → "Sent to Gemini" (masked, placeholders as blue chips).
4. If `opinion` is not in the session yet and the cloud is allowed, call `secondOpinion()`. The answer card shows loading, then title, explanation, numbered steps, report list, footer.
5. **Back to the verdict** returns to `/check` with the same result shown (session kept).

Manual trigger rule: if `settings.askBeforeCloud` is on, pressing **Explain in detail** on `/check` counts as the user's permission (the button already says it uses the cloud). Automatic escalation never runs when ask-before-cloud is on (core `shouldEscalate` already returns false).

States (exact copy):

| State | What shows |
|---|---|
| No session (direct visit / reload) | EmptyState: heading "Nothing to explain yet", body "Check a message first. Then you can ask Gemini for a second opinion.", button **Check a message** (→ `/check`). The session is memory-only by design, so reload lands here. |
| Preview (before call) | Left column filled from `redact(text, names)`. Answer card skeleton with "Asking Gemini in the cloud. It only sees the blue placeholders." |
| Loading | Same as preview; after 8 s add "This can take a few seconds the first time." |
| Ready: scam | Header: `.tag.cloud` "Second opinion from Gemini" + `.stamp.mini` red "Scam". h2 = `opinion.title`. p = `opinion.explanation`. h3 "Before you send anything" + `ol.steps` from `opinion.steps`. h3 "Report it" + report rows. Footer (see below). |
| Ready: suspicious | Mini stamp amber "Check first". h3 "Before you reply". |
| Ready: safe | Mini stamp green "Looks safe". h3 "Good to know". Report section hidden. |
| Nothing to mask | `redaction.counts` empty: left arrow line becomes "We found no names or numbers to hide", legend hidden, footer "This message had no names or numbers, so it was sent as it is." |
| Cloud disabled (RC) | Answer card: heading "Second opinions are switched off right now", body "Your on-device result still stands. Here's what it found:" + the stage-1 red flags list. No call made. |
| Offline | Heading "You're offline", body "A second opinion needs the internet. Nothing was sent. Your on-device result still stands." Button **Try again** (enabled when `online` fires). |
| Error (cloud) | Heading "We couldn't get a second opinion", body "Only the masked text on the left was sent. Please try again in a moment." Buttons **Try again**, **Back to the verdict**. Error with 429/quota: body "Gemini is busy right now. Please try again in a minute." |
| Privacy violation refused | Heading "We stopped to protect your privacy", body "We couldn't hide every name and number in this message, so nothing was sent." Left "Sent to Gemini" box replaced by "Nothing was sent". |

Footer copy (built from `redaction.counts`, never invented): "{list} were swapped back in on your laptop. Gemini only ever saw placeholders." where list joins e.g. "1 name", "2 phone numbers", "1 account number", "1 CNIC", "1 card number", "1 email address", "1 IBAN". Single item: "1 name was swapped back in…".

Report rows: `opinion.reportTo` strings rendered as plain rows (not buttons — we have no verified destinations to link to). Plus one button **Share with ScamShield** that opens the report flow from `report-flow.md` (Tier 2); hide the button until that flow exists. Never render phone numbers or URLs the model returns in reportTo as links.

## 3. UI spec

Match `docs/design/03-explain.html`: `main` grid `560px 1fr`; `.back`, `h1` "What we sent for a second opinion", `.sub` "Your laptop removed everything that could identify you or the people in the message before asking Gemini in the cloud.", `.box.local`, `.arrow`, `.box.cloud`, `.legend` ("Yellow never left your laptop" / "Blue placeholder Gemini saw"), `.answer`, `.head`, `ol.steps`, `.report`, `.foot`. Reuse base classes `.pii`, `.mask`, `.tag.cloud`, `.stamp.mini`, `.btn.ghost.sm`.

- Rendering the boxes: component `MaskedDiff` takes `{ original, masked, map }`. Original: wrap each `map` value occurrence in `<span class="pii">`. Masked: replace each `[KIND_n]` token with `<span class="mask">{placeholderLabel(token)}</span>` (e.g. "Person 1"). Render redacted links `[link: domain/…]` as plain text "domain/…" (the domain is evidence, not PII; the path was dropped).
- `.back` is a real link "Back to the verdict" (no arrow glyph in text; a 16px chevron icon is fine).
- 1280px: grid `minmax(0,520px) 1fr`, gap 48px, padding `36px 48px`.
- 375px: one column; order = h1, sub, answer card, then the two boxes (answer first: the worried user wants the explanation). Boxes full width, 15px text.
- A11y: each box has `role="region"` and `aria-label` "Stayed on your laptop" / "Sent to Gemini, masked"; chips have `aria-label` "placeholder Person 1"; `.pii` spans are not color-only (box caption explains); loading region `aria-busy="true"`, result `aria-live="polite"`; focus moves to the answer `h2` when ready.
- Motion: none beyond skeleton shimmer (disabled under reduced motion).

## 4. Data and API contracts

- `secondOpinion(text, result, names, adapters, opts): Promise<SecondOpinion>` → `{ title, explanation, steps (≤5), reportTo (≤3), maskedPayload, latencyMs }`. Title/explanation/steps already unmasked by core on the client.
- Preview: `redact(text, names): Redaction` → `{ masked, map, counts }`. Core runs the same deterministic `redact` inside `secondOpinion`; after the call, render the cloud box from `opinion.maskedPayload` (source of truth) and assert in dev that it equals the preview.
- Cloud model: `CLOUD_MODEL_DEEP` (`gemini-3.5-flash`) via `runCloud` (ONLY_IN_CLOUD), schema `secondOpinionSchema`.
- Gate before calling (UI, because `secondOpinion` does not check it): `opts.cloudEscalationEnabled !== false && navigator.onLine`.
- Session: store `opinion` and `opinionState: "idle"|"loading"|"ready"|"error"` in `CheckSessionContext` so the automatic escalation started on `/check` is reused here (no duplicate call). One in-flight call per session; cancel result if the user starts a new check (compare a `checkId` counter).
- Mini stamp verdict = `result.verdict` from stage 1 (SecondOpinion has no verdict field).
- RC: `cloud_escalation_enabled`, `escalation_threshold` (via `shouldEscalate` on `/check`).
- Latency shown in the header tag tooltip/line: "Answered in {s} s".

## 5. Privacy notes

- Only `opinion.maskedPayload` (inside the prompt) leaves the device. The real values live in `redaction.map` in memory and are used only for unmasking and yellow highlighting.
- Names come from stage 1 `output.names` (found on-device). If stage 1 ran in the cloud (no Nano), names were detected on masked text, so a name may not be masked; the "Sent to Gemini" box must show exactly what was sent, so the user can see it.
- `reportTo` is model output; it is shown as text only, never as links.
- Nothing from this page is stored.

## 6. Acceptance criteria

1. [ ] s04 with names `["Bilal"]`: left box highlights "Bilal", "0321 0000917", "0110 2233 4455"; right box shows chips "Person 1", "Phone 1", "Account 1" and none of the originals.
2. [ ] The answer's title/steps show "Bilal" (unmasked locally) while the network request body (DevTools) contains `[PERSON_1]` and not "Bilal".
3. [ ] Footer text is generated from counts and reads "1 name, 1 phone number and 1 account number were swapped back in on your laptop. Gemini only ever saw placeholders." for s04.
4. [ ] Reload on `/check/explain` shows "Nothing to explain yet" (no raw text persisted anywhere — check Application panel: localStorage, sessionStorage, IndexedDB).
5. [ ] Auto-escalated opinion started on `/check` is not requested twice.
6. [ ] Cloud disabled, offline, error, privacy-refused and nothing-to-mask states render with the exact copy; screenshots `explain-<state>.png` at 1280 and 375.
7. [ ] No reportTo item is a link; **Share with ScamShield** hidden until the report flow exists.

## 7. Test cases

- Unit: `formatSwapFooter({PERSON:1,PHONE:2,ACCOUNT:1})` → "1 name, 2 phone numbers and 1 account number were swapped back in…"; empty counts → no-mask copy.
- Component: `MaskedDiff` with s04 + `redact(s04,["Bilal"])` renders 3 `.pii` and 3 `.mask`; s13 renders "Person 1" and "IBAN 1"; s12 renders "Phone 1".
- Component: mocked `runCloud` returning `title: "Call [PERSON_1] on his old number"` → rendered "Call Bilal on his old number".
- **Privacy (component):** spy `runCloud`; for every fixture with `pii` (s04, s05, s12, s13, s15, n06, n08), passing the alphabetic pii as names, assert the prompt contains none of the fixture's `pii` strings.
- **Privacy:** mocked `runCloud` that returns a phone-like string in `reportTo` (e.g. "Call 0300 0000999") → rendered as plain text, no `<a>`.
- Component: `cloudEscalationEnabled:false` → `runCloud` never called; stage-1 flags shown.
- E2E/manual: real cloud call on s04 from `/check` → **Explain in detail**; capture request payload in DevTools and screenshot the side-by-side.

## 8. Status

**Built (2026-11-29, web-builder). Not committed by the builder.**

Done:
- `/check/explain` per 03-explain: back link, h1/sub, "Stayed on your laptop" box (original, every masked value highlighted `.pii`), arrow line, "Sent to Gemini" box (exact `maskedPayload` once answered, `maskText(text, names)` preview before; placeholders as chips "Person 1", links shown as the domain), legend, answer card with cloud tag, mini stamp from the **cloud's own verdict**, "Answered in N s", a note when the cloud disagrees with the first verdict, title/explanation/steps (names swapped back locally by core), "Report it" rows as plain text (never links), footer from `redaction.counts` via `formatSwapFooter`.
- States: no session ("Nothing to explain yet"), still checking, preview/loading with elapsed seconds (+ note after 8 s), ready (scam/suspicious/safe headings), nothing to mask, cloud switched off (shows the first check's flags), offline (retry enabled when back online), error and busy (429), privacy refused ("Nothing was sent" box), ask-before-cloud confirmation card.
- One in-flight call per check; an automatic escalation started on `/check` is reused (unit-tested, and verified in the browser: reload of `/check/explain` shows the stored answer with zero new requests). Focus moves to the answer heading when it arrives. Mobile order: header, answer, boxes.
- Verified with real cloud calls (gemini-3.5-flash, ~4.5 s): request body contains only placeholders; answer shows "Bilal" and the real numbers swapped back on the client.
- Screenshots: `explain-loading`, `explain-result`, `explain-offline`, `explain-empty`, `explain-mobile-390`.

Deviations: the session survives a reload (sessionStorage, orchestrator decision), so "reload shows Nothing to explain yet" only applies once the session is cleared. Ask-before-cloud asks for confirmation before calling.

Remaining: **Share with ScamShield** (hidden until the report flow exists), component tests for `MaskedDiff` (`MaskedText`/`PiiText` here) with Testing Library, 1280/375 screenshots of every error state.

Known issues: report rows are model output and may contain helpline numbers the model believes are right (shown as plain text, as specified). Consider tightening `secondOpinionPrompt` in core to avoid numbers.
- QA round 2 (2026-11-29): heading is "What we'd send…" until something is actually sent; ask-first copy no longer says "You asked us"; the box caption reads "Would be sent to Gemini" before sending.
- QA round 3 (2026-11-29): "Only the link was shortened to its website name" when that was the only change. The steps heading is "What to do now". The model's title, explanation, steps and report rows get curly quotes. Report rows about "the number" are dropped when the message had no phone or account number.
- QA round 4 (2026-11-29):
  - "Report it" is a hand-written, generic list per category (`reportStepsFor()` in `lib/verdictLabels.ts`). The model's `reportTo` is ignored.
  - The ask copy says "the blue, masked version" (it worked "on the left" only at desktop width).
  - When stacked, the boxes come before the answer.
  - Heading focus ring removed.
- QA round 6 (2026-11-29): no nested live regions. One hidden status line announces each stage once (the start, then the result). The seconds counter is `aria-hidden` and focus moves to the result heading. The two message boxes have dir="auto" and lang="ur" for Urdu script.
