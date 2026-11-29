// Phase 8: the streamed ONLY_ON_DEVICE verdict call (core ModelAdapters.runOnDeviceStream), for the offscreen document.
// Same SDK model setup and guards as runOnDevice in lib/firebase.ts (Firebase AI Logic, InferenceMode.ONLY_ON_DEVICE,
// availability checked right before the call, model created lazily, every chunk must say inferenceSource on_device),
// but through generateContentStream, so core can show Gemini Nano's verdict while it is still writing the details.
// @firebase/ai 3.1.0: ChromeAdapterImpl.generateContentStream → LanguageModel promptStreaming (verified in source).

import type { FirebaseApp } from "firebase/app";
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, InferenceSource, type GenerativeModel } from "firebase/ai";
import type { ModelAdapters } from "@scamshield/core";
import { onDeviceCreate, onDeviceStatus } from "../lib/model.ts";

type StreamFn = NonNullable<ModelAdapters["runOnDeviceStream"]>;

/** Minimal slice of the SDK's stream result we use (also lets tests pass a fake). */
export interface StreamingModel {
  generateContentStream(prompt: string): Promise<{
    stream: AsyncIterable<{ inferenceSource?: string; text(): string }>;
    response: Promise<{ inferenceSource?: string; text(): string }>;
  }>;
}

/**
 * Builds runOnDeviceStream. `status` and `model` are injectable for tests; production uses Chrome's availability and
 * one lazily created ONLY_ON_DEVICE GenerativeModel per schema object.
 */
export function createOnDeviceStream(deps: { status?: () => Promise<string>; model: (schema: object) => StreamingModel }): StreamFn {
  const status = deps.status ?? onDeviceStatus;
  return async (prompt, schema, onText) => {
    // Raw text: guard BEFORE the SDK sees it (no LanguageModel = the SDK would go to the cloud even in ONLY_ON_DEVICE).
    if ((await status()) !== "available") throw new Error("on-device unavailable");
    const res = await deps.model(schema).generateContentStream(prompt);
    let text = "";
    for await (const chunk of res.stream) {
      if (chunk.inferenceSource !== InferenceSource.ON_DEVICE) {
        console.error("PRIVACY: ONLY_ON_DEVICE stream did not run on-device", chunk.inferenceSource);
        throw new Error("on-device call did not run on-device");
      }
      text += chunk.text();
      onText(text);
    }
    const full = await res.response;
    if (full.inferenceSource !== InferenceSource.ON_DEVICE) throw new Error("on-device call did not run on-device");
    return { text: full.text() || text };
  };
}

/** Production: one ONLY_ON_DEVICE model per schema, created on first use (after availability said "available"). */
export function onDeviceStreamFor(app: FirebaseApp): StreamFn {
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  const models = new WeakMap<object, GenerativeModel>();
  return createOnDeviceStream({
    model: (schema) => {
      let m = models.get(schema);
      if (!m) {
        m = getGenerativeModel(ai, {
          mode: InferenceMode.ONLY_ON_DEVICE,
          onDeviceParams: { createOptions: onDeviceCreate, promptOptions: { responseConstraint: schema } },
        });
        models.set(schema, m);
      }
      return m as unknown as StreamingModel;
    },
  });
}
