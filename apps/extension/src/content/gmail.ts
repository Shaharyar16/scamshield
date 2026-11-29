// Gmail content script (spec: docs/features/gmail.md; link check and large text as on WhatsApp). Reads only
// opened emails; the text goes only to the extension's own service worker -> offscreen document.

import { send } from "../lib/messages.ts";
import { injectPageStyles, injectUrduPageFont } from "./fonts.ts";
import { GmailController } from "./gmailController.ts";
import { SEL } from "./gmailSelectors.ts";
import { LinkWatcher } from "./linkWatcher.ts";
import { isPracticePage, watchSiteState } from "./siteSettings.ts";

/** The ScamShield practice inbox (hosted /try/email.html): same controller, but no reports and no family alerts. */
const PRACTICE = isPracticePage();

const state = watchSiteState("gmail", (s) => {
  if (s.enabled) {
    injectPageStyles(document);
    controller.start();
  } else controller.stop();
  controller.setLarge(s.settings.largeText);
  links.setLarge(s.settings.largeText);
  // Phase 9.1: the card language follows the ScamShield setting (live, from storage.onChanged), not the page.
  injectUrduPageFont(document, s.settings.uiLang);
  controller.setLang(s.settings.uiLang);
  links.setLang(s.settings.uiLang);
  if (s.enabled && s.settings.linkCheck) links.start();
  else links.stop();
});

const controller = new GmailController({
  doc: document,
  check: (id, text) => send({ type: "check", id, text, site: "gmail", ...(PRACTICE ? { practice: true } : {}) }),
  checkLate: (id) => send({ type: "check-late", id }),
  explain: (id, userAsked) => send({ type: "explain", id, ...(userAsked ? { userAsked: true } : {}) }),
  feedback: (id, notScam) => send({ type: "feedback", id, notScam }),
  askBeforeCloud: () => state().settings.askBeforeCloud !== false, // asks first unless "Never ask" (QA4-P2-07)
  // report-flow.md: masked preview / hide a word / share, all built in the offscreen document.
  reportable: () => state().communityEnabled && !PRACTICE,
  extraKeywords: () => state().extraKeywords,
  openUrl: (href) => void window.open(href, "_blank", "noopener"),
  reportPreview: (id) => send({ type: "report:preview", id }),
  reportHide: (id, word) => send({ type: "report:hide", id, word }),
  reportSubmit: (id) => send({ type: "report:submit", id }),
  // ask-family.md: the masked "ask family" text, built in the offscreen document (also on the practice inbox).
  askFamily: (id, lang) => send({ type: "ask-family", id, lang }),
});

const links = new LinkWatcher({
  doc: document,
  // Links inside opened emails only (not Gmail's own UI).
  inScope: (a) => !!a.closest(`${SEL.main} ${SEL.message}`),
  modelCheck: (domain, reasons) => send({ type: "link-model-check", domain, reasons }),
  cloudCheck: (domain, reasons) => send({ type: "link-cloud-check", domain, reasons }),
  cloudAllowed: () => state().settings.askBeforeCloud !== true && state().cloudEnabled && navigator.onLine,
  openUrl: (href) => void window.open(href, "_blank", "noopener"),
});
