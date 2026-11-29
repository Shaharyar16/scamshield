// Firebase setup + the model adapters that packages/core uses.
// API names verified against firebase@13.4.0 (@firebase/ai 3.1.0) typings and source on 2026-11-29:
//   InferenceMode.{PREFER_ON_DEVICE, ONLY_ON_DEVICE, ONLY_IN_CLOUD, PREFER_IN_CLOUD}
//   HybridParams { mode, onDeviceParams: { createOptions, promptOptions: { responseConstraint } }, inCloudParams }
//   response.inferenceSource: InferenceSource.ON_DEVICE ("on_device") | IN_CLOUD ("in_cloud")
//   generationConfig.responseJsonSchema (plain JSON Schema) + responseMimeType "application/json"
// Docs: https://firebase.google.com/docs/ai-logic/hybrid/web/get-started

import { app } from "./firebaseApp";
import { onDeviceCreate, onDeviceImageCreate, onDeviceImageStatus, onDeviceStatus, type ModelStatus } from "./onDevice";
import { initializeAppCheck, ReCaptchaEnterpriseProvider, CustomProvider } from "firebase/app-check";
import { getAuth, signInAnonymously } from "firebase/auth";
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, InferenceSource, type GenerativeModel } from "firebase/ai";
import { verdictSchema, secondOpinionSchema, type ModelAdapters } from "@scamshield/core";
import { LITE_MODEL, withQuotaFallback } from "./cloudFallback";
import { getConfig } from "./config";

const env = import.meta.env;

export { app };

// App Check. Must be set up before any AI call.
// - Dev / extension: debug provider (VITE_APPCHECK_DEBUG=true + registered VITE_APPCHECK_DEBUG_TOKEN).
// - Hosted: reCAPTCHA Enterprise when VITE_RECAPTCHA_ENTERPRISE_SITE_KEY is set.
// - Hosted without a site key: App Check is NOT initialized (enforcement is off) — the debug token
//   must never ship in a public bundle (apps/web/.env.production.local blanks it for builds).
const siteKey = (env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY as string | undefined) || "";
const appCheckDebug = env.VITE_APPCHECK_DEBUG === "true";
if (appCheckDebug) {
  (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN: boolean | string }).FIREBASE_APPCHECK_DEBUG_TOKEN =
    (env.VITE_APPCHECK_DEBUG_TOKEN as string | undefined) || true;
}
export type AppCheckMode = "recaptcha-enterprise" | "debug" | "off";
// QA1-P2-24: when the debug token is set, the SDK exchanges it instead of using reCAPTCHA, so report "debug".
export const appCheckMode: AppCheckMode = appCheckDebug ? "debug" : siteKey ? "recaptcha-enterprise" : "off";
export const appCheck =
  appCheckMode === "off"
    ? null
    : initializeAppCheck(app, {
        provider: siteKey
          ? new ReCaptchaEnterpriseProvider(siteKey)
          : // Never called in debug mode; the SDK exchanges the debug token instead.
            new CustomProvider({ getToken: () => Promise.reject(new Error("No App Check site key configured")) }),
        isTokenAutoRefreshEnabled: true,
      });
if (appCheckMode === "off") console.info("App Check not initialized: no site key configured for this build.");

export const auth = getAuth(app);
export const ready = signInAnonymously(auth).catch((e) => console.warn("Anonymous sign-in failed", e));

const ai = getAI(app, { backend: new GoogleAIBackend() });

/**
 * Cloud models come from Remote Config (cloud_model_fast / cloud_model_deep), both gemini-3.5-flash-lite by
 * default: the free tier's gemini-3.5-flash quota is ~20 requests a day. On a 429 the deep model is retried
 * once with the fast one (lib/cloudFallback.ts). These constants are the built-in defaults.
 */
export const CLOUD_MODEL_FAST = LITE_MODEL;
export const CLOUD_MODEL_DEEP = LITE_MODEL;
export function cloudModelNames(): { fast: string; deep: string } {
  const c = getConfig();
  return { fast: c.cloudModelFast || CLOUD_MODEL_FAST, deep: c.cloudModelDeep || CLOUD_MODEL_DEEP };
}
/** The model that answered the last cloud call (after any quota fallback), for the log. */
export const lastCloudModel: { hybrid?: string; cloud?: string } = {};

export { onDeviceCreate, onDeviceImageCreate, onDeviceImageStatus, onDeviceStatus, type ModelStatus };

const jsonCloud = (model: string, schema: object) => ({
  model,
  generationConfig: { responseMimeType: "application/json", responseJsonSchema: schema as Record<string, unknown> },
});

// Models are cached per kind + cloud model name + schema (Remote Config can switch the model name live).
const caches = new Map<string, WeakMap<object, GenerativeModel>>();
function model(kind: "device" | "hybrid" | "cloud", schema: object, make: () => GenerativeModel, name = ""): GenerativeModel {
  const key = `${kind}|${name}`;
  let bySchema = caches.get(key);
  if (!bySchema) caches.set(key, (bySchema = new WeakMap()));
  let m = bySchema.get(schema);
  if (!m) bySchema.set(schema, (m = make()));
  return m;
}

