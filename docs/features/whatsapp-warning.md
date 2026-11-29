# Feature: WhatsApp Web warning card (extension content script)

Tier 1. Owner: `extension-builder`. Design: `docs/design/04-chat.html` (the `.guard` card). Architecture: `apps/extension/ARCHITECTURE.md`.

## 1. User story

As an older relative who reads WhatsApp on the family laptop, I want a clear warning to appear right under a scam message before I reply, with its link switched off, so I don't tap a fake link or send a code. As their son or daughter, I want this to work without them doing anything, and without their chats leaving the laptop.

## 2. Flow and UI states

Flow:
1. Content script `src/content/whatsapp.ts` loads on `https://web.whatsapp.com/*`; reads `chrome.storage.sync["sites"].whatsapp` (off → do nothing, listen for `chrome.storage.onChanged`).
2. Waits for the conversation panel; attaches one `MutationObserver` (subtree, childList) to it. Re-attaches when the user switches chats (observe the app root for panel replacement).
3. For each incoming message row added (and, on chat open, the last 10 visible incoming rows): extract text, compute `id = sha256(dataId + "\u0000" + text)` (first 16 hex), skip if already handled (in-memory `Set` + `chrome.storage.session` result cache), skip empty/media-only messages.
4. Sends `check` to the service worker → offscreen document runs `checkMessage`. Requests are queued (max 1 in flight per tab, newest first, queue cap 20).
5. On `scam` or `suspicious`: inject the card under the message; for `scam`, disable links in that message; underline red-flag quotes with the CSS Custom Highlight API. On `safe`: nothing visible.
6. Card buttons: **Why is this a scam?** expands the card in place; **Report** (Tier 2 report flow; until then opens the expanded view with "Report the number to PTA" guidance from `reportTo`); **It's not a scam** restores links, collapses the card to a note, and stores feedback.
7. If `shouldEscalate()` is true (offscreen decides), a second opinion is fetched in the background and cached; the expanded view uses it.

