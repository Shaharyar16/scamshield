// WhatsApp Web content script (spec: docs/features/whatsapp-warning.md, link-check.md, large-text.md).
// Raw message text goes only to the extension's own service worker -> offscreen document. Nothing here talks
// to a server, and no names or data-id values are stored.

import { send } from "../lib/messages.ts";
import { ChatListWatcher } from "./chatList.ts";
import { injectPageStyles, injectUrduPageFont } from "./fonts.ts";
import { LinkWatcher } from "./linkWatcher.ts";
import { isPracticePage, watchSiteState } from "./siteSettings.ts";
import { WhatsAppController } from "./whatsappController.ts";
import { findPanel } from "./whatsappSelectors.ts";

const SITE = "whatsapp" as const;
/** The ScamShield practice chat (hosted /try/chat.html): same controller, but no reports and no family alerts. */
const PRACTICE = isPracticePage();

const state = watchSiteState(SITE, (s) => {
  const on = s.enabled;
  if (on) injectPageStyles(document);
  if (on) controller.start();
  else controller.stop();
  controller.setLarge(s.settings.largeText);
  links.setLarge(s.settings.largeText);
  // Phase 9.1: the card language follows the ScamShield setting (live, from storage.onChanged), not the page.
  injectUrduPageFont(document, s.settings.uiLang);
  controller.setLang(s.settings.uiLang);
  links.setLang(s.settings.uiLang);
  if (on && s.settings.linkCheck) links.start();
  else links.stop();
  // Chat-list row markers (2a): separate from the open-chat checks above, and never able to break them.
  try {
    if (!chatList) return;
    chatList.setLang(s.settings.uiLang);
    if (on) chatList.start();
    else chatList.stop();
  } catch (e) {
    console.warn("[ScamShield] Chat-list markers unavailable", e);
  }
});

const controller = new WhatsAppController({
  doc: document,
  check: (id, text) => send({ type: "check", id: `${SITE}:${id}`, text, site: SITE, ...(PRACTICE ? { practice: true } : {}) }),
  checkLate: (id) => send({ type: "check-late", id: `${SITE}:${id}` }),
  explain: (id, userAsked) => send({ type: "explain", id: `${SITE}:${id}`, ...(userAsked ? { userAsked: true } : {}) }),
  feedback: (id, notScam) => send({ type: "feedback", id: `${SITE}:${id}`, notScam }),
  askBeforeCloud: () => state().settings.askBeforeCloud !== false, // asks first unless "Never ask" (QA4-P2-07)
  // report-flow.md: masked preview / hide a word / share, all built in the offscreen document.
  reportable: () => state().communityEnabled && !PRACTICE,
  extraKeywords: () => state().extraKeywords,
  openUrl: (href) => void window.open(href, "_blank", "noopener"),
  reportPreview: (id) => send({ type: "report:preview", id: `${SITE}:${id}` }),
  reportHide: (id, word) => send({ type: "report:hide", id: `${SITE}:${id}`, word }),
  reportSubmit: (id) => send({ type: "report:submit", id: `${SITE}:${id}` }),
  // ask-family.md: the masked "ask family" text, built in the offscreen document (also on the practice chat).
  askFamily: (id, lang) => send({ type: "ask-family", id: `${SITE}:${id}`, lang }),
  // whatsapp-warning.md 2c: the verdict and whether this page is hidden; the service worker decides and shows
  // a fixed-text notification only when this tab is in the background.
  onAlert: (verdict) => void send({ type: "bg-alert", site: SITE, verdict, hidden: document.hidden }).catch(() => undefined),
  // The popup's "WhatsApp Web: chat found · N incoming seen · last check hh:mm" line (counts and a time only).
  onDiag: (d) => void send({ type: "site-diag", site: SITE, ...d }).catch(() => undefined),
});

const links = new LinkWatcher({
  doc: document,
  inScope: (a) => !!findPanel(document)?.contains(a),
  modelCheck: (domain, reasons) => send({ type: "link-model-check", domain, reasons }),
  cloudCheck: (domain, reasons) => send({ type: "link-cloud-check", domain, reasons }),
  cloudAllowed: () => state().settings.askBeforeCloud !== true && state().cloudEnabled && navigator.onLine,
  openUrl: (href) => void window.open(href, "_blank", "noopener"),
});

// whatsapp-warning.md 2a: markers on UNREAD chat-list rows whose preview looks like a scam. Checked on this laptop only
// (no cloud, no escalation). If WhatsApp's chat list isn't recognised it does nothing and the popup says so.
let chatList: ChatListWatcher | null = null;
try {
  chatList = new ChatListWatcher({
    doc: document,
    check: (text) => send({ type: "preview-check", text, site: SITE }),
    extraKeywords: () => state().extraKeywords,
    // Same background alert as the open chat: verdict only, fixed text, the user's own off switch.
    onAlert: (verdict) => void send({ type: "bg-alert", site: SITE, verdict, hidden: document.hidden }).catch(() => undefined),
    onDiag: (d) => void send({ type: "list-diag", site: SITE, ...d }).catch(() => undefined),
  });
} catch (e) {
  chatList = null;
  console.warn("[ScamShield] Chat-list markers unavailable", e);
}
