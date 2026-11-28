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
