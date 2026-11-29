// Gemini Nano availability for this browser, shared by every component through one small store
// (one poller, one download), read with useSyncExternalStore.
//
// Prompt API facts used here (checked against developer.chrome.com/docs/ai/prompt-api and
// /docs/ai/inform-users-of-model-download on 2026-11-29):
// - LanguageModel.availability(opts) -> "unavailable" | "downloadable" | "downloading" | "available".
//   Pass the same options you will use for prompts (firebase.ts' onDeviceStatus() does).
// - LanguageModel.create({ monitor(m) { m.addEventListener("downloadprogress", e => e.loaded /* 0..1 */) } })
//   starts the download. It needs user activation (call it from a click handler), otherwise it rejects
//   with NotAllowedError. After loaded === 1 the model is still being unpacked: show an indeterminate state.
import { useSyncExternalStore } from "react";
import type { ModelStatus } from "../lib/onDevice";

export type { ModelStatus };

export interface ModelStatusState {
  /** "checking" only until the first availability() answer. */
  status: ModelStatus | "checking";
  /** 0..1 while we are monitoring a download we started; null when unknown (e.g. Chrome started it). */
  progress: number | null;
  /** Plain-language reason the last download attempt failed. */
  error: string | null;
}

const POLL_MS = 5000;


interface DownloadMonitor {
  addEventListener(type: "downloadprogress", cb: (e: { loaded: number; total?: number }) => void): void;
}
interface LanguageModelLike {
  create(opts: object & { monitor?: (m: DownloadMonitor) => void }): Promise<{ destroy?: () => void }>;
}

let state: ModelStatusState = { status: "checking", progress: null, error: null };
const listeners = new Set<() => void>();
let pollTimer: ReturnType<typeof setTimeout> | undefined;
let started = false;
let downloading = false;

function set(patch: Partial<ModelStatusState>) {
  const next = { ...state, ...patch };
  if (next.status === state.status && next.progress === state.progress && next.error === state.error) return;
  state = next;
  listeners.forEach((l) => l());
}

/** Loaded lazily so the landing page doesn't wait for the Firebase SDK. */
async function readStatus(): Promise<ModelStatus> {
  const { onDeviceStatus } = await import("../lib/onDevice");
  return onDeviceStatus();
}

async function refresh() {
  clearTimeout(pollTimer);
  let status: ModelStatus;
  try {
    status = await readStatus();
  } catch {
    status = "unavailable";
  }
  // While our own download runs, the monitor is the source of truth for progress.
  set({ status: downloading && status !== "available" ? "downloading" : status, ...(status === "available" ? { progress: 1 } : {}) });
  if (state.status === "downloading") pollTimer = setTimeout(refresh, POLL_MS);
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  void refresh();
  // Cheap re-checks when the user comes back (Chrome may have finished the download meanwhile).
  window.addEventListener("focus", () => void refresh());
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void refresh());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  start();
  return () => listeners.delete(cb);
}

/**
 * Starts the Gemini Nano download and reports progress. Must be called from a click (or other
 * user-activation) handler. Resolves when the model is ready or the attempt failed.
 */
export async function startDownload(): Promise<void> {
  const LM = (globalThis as { LanguageModel?: LanguageModelLike }).LanguageModel;
  if (!LM) {
    set({ status: "unavailable", error: "This browser can’t run Gemini Nano." });
    return;
  }
  if (downloading) return;
  downloading = true;
  set({ status: "downloading", progress: 0, error: null });
  pollTimer = setTimeout(refresh, POLL_MS);
  try {
    // Same create options the SDK uses (lib/firebase.ts), so we download the model it will use.
    // Imported lazily to keep Firebase out of the landing chunk; it is already loaded by readStatus(),
    // so this resolves at once and the click's user activation is still valid.
    const { onDeviceCreate } = await import("../lib/onDevice");
    const session = await LM.create({
      ...onDeviceCreate,
      monitor(m) {
        m.addEventListener("downloadprogress", (e) => {
          const total = e.total && e.total > 0 ? e.total : 1;
          set({ status: "downloading", progress: Math.max(0, Math.min(1, e.loaded / total)) });
        });
      },
    });
    session.destroy?.();
    downloading = false;
    set({ progress: 1 });
  } catch (err) {
    downloading = false;
    const name = (err as { name?: string } | null)?.name;
    set({
      progress: null,
      error:
        name === "NotAllowedError"
          ? "Chrome needs a click to start the download. Press the button again."
          : name === "QuotaExceededError"
            ? "There isn’t enough free space on this laptop for the model."
            : "The download didn’t start. Try again in a moment.",
    });
  }
  await refresh();
}

/** Re-reads availability now (e.g. after a check failed on device). */
export const refreshModelStatus = () => refresh();

const getSnapshot = () => state;

/** Current status outside React (e.g. when building check options). */
export const getModelStatus = (): ModelStatusState["status"] => state.status;

/** Current Gemini Nano status for this browser, plus `startDownload()` for a click handler. */
export function useModelStatus(): ModelStatusState & { startDownload: () => Promise<void>; refresh: () => Promise<void> } {
  const s = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return { ...s, startDownload, refresh: refreshModelStatus };
}
