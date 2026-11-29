import { useEffect, useState, useSyncExternalStore } from "react";
import { PrivacyViolation, maskText, type ModelAdapters } from "@scamshield/core";
import { configureCheckSession, getSession, subscribeSession, type CheckSession } from "../lib/checkSession";
import { buildCheckOptions } from "../lib/checkOptions";
import { getConfig } from "../lib/config";
import { readSettings } from "../lib/settings";
import { getModelStatus } from "./useModelStatus";

/**
 * DEV only: `?simulate=device-error | cloud-error | busy | privacy | slow` makes the real adapters fail or lag,
 * so every error state can be reached and screenshotted. Stripped from production builds.
 */
async function devSimulate(adapters: ModelAdapters): Promise<ModelAdapters> {
  if (!import.meta.env.DEV || typeof location === "undefined") return adapters;
  const mode = new URLSearchParams(location.search).get("simulate");
  if (!mode) return adapters;
  if (mode === "privacy") throw new PrivacyViolation("Simulated masking failure (dev)");
  const fail = (msg: string) => async (): Promise<never> => {
    await new Promise((r) => setTimeout(r, 1500));
    throw new Error(msg);
  };
  const slow = <A extends unknown[], R>(fn: (...a: A) => Promise<R>) => async (...a: A) => {
    await new Promise((r) => setTimeout(r, 15000));
    return fn(...a);
  };
  return {
    ...adapters,
    // Simulated runs use the single (non-streamed) on-device call, so the failure or delay applies to it.
    runOnDeviceStream: undefined,
    runOnDevice: mode === "device-error" ? fail("simulated on-device failure") : mode === "slow" ? slow(adapters.runOnDevice) : adapters.runOnDevice,
    runHybrid: mode === "cloud-error" ? fail("simulated network failure") : mode === "slow" ? slow(adapters.runHybrid) : adapters.runHybrid,
    runCloud: mode === "busy" ? fail("[429] Resource exhausted (simulated)") : mode === "cloud-error" ? fail("simulated network failure") : adapters.runCloud,
  };
}

/** No models at all (offline and Firebase not loaded yet). Every model call fails; nothing can be sent. */
const OFFLINE_ADAPTERS: ModelAdapters = {
  isOnDeviceAvailable: async () => false,
  runOnDevice: async () => {
    throw new Error("offline: model not loaded");
  },
  runHybrid: async () => {
    throw new Error("offline: model not loaded");
  },
  runCloud: async () => {
    throw new Error("offline: model not loaded");
  },
};

// Real dependencies for the browser. Firebase is loaded lazily on the first check.
let fbNames: (() => { fast: string; deep: string }) | null = null;
configureCheckSession({
  loadAdapters: async () => {
    let fb: typeof import("../lib/firebase");
    try {
      fb = await import("../lib/firebase");
    } catch (e) {
      // Offline before the first check: the Firebase chunk can't be fetched. Fall back to the quick look
      // (the router stops there because no model is available) instead of a generic error.
      if (typeof navigator !== "undefined" && navigator.onLine === false) return OFFLINE_ADAPTERS;
      throw e;
    }
    fbNames = fb.cloudModelNames;
    return devSimulate(fb.adapters);
  },
  // Live Remote Config names (cloud_model_fast / cloud_model_deep) at the time of the call.
  cloudModels: () => {
    const n = fbNames?.();
    return n ? { hybrid: n.fast, cloud: n.deep } : {};
  },
  // Local-only history (IndexedDB). Records are masked by toHistoryRecord.
  // Family circle: a masked alert when this browser is a linked laptop and the verdict is scam (no-op otherwise).
  onCompleted: (text, out) => {
    void import("../lib/family").then((f) => f.sendFamilyAlert(text, out, "web")).catch(() => undefined);
  },
  saveHistory: async (text, out, replaceId) => {
    const h = await import("../lib/history");
    const rec = h.toHistoryRecord(out.result, text, out.names, "web", "text");
    return h.saveCheck(replaceId ? { ...rec, id: replaceId } : rec);
  },
  updateHistory: async (id, op, names) => {
    const h = await import("../lib/history");
    await h.updateCheck(id, { secondOpinionTitle: maskText(op.title, [...names]).masked, stage: 2 });
  },
  getOptions: () => buildCheckOptions(getConfig(), readSettings(), getModelStatus(), typeof navigator === "undefined" ? true : navigator.onLine),
});

export function useCheckSession(): CheckSession | null {
  return useSyncExternalStore(subscribeSession, getSession, getSession);
}

/** Seconds since `since` (Date.now() value), updated every second while `active`. */
export function useElapsed(since: number | undefined, active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active, since]);
  return since ? Math.max(0, Math.floor((now - since) / 1000)) : 0;
}

/** navigator.onLine, live. */
export function useOnline(): boolean {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener("online", cb);
      window.addEventListener("offline", cb);
      return () => {
        window.removeEventListener("online", cb);
        window.removeEventListener("offline", cb);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}
