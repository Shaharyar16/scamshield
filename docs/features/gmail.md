# Feature: Gmail warning card (Tier 2)

Surface: content script `apps/extension/src/content/gmail.ts` on `https://mail.google.com/*` (already in `manifest.json`). No Gmail design file: reuse the WhatsApp warning card from `docs/design/04-chat.html` (`.guard`) and adapt it to Gmail's message view (§3). Behaviour mirrors `whatsapp-warning.md`; this spec lists only what differs plus the full contract.

## 1. User story
As a parent who reads email in Gmail, when I open an email saying my account will be closed or that I've won a prize, I want a clear warning right above the email text, with the bad links disabled, checked on my laptop, so I don't click before thinking.

## 2. Flow and UI states
1. On load, if `chrome.storage.sync["sites"].gmail` is true (`siteToggles()` in `apps/extension/src/lib/stats.ts`), start a `MutationObserver` on `document.body` (`childList`, `subtree`), debounced 300 ms. Gmail is a single-page app; the observer also catches thread changes (URL hash changes).
2. Each pass scans `[role="main"] [data-message-id]` for **expanded** messages (a body is found and has ≥ 1 visible character). Collapsed messages in a thread are skipped until expanded.
3. Skip if: already handled (`data-message-id` in the in-memory set; a cached result in `chrome.storage.session["result:{id}"]` is rendered without re-checking), sent by the user (sender email equals the signed-in account email), or the text is empty.
4. Build the text: `Subject: {subject}\nFrom: {display name} <{sender domain only}>\n\n{body}` (body trimmed to 4,000 characters, quoted replies removed). Send a `check` message to the service worker.
5. Render according to the result. Re-render if Gmail replaces the node (observer finds the message again without our host element).

| State | What shows (copy exact) |
|---|---|
| Checking, < 800 ms | Nothing. |
| Checking, ≥ 800 ms | Slim line above the body (no stamp): "ScamShield is checking this email on your laptop…" (or "…in the cloud, masked" when the result path is hybrid while Nano downloads). Removed when the result arrives. |
| Scam | Card with red mini stamp "Scam". H3 = category title (e.g. "Fake prize email", "Fake account warning", "Fake delivery fee", "Fake job offer", "Too-good investment", "Fake login link", "Family emergency request", "Fake payment proof", "Scam email"). Body = the first red-flag reason + `advice`; if links were disabled, append "We've disabled the links in this email." Buttons "Why is this a scam?", "Report", "It's not a scam". Meta row: "ScamShield" + source tag. |
| Suspicious | Same card with amber mini stamp "Check first", H3 "This email has warning signs", body = first reason + advice. Links stay clickable. Same buttons, but the first reads "Why should I be careful?". |
| Safe | No card. |
| Source tag | `.tag.local` "Checked on this laptop" (on-device), `.tag.cloud` "Cloud, masked" (cloud), plain `--ink-3` "Quick check" (rules). |
| "Why is this a scam?" | Same as WhatsApp: card expands with the masked second opinion (`secondOpinion`, cloud, masked); while loading: "Asking Gemini for a second opinion, with names and numbers masked…"; with `askBeforeCloud` on, first: "Get a second opinion from Gemini with names and numbers masked?" Buttons "Get a second opinion" / "No thanks". Paused by Remote Config: "Second opinions are paused right now. Your laptop's verdict still stands." |
| "Report" | Report flow inside the card (`report-flow.md`), `site: "gmail"`. Hidden when `community_enabled` is false. |
| "It's not a scam" | Card collapses to one line: "Thanks. We won't warn you about this email again." with "Undo". Links re-enabled. Stored locally only. |
| Site turned off | Observer disconnected, all cards and disabled-link styling removed within 1 s of the toggle change. |
| Model downloading / offline | Same pipeline rules as everywhere (`privacy-settings.md`): masked hybrid if allowed, else quick check only; the tag tells which. |
| Error | No card. The failure is logged in the extension's Under the hood entries (`under-the-hood.md`) as "Check failed". |
| Extension context invalidated (extension reloaded) | Script stops quietly; no broken UI. |

Link disabling (scam only): for each `a[href]` inside the body: move `href` to `data-scamshield-href`, set `aria-disabled="true"`, `role="link"`, `tabindex="-1"`, add `text-decoration: line-through; color: #8A949C; cursor: not-allowed` via an inline style, and block `click`/`auxclick`/`keydown Enter` with a capturing listener. "It's not a scam" restores them.

