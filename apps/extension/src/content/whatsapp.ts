// WhatsApp Web content script (spec: docs/features/whatsapp-warning.md).
// Raw message text goes only to the extension's own service worker -> offscreen document. Nothing here talks
// to a server, and no names or data-id values are stored.

import { send } from "../lib/messages.ts";
import { settingsFrom, SETTINGS_KEY, siteToggles, SITES_KEY } from "../lib/stats.ts";
import { injectPageStyles } from "./fonts.ts";
import { WhatsAppController } from "./whatsappController.ts";

const SITE = "whatsapp" as const;
let askBeforeCloud = false;

const controller = new WhatsAppController({
  doc: document,
  check: (id, text) => send({ type: "check", id: `${SITE}:${id}`, text, site: SITE }),
  explain: (id, userAsked) => send({ type: "explain", id: `${SITE}:${id}`, ...(userAsked ? { userAsked: true } : {}) }),
  feedback: (id, notScam) => send({ type: "feedback", id: `${SITE}:${id}`, notScam }),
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
  setEnabled(siteToggles(sync[SITES_KEY])[SITE]);
})();

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync" && SITES_KEY in changes) setEnabled(siteToggles(changes[SITES_KEY].newValue)[SITE]);
  if (area === "local" && SETTINGS_KEY in changes) askBeforeCloud = settingsFrom(changes[SETTINGS_KEY].newValue).askBeforeCloud;
});
