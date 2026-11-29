// Offscreen document: the one context that runs Firebase AI Logic + Gemini Nano (Prompt API), Remote Config and
// the family-circle Firestore writes. Created by the service worker with reason WORKERS; only chrome.runtime
// messaging is available here. LanguageModel.create() needs user activation while the model is downloadable,
// so the download is started from a click in the popup or welcome page, never from here.

import { checkMessage } from "@scamshield/core";
import { isOffscreenRequest } from "../lib/messages.ts";
import { adapters, app, auth, cloudStatus, onDeviceStatus, ready, setCloudModelSource } from "../lib/firebase.ts";
import { CLOUD_BUILD } from "../lib/build.ts";
import type { RemoteSnapshot } from "../lib/messages.ts";
import { checkOptionsFrom, cloudModelsFrom } from "../lib/remoteValues.ts";
import { createFamilyBackend } from "./family.ts";
import { CONFIG_DEFAULTS, createOffscreenHandler } from "./handler.ts";
import { initRemoteConfig } from "./remoteConfig.ts";
import { createReportWriter } from "./reports.ts";
import { createWaveReader } from "./community.ts";
import { onDeviceStreamFor } from "./streaming.ts";

/** A release built without an App Check token has no cloud: second opinions read as switched off everywhere. */
const forBuild = (s: RemoteSnapshot): RemoteSnapshot => (CLOUD_BUILD ? s : { ...s, values: { ...s.values, cloudEscalationEnabled: false } });

// Every activate is posted to the SW, which keeps it in chrome.storage.local["remoteConfig"] for the pages.
const rcRaw = initRemoteConfig(app, (snapshot) => void chrome.runtime.sendMessage({ type: "rc:snapshot", snapshot: forBuild(snapshot) }).catch(() => undefined));
const rc = { ...rcRaw, snapshot: () => forBuild(rcRaw.snapshot()), refresh: async () => forBuild(await rcRaw.refresh()) };

// Cloud model names follow the active Remote Config values (read on every call).
setCloudModelSource(() => cloudModelsFrom(rc.snapshot().values));

// Phase 8: verdicts stream, so the card shows Gemini Nano's verdict before its red flags and advice are written.
const checkAdapters = { ...adapters, runOnDeviceStream: onDeviceStreamFor(app) };

const handler = createOffscreenHandler({
  adapters: checkAdapters,
  modelStatus: onDeviceStatus,
  cloudStatus,
  config: () => checkOptionsFrom(rc.snapshot().values),
  remoteConfig: rc,
  family: createFamilyBackend(app, auth, ready),
  reports: createReportWriter(app, auth, ready),
  wave: createWaveReader(app, ready),
  // Tell the service worker so the popup's split counts this message as "sent to the cloud, masked".
  onCloudUsed: (from) => void chrome.runtime.sendMessage({ type: "cloud-used", from }).catch(() => undefined),
});

// Debug hook for CDP / DevTools on this document only (web pages and content scripts can't reach it):
// runs the pipeline as if Gemini Nano were unavailable, to exercise the masked PREFER_ON_DEVICE path.
Object.assign(globalThis, {
  scamshieldDebug: {
    checkAsIfNoNano: (text: string) =>
      checkMessage(text, { ...adapters, isOnDeviceAvailable: async () => false }, { ...CONFIG_DEFAULTS, ...checkOptionsFrom(rc.snapshot().values) }).then((o) => o.result),
    remoteConfig: () => rc.snapshot(),
    /** One tiny ONLY_IN_CLOUD call (no user text) to check App Check / auth / model end to end. */
    cloudPing: () => {
      const t0 = performance.now();
      return adapters.runCloud("Reply with JSON {\"risk\":\"low\",\"reason\":\"ok\"}", { type: "object", properties: { risk: { type: "string" }, reason: { type: "string" } }, required: ["risk", "reason"] })
        .then((r) => ({ ok: true, ms: Math.round(performance.now() - t0), text: r.text }))
        .catch((e: unknown) => ({ ok: false, ms: Math.round(performance.now() - t0), error: String(e) }));
    },
  },
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !isOffscreenRequest(message)) return false;
  handler.handle(message).then(sendResponse);
  return true;
});
