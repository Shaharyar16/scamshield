# Extension architecture

```
WhatsApp Web / Gmail page
  └─ content script (src/content/*.ts)
       • MutationObserver finds new incoming messages (select by role / aria-label / data-* — never by obfuscated class names)
       • de-duplicates by message id/hash, ignores outgoing messages
       • sends {id, text, site} to the service worker
       • renders the warning card (shadow DOM so page CSS can't break it) under scam/suspicious messages
       • disables links inside scam messages
  └─ service worker (src/background/service-worker.ts)
       • ensures the offscreen document exists (chrome.offscreen.createDocument, reason: "WORKERS" or the closest valid reason — check docs)
       • forwards check requests to it, returns results
       • keeps daily counters in chrome.storage.local for the popup
  └─ offscreen document (src/offscreen/offscreen.html + .ts)
       • initializes Firebase (App Check debug provider) + core adapters
       • runs packages/core checkMessage / secondOpinion
       • THE PROMPT API MAY NOT BE EXPOSED HERE — verify first. Fallback: chrome.sidePanel page, or an extension tab.
  └─ popup (src/popup/) — stats, split bar, site toggles, model status, states: normal / offline / downloading
  └─ welcome tab (src/welcome/) — onboarding after install (chrome.runtime.onInstalled)
```

Build: Vite + @crxjs/vite-plugin. If CRXJS has trouble with the current Vite version, switch to a plain multi-entry Vite build that outputs manifest + bundles. Firebase and fonts must be bundled — MV3 forbids remote code.

Load for testing: `pnpm --filter @scamshield/extension build`, then chrome://extensions → Developer mode → Load unpacked → `apps/extension/dist`.

## Status (2026-11-29)

Built and verified (Nano available on the dev machine):
- Offscreen inference works (reason `WORKERS`); see `src/offscreen/handler.ts`. Second opinions run in the background when `shouldEscalate()`; `explain` reuses them. `cloud-used` events from offscreen move a message's count to "cloud" so the popup split counts each message once.
- WhatsApp content script: `src/content/whatsappSelectors.ts` (all DOM assumptions, ordered fallbacks), `whatsappController.ts` (observer, newest-first queue, de-dupe by sha256(data-id + text), re-render re-attach), `card.ts` + `cardStyles.ts` (closed shadow root), `links.ts` (capture-phase link guard, href kept), `highlights.ts` (CSS Custom Highlight underlines), `fonts.ts` (page-level @font-face, private family names).
- Popup: `src/popup/state.ts` (pure state machine) + `popup.ts`.

Dev loop (no WhatsApp login needed):
1. `pnpm --filter @scamshield/extension build:dev` (adds `http://localhost:5199/*` to the WhatsApp content script; production manifest stays clean).
2. `pnpm --filter @scamshield/extension serve:mock` → http://localhost:5199/whatsapp-mock.html (`?clean` hides the mock controls; `addIncoming('s02')`, `rerender()`, `switchChat()` in the page console).
3. `node scripts/dev/load-ext.mjs <abs dist path>`.
4. Popup states in dev builds: `src/popup/index.html?emulate=offline|downloading|downloadable|unavailable|error|paused|empty|cloud-off&progress=0.62`.

Needs human: verify every selector in `whatsappSelectors.ts` on a real logged-in WhatsApp Web session.

## Release zip

`pnpm --filter @scamshield/extension package` → typecheck, `vite build --mode release`, then
`apps/extension/release/scamshield-extension-<version>.zip` + `.zip.sha256` (`release/` is gitignored; the zip is deterministic).
- App Check: the release build uses `VITE_APPCHECK_DEBUG_TOKEN_RELEASE` from `apps/extension/.env.local` (its own registered debug
  token; `vite.config.ts` swaps it in, and the dev token never goes into the release). If it is empty, the release is built with
  `CLOUD_BUILD = false` (`src/lib/build.ts`): no debug token, every cloud path off, and the UI says "Cloud second opinions are off in this build".
- `scripts/package.mjs` refuses to zip if the manifest mentions localhost, the dev token or the release variable name is in the bundle,
  or the release token is set but missing from the build. It never prints token values.
- Install for judges: unzip, chrome://extensions → Developer mode → Load unpacked → the unzipped folder.

## QA round 2 (2026-11-29)

- Instant stage 0 in the page (`src/content/quickLook.ts`): core rules run on each new message; a clear scam loses its links and shows a
  "Quick check, still checking on this laptop" card before Gemini Nano answers. Links in messages still waiting for their check open a
  confirm first (`PendingLinkGuard`, registered before the link watcher so only one dialog shows).
- Nano timeout: `ON_DEVICE_TIMEOUT_MS` (45 s) passed to core as `onDeviceTimeoutMs`, plus a 50 s backstop in `src/offscreen/handler.ts`.
- Practice pages: `apps/web/public/try/chat.html` and `email.html` on the hosted site are in the release content-script matches
  (WhatsApp and Gmail controllers). `isPracticePage()` turns off Report and family alerts there. Dev builds also match
  `http://localhost:5173/try/*`.
- Popup Settings: "Ask me before using the cloud" (Automatic / Always ask / Never ask) writes `settings.askBeforeCloud` (null / true / false).