/**
 * ONLY_ON_DEVICE. Caveat verified in @firebase/ai 3.1.0 source: if `LanguageModel` is undefined when
 * getGenerativeModel() runs, the SDK builds NO on-device adapter and sends even ONLY_ON_DEVICE requests
 * to the cloud. So `runOnDevice` checks availability right before every call, creates this model lazily,
 * and refuses any response whose inferenceSource isn't on-device.
 */
const onDeviceModel = (schema: object) =>
  model("device", schema, () =>
    getGenerativeModel(ai, {
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: { createOptions: onDeviceCreate, promptOptions: { responseConstraint: schema } },
    }),
  );

/** ONLY_ON_DEVICE with image input. Same lazy-creation + inferenceSource guard as onDeviceModel. */
const onDeviceImageModel = (schema: object) =>
  model(
    "device",
    schema,
    () =>
      getGenerativeModel(ai, {
        mode: InferenceMode.ONLY_ON_DEVICE,
        onDeviceParams: { createOptions: onDeviceImageCreate, promptOptions: { responseConstraint: schema } },
      }),
    "image",
  );

/** PREFER_ON_DEVICE: may run in the cloud. Masked text only. */
const hybridModel = (schema: object, name: string) =>
  model(
    "hybrid",
    schema,
    () =>
      getGenerativeModel(ai, {
        mode: InferenceMode.PREFER_ON_DEVICE,
        onDeviceParams: { createOptions: onDeviceCreate, promptOptions: { responseConstraint: schema } },
        inCloudParams: jsonCloud(name, schema),
      }),
    name,
  );

/** ONLY_IN_CLOUD: masked second opinions. */
const cloudModel = (schema: object, name: string) =>
  model("cloud", schema, () => getGenerativeModel(ai, { mode: InferenceMode.ONLY_IN_CLOUD, inCloudParams: jsonCloud(name, schema) }), name);

export class OnDeviceUnavailable extends Error {
  constructor() {
    super("On-device model is not available right now.");
  }
}

export const adapters: ModelAdapters = {
  isOnDeviceAvailable: async () => (await onDeviceStatus()) === "available",
  runOnDevice: async (prompt, schema) => {
    // Raw text: must never leave the device. Guard BEFORE the SDK sees it.
    if ((await onDeviceStatus()) !== "available") throw new OnDeviceUnavailable();
    const res = await onDeviceModel(schema).generateContent(prompt);
    if (res.response.inferenceSource !== InferenceSource.ON_DEVICE) {
      console.error("Privacy guard: ONLY_ON_DEVICE response did not come from the device; discarded.");
      throw new OnDeviceUnavailable();
    }
    return { text: res.response.text() };
  },
  // Phase 8: the same ONLY_ON_DEVICE model and guards, streamed (SDK: ChromeAdapterImpl.generateContentStream →
  // LanguageModel promptStreaming; every chunk carries inferenceSource). Core reads the verdict from the first
  // tokens and shows it while Nano is still writing the red flags and advice.
  runOnDeviceStream: async (prompt, schema, onText) => {
    if ((await onDeviceStatus()) !== "available") throw new OnDeviceUnavailable();
    const res = await onDeviceModel(schema).generateContentStream(prompt);
    let text = "";
    for await (const chunk of res.stream) {
      if (chunk.inferenceSource !== InferenceSource.ON_DEVICE) {
        console.error("Privacy guard: ONLY_ON_DEVICE stream did not come from the device; discarded.");
        throw new OnDeviceUnavailable();
      }
      text += chunk.text();
      onText(text);
    }
    const full = await res.response;
    if (full.inferenceSource !== InferenceSource.ON_DEVICE) throw new OnDeviceUnavailable();
    return { text: full.text() || text };
  },
  // Screenshots: images can't be masked, so they ONLY ever run on this laptop. No hybrid/cloud path exists.
  isOnDeviceImageAvailable: async () => (await onDeviceImageStatus()) === "available",
  runOnDeviceImage: async (prompt, image, schema) => {
    if ((await onDeviceImageStatus()) !== "available") throw new OnDeviceUnavailable();
    const res = await onDeviceImageModel(schema).generateContent([prompt, { type: "inlineData" as const, inlineData: { mimeType: image.mimeType, data: image.base64 } }]);
    if (res.response.inferenceSource !== InferenceSource.ON_DEVICE) {
      console.error("Privacy guard: image response did not come from the device; discarded.");
      throw new OnDeviceUnavailable();
    }
    return { text: res.response.text() };
  },
  // Both receive masked text only (core masks before calling). A quota retry re-sends the same masked prompt.
  runHybrid: async (prompt, schema) => {
    const { fast } = cloudModelNames();
    const r = await withQuotaFallback(fast, LITE_MODEL, (name) => hybridModel(schema, name).generateContent(prompt));
    const ranOnDevice = r.value.response.inferenceSource === InferenceSource.ON_DEVICE;
    if (!ranOnDevice) lastCloudModel.hybrid = r.model;
    return { text: r.value.response.text(), ranOnDevice };
  },
  runCloud: async (prompt, schema) => {
    const { fast, deep } = cloudModelNames();
    const r = await withQuotaFallback(deep, fast, (name) => cloudModel(schema, name).generateContent(prompt));
    lastCloudModel.cloud = r.model;
    return { text: r.value.response.text() };
  },
};

export { verdictSchema, secondOpinionSchema };
