# Module: extension (`apps/extension`)

Chrome MV3 extension. It watches WhatsApp Web (Tier 1) and Gmail (Tier 2), checks new incoming messages with the same core pipeline, and injects a warning card under scam or suspicious messages. Also: popup stats, onboarding tab. See also `apps/extension/ARCHITECTURE.md`.

> Snapshot of commit `10430ce`, where every `src/` file was a stub. Uncommitted work was in progress while this was written (`src/lib/{firebase,messages,model,stats}.ts`, `src/lib/base.css`, handlers in background/offscreen, `content/bridge.ts`, popup). Update "Status" in the Files table and reconcile the proposed protocol with `src/lib/messages.ts` when it lands.

## Architecture
```
web.whatsapp.com / mail.google.com
  content script (src/content/*.ts)  ── chrome.runtime.sendMessage ──▶  service worker (src/background/service-worker.ts)
    MutationObserver → new incoming msgs                                  ensures offscreen doc, forwards, keeps counters
    shadow-DOM warning card, disables links                               chrome.storage.local (stats, sites, feedback)
                       ◀──────────── result ──────────────                         │ runtime message
                                                                           offscreen document (src/offscreen/)
                                                                             Firebase + App Check (debug) + core adapters
                                                                             checkMessage / secondOpinion (Prompt API?)
  popup (src/popup/)    welcome tab (src/welcome/, opened from runtime.onInstalled)
```
- The Prompt API is **not** available in the MV3 service worker. Inference runs in the offscreen document.
- **UNVERIFIED (first task of extension work):** whether `LanguageModel` is exposed inside an offscreen document. The Prompt API is shipped for extensions (Chrome 138+), but offscreen docs have a limited surface. Test `typeof LanguageModel` and `await LanguageModel.availability()` there and log the result in PROGRESS.md. Fallbacks, in order: the side panel (`chrome.sidePanel`; needs the `sidePanel` permission and `side_panel.default_path`), then an extension tab (`chrome-extension://…/src/…html`).
- Offscreen docs (verify in docs): one at a time per extension; `chrome.offscreen.createDocument({ url, reasons: [...], justification })` needs a valid `Reason`. No AI-specific reason exists, so pick the closest (`WORKERS` or `DOM_PARSER`). Check `chrome.offscreen.hasDocument()` / `runtime.getContexts` first. Offscreen pages likely get only `chrome.runtime`. Do `chrome.storage` work in the service worker.

## Files
| Path | Status | Responsibility |
|---|---|---|
| `manifest.json` | exists | MV3, `minimum_chrome_version: "139"`, permissions `storage`, `offscreen`, `notifications`; hosts WhatsApp + Gmail; SW module; popup; 2 content scripts (`document_idle`); `web_accessible_resources: assets/*` for both hosts |
| `vite.config.ts` | exists | `crx({ manifest })` + extra inputs `offscreen`, `welcome` |
| `package.json` | exists | deps: core, firebase, fontsource. **No React.** Scripts `build` (= `tsc && vite build`), `dev`, `typecheck`, `test` |
| `tsconfig.json` | exists | `types: ["chrome", "vite/client"]` |
| `src/background/service-worker.ts` | stub | Message router, offscreen lifecycle, daily counters, `onInstalled` → welcome tab |
| `src/offscreen/offscreen.html` + `.ts` | stub | Firebase init + adapters, runs core, replies |
| `src/content/whatsapp.ts` | stub | Observer, extraction, dedupe, card injection, link disabling |
| `src/content/gmail.ts` | stub | Same for opened Gmail messages (Tier 2) |
| `src/popup/index.html` + `popup.ts` | stub | Stats, split bar, site toggles, model status; states normal / offline / downloading |
| `src/welcome/index.html` + `welcome.ts` | stub | 3-step onboarding: what it does, model download progress, choose sites |
| `src/lib/firebase.ts` | planned | Mirror of `apps/web/src/lib/firebase.ts` (same model ids, modes, `onDeviceCreate`, adapters). Keep the two in sync |
| `src/lib/messages.ts` | planned | Typed message protocol (below) |
| `src/lib/storage.ts` | planned | Typed `chrome.storage.local` helpers |
| `src/content/card.ts` | planned | Shadow-DOM warning card shared by both sites |
| `src/styles/tokens.css` | planned | Copy of the web tokens (fonts bundled via `@fontsource`) |
| `test/fixtures/whatsapp-chat.html` | planned | Local page mimicking WhatsApp's DOM for automated tests |

