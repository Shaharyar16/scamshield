import { useEffect, useState, useSyncExternalStore } from "react";
import { PrivacyViolation, type ModelAdapters } from "@scamshield/core";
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
    runOnDevice: mode === "device-error" ? fail("simulated on-device failure") : mode === "slow" ? slow(adapters.runOnDevice) : adapters.runOnDevice,
    runHybrid: mode === "cloud-error" ? fail("simulated network failure") : mode === "slow" ? slow(adapters.runHybrid) : adapters.runHybrid,
    runCloud: mode === "busy" ? fail("[429] Resource exhausted (simulated)") : mode === "cloud-error" ? fail("simulated network failure") : adapters.runCloud,
  };
}

// Real dependencies for the browser. Firebase is loaded lazily on the first check.
let cloudModels: { hybrid?: string; cloud?: string } = {};
configureCheckSession({
  loadAdapters: async () => {
    const fb = await import("../lib/firebase");
    cloudModels = { hybrid: fb.CLOUD_MODEL_FAST, cloud: fb.CLOUD_MODEL_DEEP };
    return devSimulate(fb.adapters);
  },
  cloudModels: () => cloudModels,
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