Selectors (keep in `src/content/whatsappSelectors.ts`, ordered fallbacks; never obfuscated class names; log which matched in dev):
- Panel: `#main`, fallback `[data-testid="conversation-panel-wrapper"]`, fallback `[role="application"]`.
- Message row: `[data-id]` inside the panel. Incoming when `data-id` starts with `false_`; outgoing (`true_`) is ignored.
- Text: `[data-pre-plain-text] [dir]` text content within the row (exclude quoted-reply blocks `[aria-label*="Quoted"]`), fallback `.selectable-text`. Never read `data-pre-plain-text` itself into the payload (it contains the sender's number and time).
- Links: `a[href]` inside the text element.
Verify every selector on a real session (Needs human: phone login). Builder tests against `apps/extension/test/fixtures/whatsapp-chat.html`, a hand-made page with the same attributes.

Card states (exact copy):

| State | Card |
|---|---|
| Checking (only if > 600 ms) | Slim line under the message: "ScamShield is checking this message…" (ink-3, 12.5px). No stamp. Removed when result arrives. |
| Scam | `.stamp.mini` red "Scam". h3 = `CATEGORY_LABEL[category]` (e.g. "Fake prize message"). p = `advice` + " We’ve turned off the link." (only if links were disabled). Buttons **Why is this a scam?** (primary), **Report** (ghost), **It’s not a scam** (ghost). Meta row: "ScamShield" + source tag. |
| Suspicious | `.stamp.mini.amber` "Check first". h3 = category label, or "Some warning signs" for `other`. p = `advice`. Buttons **Why should I be careful?**, **Report**, **It’s safe**. Links stay on. Left border `--amber-ink`. |
| Safe | No card. |
| Source tag | on-device: `.tag.local` "Checked on this laptop"; cloud: `.tag.cloud` "Cloud, masked"; rules (fallback): neutral tag "Quick check". After a second opinion: add `.tag.cloud` "Second opinion, masked". |
| Expanded | Under the buttons: h4 "What gave it away" + numbered list of `redFlags` (reasons; numbers match the underlines' order). Then the second-opinion block: loading "Asking Gemini in the cloud for more detail. Names and numbers are masked first."; ready: `opinion.title` (bold), `opinion.explanation`, numbered `opinion.steps`, "Report it" rows from `reportTo` (plain text), disclosure **See what was sent** (shows `opinion.maskedPayload` with `.mask` chips). Button **Show less**. |
| Expanded, ask-before-cloud | Instead of auto-request: button **Ask Gemini for more detail** + line "Names and numbers are masked first." |
| Expanded, offline | "You’re offline. We’ll get more detail when you’re back online." (request queued in offscreen memory). |
| Expanded, cloud disabled | Red flags only; no second-opinion block. |
| Expanded, error | "We couldn’t get more detail right now. Only masked text was sent." **Try again**. |
| Privacy refused | "We didn’t send this message for more detail because we couldn’t hide every name and number." |
| Marked not a scam | Card collapses to one line: "You marked this as safe. Links are back on." **Undo**. |
| Model downloading / unavailable | Checks still run via masked cloud (if `cloudWhileDownloading`) or rules-only; card shows the matching tag. No extra banner in the chat (popup explains). |
| Extension error (offscreen failed) | No card; increments `errors` stat; popup shows the error state. Never block the page. |

## 3. UI spec

- Card host: `<scamshield-card data-ss-for="{id}">` inserted directly after the message bubble inside its row; `attachShadow({ mode: "closed" })`. Re-insert from cache if WhatsApp re-renders the row (observer sees host missing).
- Styles inside shadow root: copy tokens + `.btn`, `.btn.sm`, `.btn.ghost`, `.stamp`, `.stamp.mini`, `.tag.local`, `.tag.cloud`, `.mask` from `docs/design/base.css`, plus `.guard` from `04-chat.html` (white, 1px `--red-line`, 5px left border red, radius `4px 12px 12px 12px`, grid `110px 1fr`, shadow `0 6px 18px rgba(27,42,53,.10)`, buttons 32px tall). Width: `min(560px, 100%)`. Fonts: bundled `@fontsource` Bitter/Fira Sans files declared via `@font-face` with `chrome.runtime.getURL("assets/…")` (no remote fonts).
- Disabled links (scam only): add `data-ss-disabled="1"`, `aria-disabled="true"`, inline style `color:#8A949C;text-decoration:line-through;cursor:not-allowed`; a capture-phase `click`/`auxclick`/`keydown(Enter)` listener on the row calls `preventDefault()` + `stopImmediatePropagation()` for those links. Do not remove `href` (keeps WhatsApp's React tree intact). Title attribute: "ScamShield turned off this link".
- Underlines: `CSS.highlights.set("ss-flag", new Highlight(...ranges))` with a page-level `<style>` `::highlight(ss-flag){ text-decoration: underline 3px #F0C3C9; text-underline-offset: 3px }`. No DOM changes to message text. Numbers appear in the card list only.
- WhatsApp dark theme: card keeps its own light surface (readable); host gets `color-scheme: light`.
- A11y: card root `role="region"` `aria-label="ScamShield warning: Scam"`; buttons are real `<button>`s with visible focus ring; expanded content toggled with `aria-expanded`/`aria-controls`; new scam cards announced via a single visually hidden `aria-live="polite"` node in the host: "ScamShield: this message looks like a scam." Don't steal focus from the compose box.
- Motion: card fades in 150 ms; none under `prefers-reduced-motion`.
- Layout: WhatsApp column widths vary (narrow window ~ 360px chat panel): at < 420px the card grid becomes one column (stamp above text).

## 4. Data and API contracts

Messages: use the protocol already in `apps/extension/src/lib/messages.ts` (source of truth; `send()`, `parseRequest()` guards):
```ts
type Site = "whatsapp" | "gmail";
// content script -> service worker
{ type: "check"; id: string; text: string; site: Site }      -> { ok: true; result: CheckResult } | { ok: false; error: string }
{ type: "explain"; id: string }                               -> { ok: true; opinion: SecondOpinion } | { ok: false; error: string }
{ type: "feedback"; id: string; notScam: boolean }            -> { ok: true } | { ok: false; error: string }
// service worker -> offscreen (target: "offscreen")
"offscreen:check" | "offscreen:explain" | "offscreen:forget" | "offscreen:status"
```
Names found on-device and the raw text needed for `secondOpinion` stay in offscreen memory keyed by `id`; they never return to the content script. `explain` therefore only needs the `id`.
Proposed additions (add to `messages.ts` with guards if needed): `error` values standardised to `"privacy" | "offline" | "cloud_disabled" | "ask_first" | "model" | "unknown"` so the card can pick the right copy; `{ type: "explain"; id; userAsked: true }` to override ask-before-cloud when the user taps **Ask Gemini for more detail**; push event `{ type: "opinion-ready"; id; opinion }` (SW → tab via `chrome.tabs.sendMessage`) when an automatic or queued second opinion finishes.
SW ensures the offscreen doc exists (`chrome.offscreen.createDocument({ url: "src/offscreen/offscreen.html", reasons: [chrome.offscreen.Reason.WORKERS] /* verify the closest valid reason */, justification: "Run Gemini Nano checks on device" })`).
Offscreen: `checkMessage(text, adapters, opts)`, then `shouldEscalate(result, opts)`; if true, starts `secondOpinion(...)` in the background and caches it. Adapters mirror `apps/web/src/lib/firebase.ts` (same names, same modes, same on-device guard).
Storage (keys from `apps/extension/src/lib/stats.ts`):
- `chrome.storage.local["stats"]`: `DailyStats` `{ day, checkedToday, scamsToday, suspiciousToday, rules, onDevice, cloud, markedNotScam }`; resets when `day` changes.
- `chrome.storage.sync["sites"]`: `{ whatsapp: true, gmail: true }`.
- Proposed: `chrome.storage.local["settings"]` `{ askBeforeCloud: false, cloudWhileDownloading: true }` (Tier 2 privacy page also writes it).
- Proposed: `chrome.storage.session["result:{id}"]` `{ result, opinion? }` (memory-only, cleared when Chrome closes) so re-rendered rows get their card without a re-check. Never put raw text or names there.
- Remote Config (defaults until Tier 2): `escalation_threshold`, `cloud_escalation_enabled`, `scam_keywords_extra`.

## 5. Privacy notes

- Raw message text travels only content script → service worker → offscreen document (all on the laptop) and goes only to `runOnDevice`. Any cloud call gets core-masked text.
- `data-id` and `data-pre-plain-text` contain phone numbers: never sent to the model, never stored; only the one-way hash `id` is kept, and only in session storage.
- Raw text and names are never written to any `chrome.storage` area; names never leave the offscreen document. `chrome.storage.session` may hold results (red-flag quotes are short message excerpts, memory-only).
- Queued second opinions (offline) are held in offscreen memory only and dropped if the offscreen doc closes.
- Outgoing messages are never read. Chat-list rows (2a) are read only in memory: an UNREAD row's last-message preview (checked on this laptop: rules, plus Gemini Nano when it is free; never the hybrid or cloud adapters, never escalated, not remembered or counted), and its title only to test "is it a raw phone number". Neither is stored or sent anywhere; only a one-way hash marks a preview as seen. Background alerts and the popup line carry a verdict / counts only.

## 6. Acceptance criteria

1. [ ] On the fixture page, an incoming s02 message gets a "Scam" card within 3 s (Nano ready), its link is struck through and does not navigate on click, Enter or middle-click.
2. [ ] Outgoing messages and n01–n12 get no card; re-rendering the row does not trigger a second `check` request (cache hit).
3. [ ] u04 gets an amber "Check first" card with links still working.
4. [ ] **Why is this a scam?** shows numbered red flags immediately and a second opinion (or the correct offline / ask-before-cloud / disabled state).
5. [ ] **It’s not a scam** restores links and **Undo** re-disables them; feedback entry has no text.
6. [ ] Turning WhatsApp off in the popup stops new checks without reload.
7. [ ] Page CSS cannot change the card (shadow DOM); card readable in WhatsApp dark theme.
8. [ ] Screenshots `ext-whatsapp-scam.png`, `-suspicious.png`, `-expanded.png`, `-not-scam.png`; real-WhatsApp verification logged as "Needs human" if not possible.

## 7. Test cases

- Unit (Vitest + jsdom): `extractIncoming(fixtureDom)` returns only `false_` rows' text, excluding quoted replies and `data-pre-plain-text`.
- Unit: `messageId(dataId, text)` is stable and differs for the same text in two rows.
- Unit: `disableLinks(row)` + simulated click → `defaultPrevented`; `restoreLinks(row)` reverses it.
- Unit: card renderer for s01 (scam, on-device) contains "Scam", "Fake prize message", "Checked on this laptop"; for u02 (suspicious) "Check first".
- **Privacy (unit):** spy on `chrome.runtime.sendMessage` with the fixture page containing s04 and s12: payload `text` equals the bubble text only, and no payload contains the `data-id` or the `data-pre-plain-text` sender number.
- **Privacy (offscreen unit):** offscreen handler with Nano unavailable on s04/s12/s13: `runHybrid`/`runCloud` prompts contain no digit-bearing `pii` from the fixture.
- **Privacy:** after a session, `chrome.storage.local` contains no fixture text substrings (scan all keys).
- Manual (Needs human): real WhatsApp Web with a second phone sending s02, s04, n02; record result and screenshots.

## 8. Status

**Built; verified on a local mock, not yet on real WhatsApp Web** (2026-11-29, extension-builder).
- Prompt API works in the offscreen document (reason `WORKERS`); no side panel needed.
- Files: `apps/extension/src/content/{whatsapp,whatsappController,whatsappSelectors,card,cardStyles,links,highlights,fonts}.ts`; protocol additions in `src/lib/messages.ts` (`explain.userAsked`, `ErrorCode`, `restart`, `cloud-used`, `StatusInfo.cloudEnabled`, per-check `settings`); local `settings` key (`askBeforeCloud`) in `src/lib/stats.ts`.
- Fixture: `apps/extension/test/fixtures/whatsapp-mock.html` (named `whatsapp-mock`, not `whatsapp-chat`), served by `apps/extension/scripts/serve-mock.mjs` on http://localhost:5199; the dev build (`build:dev`) adds that origin to the content-script matches.
- Verified in dev Chrome with real Gemini Nano + real cloud second opinion: s02 got a Scam card about 20 s after arrival (on-device on this CPU-only laptop, not 3 s); link struck through and a click opened no tab; flags underlined; "Why is this a scam?" showed numbered flags + masked second opinion; "It’s not a scam" restored links and Undo re-disabled them; re-render and panel replacement kept cards with no second check; the WhatsApp toggle in the popup stopped and resumed checks without reload; safe n02/n04 were checked with no card; `chrome.storage` holds no message text, numbers or data-ids.
- Tests: `apps/extension/test/whatsapp.test.ts` (selectors, quoted replies, id hashing, link guard, card copy and states, closed shadow root, controller privacy payload, re-render, pending re-render, history not re-checked, stop()).
- Screenshots: `docs/screenshots/ext-whatsapp-{checking,card-scam,card-explain-loading,card-explain,card-suspicious,card-not-scam,safe}.png`.
- Deviations: card uses `chrome.storage.session` cache = no (in-memory per page instead; a page reload re-checks the last 10 messages). No `opinion-ready` push: background second opinions are picked up when the user taps "Why is this a scam?". "Report" expands the card and scrolls to the "Report it" rows (Tier 2 report flow not built). Offline second-opinion queue not built (shows the offline copy).
- Findings for core: on-device Nano flagged the safe n27 message ("Can you call me when you're free? Need to discuss the plan for Eid.") as "Check first", and labelled u04 as scam (expected suspicious).
- **Needs human:** verify every selector in `whatsappSelectors.ts` on a real logged-in WhatsApp Web session (incoming `false_` ids, `[data-pre-plain-text] [dir]` text, quoted replies, link anchors, card placement after the `[data-id]` element) with a second phone sending s02, s04, n02.
- **QA round 3 (P0-01, P1-01):**
  - The offscreen document runs one Gemini Nano call at a time. A message's budget (now 90 s) starts when its call gets the model, not when it was queued, and a link-hover read never runs while a message check is running or waiting.
  - If Nano answers after the timeout, the answer is kept for up to 2 more minutes. The card shows "Quick check, still checking on this laptop" meanwhile, then upgrades to the on-device verdict through the new `check-late` message. Nothing goes to the cloud on its own.
  - A link that the link rules rate high risk is never turned back on, whatever the final verdict. A "Check first" result after a quick "scam" look keeps the stage-0 underlines next to the model's (`src/content/verdictLinks.ts`).
  - Tests: `test/qa3.test.ts`.
- **QA round 4 (P1-03, P2-07):**
  - A "Check first" link verdict is titled "Check this link first" (`verdictTitle` in `src/lib/labels.ts`). A scam keeps "Dangerous link".
  - Links that `analyzeLink` rates low are never struck out, underlined or numbered (`linksToDisable`, `withoutLowRiskLinkFlags` in `src/content/verdictLinks.ts`).
  - "Ask me before using the cloud" is on by default (stored `null` or `true`). "Why is this a scam?" then opens an inline confirm with the exact masked text and a "Send the masked copy" button, and no background second opinion runs without that tap.
  - With "Never ask", a line under the buttons says: "Gets a second opinion from Gemini in the cloud. Names and numbers are masked first."
  - The popup select is now "Always ask" or "Never ask".
  - Tests: `test/qa4.test.ts`.
- **QA round 5 (P2-03):** the "Never ask" line names its button ("**Why is this a scam?** sends a masked copy to Gemini in the cloud…") and is linked to it with `aria-describedby`.
- **Privacy audit (H1, L1, L3):**
  - **H1:** a scam verdict turns off every link again. The low-risk exception only applies when a quick scam look is downgraded; then only links rated low come back, and "check" or "high" stay off. Link red flags stay underlined on scams.
  - **L1:** after "It's not a scam", a late Gemini Nano answer no longer puts the text back in offscreen memory.
  - **L3:** a stored null means "ask" in the offscreen document too. A link cloud read still needs only its own tap.
  - Tests: `test/privacyAudit.test.ts`, `test/qa4.test.ts`. Live: `docs/screenshots/audit-ext-chat-links-1280.png`, all three links off, no cloud call.
- **P0 fix, new WhatsApp Web DOM (2026-11-29, extension-builder; not released, version still 1.0.8):** real WhatsApp Web dropped the `false_/true_` data-id prefix (bare message ids; no `.message-in/out`), so `isIncoming` was always false and nothing was checked.
  - **Incoming detection** (`src/content/whatsappSelectors.ts`, `classify`), in order: (a) legacy `false_`/`true_` prefix; (b) a `[data-icon="tail-in"]` inside the message = incoming, `tail-out` = outgoing (first bubble of a group); (c) no tail = the side of the nearest previous message in `#main` that has (a) or (b); (d) geometry: the `[data-pre-plain-text]` box left of `#main`'s centre = incoming, mirrored when the page is `dir="rtl"`. Only messages with `[data-pre-plain-text]` text are checked. Live mode leaves an unclassified or not-yet-rendered message unseen so a later mutation can check it.
  - **Opening a chat (2b):** check the incoming messages after WhatsApp's "N unread messages" divider (found by text or aria-label, en/ur/ar, structure-agnostic, never inside message text; max 10), else those of the last 3 incoming messages that are under 10 minutes old (time read from `data-pre-plain-text`: 12/24 h, d/m or m/d, Urdu digits, midnight). The controller waits for the panel's messages to render before deciding. Seen hashes are never re-checked.
  - **Background alert (2c):** `notifications` permission. The content script sends only `{verdict, hidden}` (`bg-alert`). The service worker shows a notification when the switch is on and the tab is hidden or not the active tab. The text is fixed: "A new WhatsApp message looks like a scam. Open WhatsApp to see why." ("needs a careful look" for Check first), in en or ur. One notification per tab (a newer one replaces it). Clicking it focuses the tab and window. Popup switch "Alert me when WhatsApp is in the background" (`settings.bgAlerts`, default on). Explained in welcome step 3 and on the web /privacy page (en + ur). Icon: `public/notify-icon.png` (`scripts/make-notify-icon.mjs`).
  - **Diagnostics (4):** popup line "WhatsApp Web: chat found · N incoming seen · last check hh:mm" (en + ur). It comes from `site-diag` counts in `chrome.storage.session`. One `console.warn` per page load when messages exist but none can be sorted. Both carry counts only.
  - **Mocks:** `test/fixtures/whatsapp-mock.html` and the practice chat (`apps/web/public/try/chat.html` + `try.js`) render the NEW format by default (bare ids, tails only on group firsts, no ticks); `?dom=legacy` gives the old prefix. The mock also has `openChatWithUnread()` / `addUnreadDivider()`. `scripts/dev/mock-drive.mjs newdom <extId>` covers the flow end to end.
  - **Tests:** `test/whatsappNewDom.test.ts` (18: legacy and new DOM through the mock's own script, follow-on inheritance, geometry LTR + RTL, warn-once, unread divider en/ur, 10-minute fallback, time formats, notification decision, switch off, handler + request parsing with no text, diag line). `e2e/practice-chat.spec.ts` runs the extension's selector module on the practice chat in both formats.
  - **Verified in the dev Chrome** (Chrome 158, dev build, Gemini Nano available; Gemini hosts blocked in the offscreen document and none were requested; only a Remote Config fetch was seen). New-format mock: no checks on open for the old messages. s02 arrived as a follow-on bubble with no tail and got a card ("Checked on this laptop"). The outgoing message got no card. The popup counter went up and the popup line read "WhatsApp Web: chat found · 3 incoming seen · last check 22:58" (Urdu verified too). A chat with "2 unread messages" (30 minutes old) gave both unread scams a card and skipped the read one. No notification while the tab was in front. With another tab in front, a scam raised `scamshield-alert:<tab>:<window>`, and none with the switch off. The legacy mock and both practice-chat formats work too. Screenshot: `docs/screenshots/ext-wa-newdom-card.png`. The unpacked extension was uninstalled afterwards.
  - **Needs human (real WhatsApp Web):** (1) a scam from a second phone gets a card, including a 2nd/3rd bubble in a row (no tail); (2) opening a chat with unread messages checks them: confirm the divider text/aria-label (English and Urdu UI); (3) the popup line shows "chat found" with a growing count; (4) with WhatsApp in a background tab, a scam shows the notification, and clicking it brings the tab back; (5) DevTools console has no "none could be sorted" warning. Adding `notifications` changes the permission prompt, so Chrome asks again on update.
- **2a Chat-list row markers (2026-11-30, extension-builder; not released).** Built WITHOUT a probe of the real chat list, so everything is an ordered fallback and a miss is a no-op.
  - Files: `apps/extension/src/content/chatListSelectors.ts` (every chat-list DOM assumption), `src/content/chatList.ts` (`ChatListWatcher`, `RowMarker`, `withSenderSignal`), wired in `src/content/whatsapp.ts` inside try/catch (a failure can't touch the open-chat controller). Protocol: `preview-check` and `list-diag` in `src/lib/messages.ts`, SW routes in `src/background/handler.ts`, `offscreen:preview-check` in `src/offscreen/handler.ts`, popup line in `src/popup/popup.ts` + `src/background/alerts.ts` (`LIST_DIAG_KEY`, `listDiagLine`), strings `popup.diag.list*`, `row.*` (en + ur) in `src/i18n/strings.ts`.
  - List: `#pane-side`; else `[aria-label][role="grid"]`, `[role="listbox"]`, `[role="list"]` inside `#side`; else `[data-testid="chat-list"]`. Rows: the first of `[role="row"]`, `[role="listitem"]`, `[role="option"]`, `[data-testid="cell-frame-container"]` that matches (outermost only, never inside `#main`). A list with no rows doesn't count.
  - Unread: a descendant `aria-label` matching /unread/ or Urdu (نہ پڑھ / ان پڑھ / بغیر پڑھ / غیر پڑھ) whose own text is a count or empty; else a bare numeric span near a `[data-icon]`. Never checked: rows without a badge, the selected (open) chat, my own last message (`msg-dblcheck`/`msg-check`/`msg-time`/`status-*` icon in the preview line, or a "You:" / "آپ:" / draft prefix).
  - Preview = the last `span[title]` / `span[dir=auto|ltr]` that is not the title, the time or the badge (title attribute preferred, it holds the full text). Sender = first `span[title]`. A raw number (`/^\+?[\d\s()-]{7,}$/`, Urdu digits too) is the "unknown_sender" signal: it only lifts Check first to Scam; a safe preview stays safe (no core change needed).
  - Check: debounced body MutationObserver (ignores `#main` and our markers); one-way hash `sha256(sender + NUL + preview)` = seen; queue newest first, cap 10, one at a time. Offscreen: rules first; a clear rules scam or a busy model = rules answer; otherwise Gemini Nano ONLY_ON_DEVICE (30 s budget) with the hybrid and cloud adapters replaced by throwing stubs and `cloudEscalationEnabled:false`. Nothing remembered, not counted in the popup stats. SW failure = in-page rules.
  - Marker: `<scamshield-row-marker>` with a closed shadow root, inserted just before the preview text inside its own line; `pointer-events:none`, `role="img"` + aria-label "ScamShield: Looks like a scam — open to see why. Checked from the preview." (Check first: "Check before you reply — open to see why"); mini stamp from `labelsFor(lang)`; logical properties, `dir`/`lang` follow the ScamShield language. In a flex line its max-width is set to the room the line has, so the unread badge and icons are never covered or pushed out. Removed when the badge goes, the row is opened, the preview turns safe, or the row leaves the list.
  - Background alert: the same `bg-alert` (verdict only, fixed text, existing off switch), once per preview.
  - Popup: second line "WhatsApp Web: chat list found · N rows · M marked" or "WhatsApp Web: chat list not recognised" (en + ur). "Not recognised" is reported once WhatsApp's own UI (`#side`/`#main`) is there, or after 20 s; one `console.warn` per page load.
  - Practice chat (`apps/web/public/try/chat.html`, `try.js`, `try.css`): chat list in the current shape by default (`#pane-side` > `role="grid"` > `role="row"`), the older `#side` `role="list"` with `?dom=legacy`; button "A scam arrives in another chat" (from invented +92 300 0000736) moves that row to the top with an unread badge; clicking a row opens that chat (new `#main`, "N unread messages" divider).
  - Tests: `apps/extension/test/chatList.test.ts` (31: four DOM variants, Urdu aria-label, numeric-badge fallback, no-badge / outgoing-tick / "You:" / draft / selected rows, raw number vs saved contact, hash re-render, marker removal, Urdu marker, click-through, SW failure, crash safety, NO-MATCH page = no-op + one warn + "not recognised", SW + offscreen routing: never hybrid/cloud with Nano available, unavailable or failing). `e2e/chat-list.spec.ts` (3: both DOM formats with the real watcher AND the open-chat controller on the practice chat, plus a no-match page). Existing WhatsApp tests unchanged and green.
  - Verified with the real unpacked dev build in Playwright's bundled Chromium (no Nano there, so rules): marker appeared through SW -> offscreen `preview-check`, popup showed both lines ("… chat found · 3 incoming seen · last check …" and "… chat list found · 4 rows · 0 marked" after opening), open-chat cards still appeared, opening the marked chat removed the marker. Screenshots: `docs/screenshots/ext-chatlist-marker.png`, `ext-chatlist-opened.png`, `ext-chatlist-real-extension.png`.
  - **Needs human (real WhatsApp Web):** (1) popup's second line says "chat list found · N rows" (not "not recognised"); if not, run in DevTools on web.whatsapp.com: `document.querySelector('#pane-side')`, `[role=grid]`/`[role=row]`/`[role=listitem]` counts inside `#side`, and the `aria-label` of one unread badge; (2) a scam text from a second phone, chat NOT open: the row gets the marker within a few seconds and the marker does not cover the badge, time or the chat menu chevron; (3) a reply from me in that chat (ticks) or opening it removes the marker; (4) Urdu WhatsApp UI: the unread badge's aria-label wording (the regex may need the exact phrase); (5) group chats where the preview line has a "Name:" span.