## Message protocol (proposed; put it in `src/lib/messages.ts`)
| `type` | From → to | Payload → reply |
|---|---|---|
| `check` | content → SW → offscreen | `{ id, text, site: "whatsapp"\|"gmail" }` → `{ ok, result: CheckResult }`. Keep `names` in the offscreen/SW memory keyed by `id`; never write them to storage |
| `explain` | content → SW → offscreen | `{ id }` → `SecondOpinion` (masked call, unmasked locally) |
| `feedback` | content → SW | `{ id, notScam: true }` → stored locally only |
| `report` | content/popup → SW → offscreen | `{ id }` → masked preview → on confirm, Firestore `reports` write |
| `status` | popup/welcome → SW → offscreen | → `{ model: ModelStatus, online: boolean }` |
| `download` | welcome → offscreen | user-gesture-bound; progress events back via `runtime.sendMessage` |
Storage keys (proposed): `stats:<YYYY-MM-DD>` `{checked, scams, onDevice, cloud, waiting}`, `sites` `{whatsapp, gmail}`, `feedback:<hash>`, `settings`. Never store raw message text in `chrome.storage`.

## Content scripts
- Select by `role`, `aria-label`, `data-*` attributes. **Never obfuscated class names.** WhatsApp candidates to verify on a live page: conversation panel `#main`, rows `[role="row"]`, message ids `[data-id]` (incoming ids start with `false_`, outgoing with `true_`), text containers with `[data-pre-plain-text]` (holds time and sender). Gmail candidates: `[role="main"]`, `[data-message-id]` / `[data-legacy-message-id]`.
- **WhatsApp incoming detection (P0 fix 2026-11-29; real WhatsApp Web now uses bare data-ids with no `false_/true_` prefix and no `.message-in/out`).** `classify()` in `whatsappSelectors.ts`, in order: (a) the legacy prefix if present; (b) `[data-icon="tail-in"]` / `"tail-out"` inside the message (only the FIRST bubble of a group has one); (c) no tail = the side of the nearest previous message with (a)/(b); (d) geometry, the `[data-pre-plain-text]` box vs `#main`'s centre (mirrored for `dir="rtl"`). Only messages with `[data-pre-plain-text]` are checked. On chat open: unread messages after the "N unread messages" divider (`findUnreadDivider`, by text/aria-label, en/ur/ar), else the last 3 incoming under 10 minutes old (`sentAt` parses the time in data-pre-plain-text). One `console.warn` per page load when nothing can be sorted (counts only).
- **Background alert + diagnostics:** `bg-alert` (verdict + `document.hidden` only) → `src/background/alerts.ts` decides (switch `settings.bgAlerts`, hidden or tab not active) and shows a fixed-text `chrome.notifications` (permission `notifications`; icon `public/notify-icon.png`); click focuses the tab. `site-diag` (chat found, incoming count, last check time) → `chrome.storage.session["siteDiag"]` → popup line under the site toggles.
- **Mocks:** `test/fixtures/whatsapp-mock.html` and the practice chat render the NEW DOM by default; `?dom=legacy` for the old prefix. The static markup of the mock stays legacy (jsdom tests use it as-is; the page script converts it).
- MutationObserver on the conversation container. Debounce. Dedupe by message id (or a hash of text+time). Ignore outgoing messages, and skip history already on the page when a chat first opens (or check only the last N).
- Card: a host element inserted after the message bubble, with `attachShadow({ mode: "open" })` so the page CSS can't break it. Markup follows `.guard` in `docs/design/04-chat.html`: mini stamp, title = category name, one-line reason, buttons "Why is this a scam?" / "Report" / "It's not a scam", meta row "ScamShield" + source tag.
- Scam messages: disable links (remove `href` or set `pointer-events:none`, add strike-through, `aria-disabled`) and say so in the card ("We've disabled the link.").
- Fonts: `@font-face` declared **inside** a shadow root is not applied by Chrome. Inject the `@font-face` rules into the page `<head>` once, using `chrome.runtime.getURL(...)` font URLs (covered by `web_accessible_resources`), or accept system fallbacks.

## Firebase and App Check in the extension
- Firebase and fonts must be **bundled**: MV3 forbids remote code. Network calls to Google APIs are fine.
- App Check uses the debug provider (`VITE_APPCHECK_DEBUG=true` + `VITE_APPCHECK_DEBUG_TOKEN` from `apps/extension/.env.local`; same registered token as the web). The token ends up in `dist/`. Don't commit or zip-share `dist` publicly.
- `signInAnonymously` in the offscreen doc (verify it works from a `chrome-extension://` origin). Google sign-in for the family circle is done on the web app, not in the extension.

