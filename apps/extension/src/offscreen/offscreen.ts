// Offscreen document: the one context that runs Firebase AI Logic + Gemini Nano (Prompt API).
// Created by the service worker with reason WORKERS. Only chrome.runtime messaging is available here.
// Note: LanguageModel.create() needs user activation while the model is downloadable/downloading, so the
// download is started from a click in the popup or welcome page, never from here.

import { isOffscreenRequest } from "../lib/messages.ts";
import { adapters, cloudStatus, onDeviceStatus } from "../lib/firebase.ts";
import { checkMessage } from "@scamshield/core";
import { CONFIG_DEFAULTS, createOffscreenHandler } from "./handler.ts";

const handler = createOffscreenHandler({
  adapters,
  modelStatus: onDeviceStatus,
  cloudStatus,
  // Tell the service worker so the popup's split counts this message as "sent to the cloud, masked".
  onCloudUsed: (from) => void chrome.runtime.sendMessage({ type: "cloud-used", from }).catch(() => undefined),
});

// Debug hook for CDP / DevTools on this document only (web pages and content scripts can't reach it):
// runs the pipeline as if Gemini Nano were unavailable, to exercise the masked PREFER_ON_DEVICE path.
Object.assign(globalThis, {
  scamshieldDebug: {
    checkAsIfNoNano: (text: string) =>
      checkMessage(text, { ...adapters, isOnDeviceAvailable: async () => false }, CONFIG_DEFAULTS).then((o) => o.result),
  },
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !isOffscreenRequest(message)) return false;
  handler.handle(message).then(sendResponse);
  return true;
});
