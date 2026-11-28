// Gmail content script (spec: docs/features/gmail.md). Reads only opened emails; the text goes only to the
// extension's own service worker -> offscreen document. Nothing from Gmail is stored.

import { send } from "../lib/messages.ts";
import { settingsFrom, SETTINGS_KEY, siteToggles, SITES_KEY } from "../lib/stats.ts";
import { injectPageStyles } from "./fonts.ts";
import { GmailController } from "./gmailController.ts";

let askBeforeCloud = false;

const controller = new GmailController({
  doc: document,
  check: (id, text) => send({ type: "check", id, text, site: "gmail" }),
  explain: (id, userAsked) => send({ type: "explain", id, ...(userAsked ? { userAsked: true } : {}) }),
  feedback: (id, notScam) => send({ type: "feedback", id, notScam }),
  askBeforeCloud: () => askBeforeCloud,
});

function setEnabled(on: boolean) {
  if (on) {
    injectPageStyles(document);
    controller.start();
  } else controller.stop();
}

void (async () => {
  const [sync, local] = await Promise.all([chrome.storage.sync.get(SITES_KEY), chrome.storage.local.get(SETTINGS_KEY)]);
  askBeforeCloud = settingsFrom(local[SETTINGS_KEY]).askBeforeCloud;
  setEnabled(siteToggles(sync[SITES_KEY]).gmail);
})();

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync" && SITES_KEY in changes) setEnabled(siteToggles(changes[SITES_KEY].newValue).gmail);
  if (area === "local" && SETTINGS_KEY in changes) askBeforeCloud = settingsFrom(changes[SETTINGS_KEY].newValue).askBeforeCloud;
});
