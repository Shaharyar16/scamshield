// WhatsApp Web content script — STUB. The real MutationObserver + warning card come with
// docs/features/whatsapp-warning.md. For now it only proves the messaging path works:
// in the page's DevTools console (content-script context) run `scamshieldCheck("some text")`.

import { checkMessage } from "./bridge.ts";

let n = 0;
Object.assign(globalThis, {
  scamshieldCheck: (text: string) => checkMessage("whatsapp", `debug-${Date.now()}-${n++}`, text),
});
