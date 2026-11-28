// Gmail content script — STUB. The real DOM work comes with the Gmail feature spec.
// In the page's DevTools console (content-script context) run `scamshieldCheck("some text")`.

import { checkMessage } from "./bridge.ts";

let n = 0;
Object.assign(globalThis, {
  scamshieldCheck: (text: string) => checkMessage("gmail", `debug-${Date.now()}-${n++}`, text),
});