## Build, load, test
- `pnpm --filter @scamshield/extension build` → `apps/extension/dist` (`manifest.json`, `service-worker-loader.js`, `assets/*`, `src/**.html`). Then chrome://extensions → Developer mode → **Load unpacked** → `apps/extension/dist`. Reload after each build.
- Verified: CRXJS 3.0 builds with Vite 8. Importing the manifest JSON in `vite.config.ts` needs `with { type: "json" }`.
- `pnpm dev:ext` (CRXJS dev/HMR) exists but is less predictable for content scripts. Prefer `build` + reload when verifying.
- Automated: **Chrome 137+ removed `--load-extension` for branded Chrome.** Use the Chrome DevTools MCP extension tools (MCP server started with `--categoryExtensions`; `scripts/dev-chrome.ps1` already launches Chrome with `--enable-unsafe-extension-debugging`), or Load unpacked manually in the persistent dev profile (`D:\dev\chrome-mcp-profile`, port 9222).
- Real WhatsApp Web needs a phone login. Test against `test/fixtures/whatsapp-chat.html` and log "Needs human: verify on real WhatsApp Web".
- Screenshots: `docs/screenshots/ext-<part>-<state>.png`.

## Conventions
- Only `apps/extension/` is touched by the extension-builder. Privacy invariant as in CLAUDE.md: content scripts send raw text **only** to the extension's own offscreen doc, never to any server directly.
- Popup and welcome are plain TS + DOM (no React dependency). If React is wanted, add `react`, `react-dom`, `@vitejs/plugin-react` deliberately and log the decision.
- Popup is 380px wide (05-popup.html). Footer: model status left, "Open dashboard" (opens the hosted web app) right.

## Gotchas
- The service worker sleeps. Don't hold state in SW globals. Recreate the offscreen doc on demand, and keep per-message `names` in the offscreen doc's memory (it lives while open).
- Only one offscreen document is allowed. Guard against races with a single in-flight `createDocument` promise.
- `initializeDeviceModel`/download needs a user gesture. The offscreen doc has none, so trigger the download from the welcome tab or popup click (verify whether a gesture there carries over).
- WhatsApp re-renders rows when you scroll. Re-attach cards idempotently (key the host element by message id) and avoid infinite observer loops caused by the card's own insertion.
- The manifest has no `sidePanel` permission yet. Add it only if the offscreen route fails.
- 05-popup.html shows a "Facebook Messages" toggle, but there's no Facebook content script. Show only supported sites.

