// MV3 service worker: routes requests to the offscreen document (where Firebase AI Logic + Gemini Nano run),
// keeps today's counters for the popup, and opens the welcome tab on install.
// No Firebase here: the SDK needs a DOM-ish context and the offscreen document is the single place inference runs.

import { errorMessage, parseRequest, type OffscreenRequest, type OffscreenResponseFor } from "../lib/messages.ts";
import { DEFAULT_SITES, DOWNLOAD_KEY, SETTINGS_KEY, settingsFrom, SITES_KEY, siteToggles, StatsStore, type KV } from "../lib/stats.ts";
import { allowed, handleRequest, type HandlerDeps, type SenderKind } from "./handler.ts";
import { ALERT_ID_PREFIX, clearDiagForTab, parseAlertId } from "./alerts.ts";

const OFFSCREEN_PATH = "src/offscreen/offscreen.html";
const WELCOME_PATH = "src/welcome/index.html";
/** public/notify-icon.png, copied to the extension root by Vite. */
const NOTIFY_ICON = "notify-icon.png";

// ---------- offscreen document (exactly one) ----------

let creating: Promise<void> | null = null;

async function hasOffscreen(): Promise<boolean> {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [chrome.runtime.getURL(OFFSCREEN_PATH)],
  });
  return contexts.length > 0;
}

/** Concurrent callers share one createDocument() call; a lost race ("only a single offscreen") counts as success. */
async function ensureOffscreen(): Promise<void> {
  if (await hasOffscreen()) return;
  creating ??= chrome.offscreen
    .createDocument({
      url: OFFSCREEN_PATH,
      reasons: [chrome.offscreen.Reason.WORKERS],
      justification: "Runs Gemini Nano (Prompt API) and Firebase AI Logic to check messages for scams.",
    })
    .catch((e: unknown) => {
      if (!/single offscreen/i.test(errorMessage(e))) throw e;
    })
    .finally(() => {
      creating = null;
    });
  await creating;
}

async function toOffscreen<R extends OffscreenRequest>(req: R): Promise<OffscreenResponseFor[R["type"]]> {
  for (let attempt = 0; ; attempt++) {
    await ensureOffscreen();
    try {
      const res = (await chrome.runtime.sendMessage(req)) as OffscreenResponseFor[R["type"]] | undefined;
      if (res === undefined) throw new Error("Offscreen document did not answer");
      return res;
    } catch (e) {
      // The document can be closed between the check and the send, or not have registered its listener yet.
      if (attempt >= 2 || !/receiving end|did not answer/i.test(errorMessage(e))) throw e;
      await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
    }
  }
}

// ---------- storage ----------

const local: KV = {
  get: (k) => chrome.storage.local.get(k),
  set: (items) => chrome.storage.local.set(items),
};
const stats = new StatsStore(local);

async function closeOffscreen(): Promise<void> {
  if (await hasOffscreen()) await chrome.offscreen.closeDocument();
}

const deps: HandlerDeps = {
  toOffscreen,
  closeOffscreen,
  stats,
  settings: async () => settingsFrom((await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY]),
  local,
  sites: async () => siteToggles((await chrome.storage.sync.get(SITES_KEY))[SITES_KEY]),
  downloadProgress: async () => {
    const d = (await chrome.storage.local.get(DOWNLOAD_KEY))[DOWNLOAD_KEY] as { progress?: number } | undefined;
    return typeof d?.progress === "number" ? d.progress : undefined;
  },
  // Background alert: fixed text, no message content (alerts.ts). Same id per tab, so a newer one replaces the older.
  notify: async (id, text) => {
    await new Promise<void>((resolve) => {
      chrome.notifications.create(id, { type: "basic", iconUrl: chrome.runtime.getURL(NOTIFY_ICON), title: text.title, message: text.message, priority: 1 }, () => {
        if (chrome.runtime.lastError) console.warn("[ScamShield] notification not shown", chrome.runtime.lastError.message);
        resolve();
      });
    });
  },
  session: {
    get: (k) => chrome.storage.session.get(k),
    set: (items) => chrome.storage.session.set(items),
  },
};

// Clicking the alert brings the WhatsApp tab (and its window) to the front.
chrome.notifications.onClicked.addListener((id) => {
  if (!id.startsWith(ALERT_ID_PREFIX)) return;
  const at = parseAlertId(id);
  chrome.notifications.clear(id);
  if (!at) return;
  void chrome.tabs.update(at.tabId, { active: true }).catch(() => undefined);
  void chrome.windows.update(at.windowId, { focused: true }).catch(() => undefined);
});

// ---------- events ----------

// The popup's WhatsApp lines belong to the tab that reported them: drop them when it closes or leaves WhatsApp.
// (changeInfo.url is only shown for URLs we have access to; the popup also checks for an open WhatsApp tab.)
chrome.tabs.onRemoved.addListener((tabId) => void clearDiagForTab(chrome.storage.session, tabId).catch(() => undefined));
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.url !== undefined) void clearDiagForTab(chrome.storage.session, tabId, changeInfo.url).catch(() => undefined);
});

function senderKind(sender: chrome.runtime.MessageSender): SenderKind {
  const origin = chrome.runtime.getURL("");
  if (!sender.url?.startsWith(origin)) return "content";
  return sender.url.startsWith(chrome.runtime.getURL(OFFSCREEN_PATH)) ? "offscreen" : "extension-page";
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  const req = parseRequest(message);
  if (!req) return false; // not for us (e.g. offscreen traffic)
  if (!allowed(req.type, senderKind(sender))) {
    sendResponse({ ok: false, error: "not_allowed" });
    return false;
  }
  handleRequest(req, deps, { tab: sender.tab }).then(sendResponse);
  return true; // async response
});

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  const stored = (await chrome.storage.sync.get(SITES_KEY))[SITES_KEY];
  if (stored === undefined) await chrome.storage.sync.set({ [SITES_KEY]: DEFAULT_SITES });
  if (reason === chrome.runtime.OnInstalledReason.INSTALL) {
    await chrome.tabs.create({ url: chrome.runtime.getURL(WELCOME_PATH) });
  }
});

// Exposed for DevTools / CDP testing from the service worker console.
Object.assign(globalThis, { scamshield: { handleRequest: (m: unknown) => {
  const req = parseRequest(m);
  return req ? handleRequest(req, deps) : Promise.resolve({ ok: false, error: "bad_request" });
}, stats, ensureOffscreen } });