## 3. UI spec
- Host element `<scamshield-card>` inserted **as the previous sibling of the body element** (below the sender/date header, above the email text), with an open shadow root holding all markup and styles (tokens from `base.css`; page CSS can't leak in).
- Card = `.guard` from 04-chat.html adapted: `width: 100%; max-width: 640px; margin: 8px 0 16px;` radius 12px all corners (not the chat-bubble corner), `border-left: 5px solid` red (scam) or `--amber-ink` (suspicious), 1px `--red-line` / `#F1DDA8` border, same 110px stamp column + content grid, `box-shadow: 0 6px 18px rgba(27,42,53,.10)`.
- Under 560px card width (narrow window or Gmail's split pane): stamp moves above the title, single column; buttons wrap.
- Fonts: Bitter and Fira Sans via `@font-face` inside the shadow root pointing to `chrome.runtime.getURL("assets/...")` (bundled, listed in `web_accessible_resources`). Font size uses px values (Gmail sets its own root size); large-text mode multiplies by 1.25.
- A11y: card is `role="region"` with `aria-label="ScamShield warning"`; stamp text is real text; buttons are `<button>`s with visible focus (2px `--ink` outline, 2px offset); the slim checking line and result use `aria-live="polite"` once per email; disabled links are announced as disabled.
- Reduced motion: no stamp "thump" or expand animation under `prefers-reduced-motion: reduce`.

## 4. Data and API contracts
Selectors live in one object, by role / aria / data / plain attributes only, never Gmail's obfuscated class names. **Verify each one on live Gmail in the first hour** and update this table:
```ts
const SEL = {
  main: '[role="main"]',
  message: '[data-message-id]',                 // one per message in a thread; value = message id
  senderEmail: 'span[email]',                    // first match inside the message header; attribute "email" = address, text = display name
  subject: 'h2[data-thread-perm-id], h2[data-legacy-thread-id]',
  account: 'a[aria-label*="@"][href*="accounts.google.com"]', // aria-label contains the signed-in address
  quoted: 'blockquote, .gmail_quote',            // .gmail_quote is part of the email's own HTML, not Gmail UI
} as const;
```
Body finder `findBody(message: Element): HTMLElement | null`: among `div` descendants of the message that don't contain `span[email]`, aren't inside `h2`/`h3`/`[role="heading"]`/`[role="toolbar"]`/`[role="button"]`, choose the one with the longest `innerText` whose parent doesn't also qualify with the same text (the innermost block holding the whole text). Exclude `SEL.quoted` subtrees when reading text. Unit-test it against saved, invented HTML snapshots in `apps/extension/test/gmail-fixtures/`.

Messages: the existing contract in `apps/extension/src/lib/messages.ts` (same as `whatsapp-warning.md`), no Gmail-only fields. Subject and sender domain travel inside `text`:
```ts
{ type: "check", id: string, text: string, site: "gmail" }   → { ok: true, result: CheckResult } | { ok: false, error: string }
{ type: "explain", id: string }                              → { ok: true, opinion: SecondOpinion } | { ok: false, error: string }
{ type: "feedback", id: string, notScam: boolean }           → { ok: true } | { ok: false, error: string }
// report:* messages: see report-flow.md
```
- `id` = `gmail:` + `data-message-id`. The offscreen document keeps `text` and names per id in memory for explain/report (as for WhatsApp).
- Storage (same keys as `whatsapp-warning.md`): `chrome.storage.session["result:{id}"]` `{ result, opinion? }` so re-opened threads render without a re-check (no text, no names); daily counters in `chrome.storage.local["stats"]` (`DailyStats`, updated by the service worker); "It's not a scam" feedback stored the same way as the WhatsApp card.
- History/Under the hood entries use `site: "gmail"`, `surface: "extension"`.

## 5. Privacy notes
- Email text is read only from messages the user opened; the inbox list is not scanned.
- The sender's full address isn't put in the text; only the domain is (evidence for lookalike domains). Any email addresses or numbers inside the body are masked by `redact` before any cloud-capable call, as with WhatsApp.
- Raw text goes only to the offscreen document's `ONLY_ON_DEVICE` path; `runHybrid`/`runCloud` get masked text only (core enforces this).
- Nothing from Gmail is stored except verdict metadata keyed by message id; no subjects or bodies are stored.
- Turning Gmail off stops all reading on `mail.google.com`.

## 6. Acceptance criteria
1. Opening an email with fixture `s03` text (sent to a test inbox, invented) shows a red "Scam" card above the body, links disabled.
2. Opening an email with fixture `u03` text shows the amber "Check first" card with links still clickable.
3. Opening fixture `n07` or `n04` text shows no card.
4. Each message in a thread is checked once; re-opening the thread doesn't re-run checks (served from `chrome.storage.session["result:{id}"]`).
5. Messages sent by the signed-in user are never checked.
6. "Why is this a scam?", "Report" and "It's not a scam" behave as in the WhatsApp card; the report doc has `site: "gmail"`.
7. No selector in `gmail.ts` uses a Gmail class name (lint check: no `.` class selectors other than `.gmail_quote`).
8. Card looks right at a 1280px window and in a 375px-wide window; keyboard reachable; page CSS doesn't change it.

## 7. Test cases
- **Selectors (unit, jsdom):** invented snapshot `thread-two-messages.html` (one expanded, one collapsed) → exactly 1 message sent for checking; its text starts with "Subject:" and excludes the quoted reply.
- **Outgoing (unit):** snapshot where the sender `span[email]` equals the account address → no check.
- **Body finder (unit):** snapshot with a signature and a `blockquote` → body text excludes both.
- **Links (unit):** scam result on a body with 2 links → both get `aria-disabled="true"` and no `href`; "It's not a scam" restores the original `href`s.
- **Privacy (unit):** with the offscreen adapters mocked so on-device is unavailable, a Gmail check of fixture `s13` text (+ `From: ... <bank-alerts.example>`) → the `runHybrid` spy's prompt contains none of `s13`'s pii and no `@`-address.
- **Privacy (storage):** after checking `s04` text in Gmail, `chrome.storage.session`, `local` and `sync` contain no substring of the email body and none of `s04`'s pii.
- **Manual:** screenshots `gmail-scam-card.png`, `gmail-suspicious-card.png`, `gmail-narrow.png` in `docs/screenshots/`.

## 8. Status
**Built; verified on a local Gmail-structure mock with real Gemini Nano, not on live Gmail** (2026-11-29, extension-builder).
- Files: `apps/extension/src/content/{gmail.ts,gmailController.ts,gmailSelectors.ts}`; card email variant in `src/content/card.ts` (`variant: "email"`: Gmail titles and copy, radius 12, max 640px, single column under 560px); `disableLinks(..., { moveHref: true })` in `src/content/links.ts` (href to `data-scamshield-href`, `role="link"`, `tabindex="-1"`).
- Mock: `apps/extension/test/fixtures/gmail-mock.html` (account link, `[role="main"]`, `h2[data-thread-perm-id]`, `[data-message-id]`, `span[email][name]`, collapsed message, `.gmail_quote`, `.gmail_signature`; helpers `openEmail(id)`, `showInbox()`, `rerenderThread()`), served by `apps/extension/scripts/serve-mock.mjs`; dev builds add `http://localhost:5199/gmail-mock.html*` to the Gmail matches. Snapshots live in the mock and the tests, not in `test/gmail-fixtures/`.
- Verified in dev Chrome:
  - s03 got a "Fake account warning" Scam card above the body about 11 s after opening, with `href` moved out and links disabled.
  - Re-rendering the thread ran no second check; the inbox list ran 0 checks.
  - A thread with my own reply ran exactly 1 check (own message skipped); n04 got no card.
  - s06 in a 760px window gets a stacked card.
- Tests: `apps/extension/test/gmail.test.ts`:
  - Selectors: only the expanded message, `Subject:/From: name <domain>` text, quote and signature excluded, inbox not read.
  - Card copy.
  - Controller: one check per id, card before the body, href restore, own message skipped, stop() removes cards and restores links, suspicious keeps links.
  - Privacy: offscreen with Nano unavailable sends no IBAN, name or @address.
- Deviations: closed shadow root (same as WhatsApp) instead of open; in-memory result cache per page instead of `chrome.storage.session` (content scripts can't read session storage without changing its access level); "Report" expands to "Report it" rows (report flow not built); no "Under the hood" error log.
- Findings for core: on-device Nano flagged safe n07 ("Your Daraz order has been shipped…") as "Check first" and called u03 safe (expected suspicious), so there's no live suspicious Gmail screenshot; the email suspicious card is covered by unit tests.
- Screenshots: `docs/screenshots/ext-gmail-{card-scam,safe,checking,narrow}.png`.
- **Needs human:** verify every selector in `gmailSelectors.ts` on a real signed-in Gmail (message containers, sender span, subject h2, account link, body finder on real HTML and plain-text emails, card placement), with a test inbox receiving s03, u03 and n07 text.
Notes: selectors are unverified until tested on live Gmail; build after the WhatsApp card so the card component and message contract are shared.
- **QA round 3:** same late-upgrade and high-risk link rules as WhatsApp (`check-late`, `src/content/verdictLinks.ts`; tested in `test/gmail.test.ts` and `test/qa3.test.ts`).
- **QA round 4:** same ask-first confirm, cloud hint and low-risk link rules as WhatsApp (`test/qa4.test.ts`, `test/gmail.test.ts`).