## Streamed early verdict (Phase 8)
- The streaming adapter is `apps/extension/src/offscreen/streaming.ts`. It calls `generateContentStream` with `ONLY_ON_DEVICE` and the same guards as `runOnDevice` (availability checked right before the call, every chunk's `inferenceSource` must be `on_device`).
- The warning card shows Nano's verdict as soon as it is read, about 6 s in, and fills in red flags and advice when the full result arrives.
- No privacy change: raw text never reaches a cloud-capable path. See docs/eval/phase8-speed.md.

## Urdu language mode (Phase 9.1)
- **Setting:** `settings.uiLang` (`"en"` default | `"ur"`) in `chrome.storage.local["settings"]`, validated by `settingsFrom` (`src/lib/stats.ts`). Switch "English | اردو" (`src/i18n/langSwitch.ts`): an always-visible "Language" row under the site toggles in the popup (also on the setup view), and in the welcome tab header. Each option is written in its own script with its own `lang`/`dir`; the group label is bilingual ("Language / زبان"). Not `chrome.i18n`/`_locales` (can't switch at runtime).
- **Live:** content scripts get the change through `watchSiteState` → `controller.setLang()` / `links.setLang()`. `WarningCard.setLang()` re-renders an open card in place (no new check). Turned-off links get a translated `title` (`setDisabledLinkLang`). Popup and welcome re-render from `storage.onChanged`.
- **Strings:** ONE file, `src/i18n/strings.ts`: `export const STRINGS = { en: {...}, ur: {...} } as const`, flat dotted keys, strings only, `{slot}` placeholders; `ur` is typed `satisfies Record<keyof typeof en, string>` (build fails on a missing key); `t(lang, key, vars)`, `tr(lang)`, `plural(...)`; `UR_NOTES` for the reviewer. No runtime imports, so `scripts/urdu-review.mjs` can read it: `{ surface: "Chrome extension", file: "apps/extension/src/i18n/strings.ts", kind: "ts", load: (m) => ({ en: m.STRINGS.en, ur: m.STRINGS.ur, notes: m.UR_NOTES }) }`.
- **From core, not duplicated:** stamp words (`labelsFor(lang).verdictStamp`), Urdu category names (`categoryLabelFor` in `src/lib/labels.ts`; English keeps the extension's own wording), warning signs on red flags (`flagReasonFor`: core puts the rule's English `signalLabel` on each flag; it is mapped back to its id and shown via `labelsFor(lang).signalLabel`), mask chip labels (`splitMasked` / `placeholderLabel`), site and language names in the report panel, the family example headline (`alertHeadline`). Model outputs (Nano's own red-flag wording, advice, second-opinion text, link `modelReason`) are shown as returned with `dir="auto"`.
- **RTL:** the card host always carries its own `dir` + `lang` (and `.wrap` inside), so an RTL WhatsApp page can't flip an English card or the reverse. Placement follows the page (`data-page-dir` from the host's parent): an RTL card still sits under a left-hand bubble on an LTR page, with the small "tail" corner facing the bubble. CSS uses logical properties (`border-inline-start`, `padding-inline-start`, `margin-inline-end`, `inset-inline-start` on toggles). Quotes, masked chips (`<bdi class="mask">`), domains (`dir="ltr"`) and family names (`<bdi>`) keep their own direction.
- **Font:** Noto Nastaliq Urdu (`@fontsource/noto-nastaliq-urdu`, Arabic subset, weights 400 + 700, ~317 KB of woff2) bundled as extension assets (`src/i18n/urduFont.ts`). The `@font-face` rules (private family "ScamShield Nastaliq", Arabic-script `unicode-range`, so Latin/digits stay Fira Sans/Bitter) are injected only when Urdu is on: into the page `<head>` for the card (`injectUrduPageFont`, `chrome.runtime.getURL`) and into popup/welcome (`applyPageLang`). Urdu: line-height ~2, ~6% larger text, controls/tags/stamp grow (`height:auto` + `min-height`) instead of clipping, no letter-spacing/uppercase on Arabic script. Nastaliq fit everywhere, so Naskh is not used. Zip grows by ~0.33 MB (fonts ~316 KB, strings ~12 KB deflated).
- **Tests:** `test/i18n.test.ts` (keys match, every Urdu value is Urdu script with the same slots, English link copy equals core's, RTL card with the core stamp, red-flag labels, live switch, English unchanged by default).
- **Verified** in the dev Chrome on the hosted practice chat (on-device verdict, ask-first so nothing went to the cloud): `docs/screenshots/ext-urdu-card.png`, `ext-urdu-popup.png`. Needs human: a native speaker review of the Urdu strings (docs/URDU_REVIEW.md once the orchestrator adds the source), and a check on real WhatsApp Web / Gmail.

## Read this to me (Phase 9.2)
- **Where:** a ghost "Read this to me" button in the opened card ("Why is this a scam?"), right under the warning signs and the on-device advice, once Gemini Nano's own result is in (not while pending). Same in the Gmail card. Not on the closed card: three buttons are already there.
- **TTS choice: `speechSynthesis` in the content script.** Content scripts share the page's DOM `window`, so `window.speechSynthesis` works in the isolated world; the click is the user gesture Chrome wants. No new permission (no `tts`, no offscreen round trip). Verified in the dev Chrome (Chrome 158, Windows) on a local card harness: picks "Microsoft David" (local), `speaking` true, toggles to "Stop reading", stops. The page can see that speech plays but not what is spoken.
- **Code:** `src/content/readAloud.ts` (one reader per page, one utterance per sentence, rate 0.9, `voicesReady`, a sentence-start check that stops a card that left the page). `card.ts`: `cardSpeech(view, lang)` (pure: stamp, the card's own title via core `categoryLabel` override, its one line, warning signs via `flagReasonFor`, the on-device advice when shown) → core `spokenSummary`; `ReadView` on the verdict view (added by `WarningCard.withRead`, absent when the page can't speak); actions `read` / `read-en` are handled inside `WarningCard`, never reach the controllers. A new result, collapsing the card, "not a scam" or a language switch stops the reading.
- **Voice and privacy:** core `pickVoice` (local voices first). Online-only voice: note "Uses your browser’s online voice. Names and numbers are hidden first." and caller text is masked (`spokenSummary(..., { online: true })`). No Urdu voice: note + "Read in English instead". Strings `card.read*` (en + ur).
- **Tests:** `test/readAloud.test.ts` (jsdom + stubbed synth: what is read, toggle, focus kept, stop on collapse / removal, no Urdu voice → English, Urdu voice, online note + masking, hidden without speechSynthesis). Screenshot `docs/screenshots/ext-read-aloud.png` is the real card markup in a local harness page (not WhatsApp; no cloud).
