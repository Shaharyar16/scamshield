// Gemini Nano (Chrome Prompt API) helpers with no Firebase import, usable from any extension page.

import type { ModelStatus } from "./messages.ts";
import { DOWNLOAD_KEY } from "./stats.ts";

/** Must match the createOptions passed to Firebase AI Logic so our availability check agrees with the SDK's. */
export const onDeviceCreate = {
  expectedInputs: [{ type: "text" as const, languages: ["en"] }],
  expectedOutputs: [{ type: "text" as const, languages: ["en"] }],
};

interface DownloadMonitor {
  addEventListener(type: "downloadprogress", cb: (e: { loaded: number }) => void): void;
}
interface LanguageModelStatic {
  availability(opts?: object): Promise<ModelStatus>;
  create(opts?: object & { monitor?: (m: DownloadMonitor) => void }): Promise<{ destroy(): void }>;
}
declare const LanguageModel: LanguageModelStatic | undefined;

export async function onDeviceStatus(): Promise<ModelStatus> {
  try {
    if (typeof LanguageModel === "undefined") return "unavailable";
    return await LanguageModel.availability(onDeviceCreate);
  } catch {
    return "unavailable";
  }
}

/**
 * Starts (or joins) the Gemini Nano download. Needs a user click (transient activation) in a page;
 * it can't run in the offscreen document. Progress is saved to chrome.storage.local for the popup.
 */
export async function startModelDownload(onProgress?: (loaded: number) => void): Promise<ModelStatus> {
  if (typeof LanguageModel === "undefined") return "unavailable";
  const save = (progress: number) => chrome.storage.local.set({ [DOWNLOAD_KEY]: { progress, at: Date.now() } });
  const session = await LanguageModel.create({
    ...onDeviceCreate,
    monitor(m) {
      m.addEventListener("downloadprogress", (e) => {
        onProgress?.(e.loaded);
        void save(e.loaded);
      });
    },
  });
  session.destroy();
  await save(1);
  return onDeviceStatus();
}
