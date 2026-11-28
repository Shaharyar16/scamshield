// Firebase setup + the model adapters that packages/core uses.
// API names verified against firebase@13.4.0 (@firebase/ai 3.1.0) typings and source on 2026-11-29:
//   InferenceMode.{PREFER_ON_DEVICE, ONLY_ON_DEVICE, ONLY_IN_CLOUD, PREFER_IN_CLOUD}
//   HybridParams { mode, onDeviceParams: { createOptions, promptOptions: { responseConstraint } }, inCloudParams }
//   response.inferenceSource: InferenceSource.ON_DEVICE ("on_device") | IN_CLOUD ("in_cloud")
//   generationConfig.responseJsonSchema (plain JSON Schema) + responseMimeType "application/json"
// Docs: https://firebase.google.com/docs/ai-logic/hybrid/web/get-started

import { initializeApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider, CustomProvider } from "firebase/app-check";
import { getAuth, signInAnonymously } from "firebase/auth";
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, InferenceSource, type GenerativeModel } from "firebase/ai";
import { verdictSchema, secondOpinionSchema, type ModelAdapters } from "@scamshield/core";

const env = import.meta.env;

export const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
});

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
export const appCheckMode: AppCheckMode = siteKey ? "recaptcha-enterprise" : appCheckDebug ? "debug" : "off";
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

/** Cloud models. Hybrid default in the SDK is gemini-3.5-flash-lite. */
export const CLOUD_MODEL_FAST = "gemini-3.5-flash-lite";
export const CLOUD_MODEL_DEEP = "gemini-3.5-flash";

export const onDeviceCreate = {
  expectedInputs: [{ type: "text" as const, languages: ["en"] }],
  expectedOutputs: [{ type: "text" as const, languages: ["en"] }],
};

const jsonCloud = (model: string, schema: object) => ({
  model,
  generationConfig: { responseMimeType: "application/json", responseJsonSchema: schema as Record<string, unknown> },
});

const caches = { device: new WeakMap<object, GenerativeModel>(), hybrid: new WeakMap<object, GenerativeModel>(), cloud: new WeakMap<object, GenerativeModel>() };
function model(kind: keyof typeof caches, schema: object, make: () => GenerativeModel): GenerativeModel {
  let m = caches[kind].get(schema);
  if (!m) caches[kind].set(schema, (m = make()));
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

/** PREFER_ON_DEVICE: may run in the cloud. Masked text only. */
const hybridModel = (schema: object) =>
  model("hybrid", schema, () =>
    getGenerativeModel(ai, {
      mode: InferenceMode.PREFER_ON_DEVICE,
      onDeviceParams: { createOptions: onDeviceCreate, promptOptions: { responseConstraint: schema } },
      inCloudParams: jsonCloud(CLOUD_MODEL_FAST, schema),
    }),
  );

/** ONLY_IN_CLOUD: masked second opinions. */
const cloudModel = (schema: object) =>
  model("cloud", schema, () =>
    getGenerativeModel(ai, { mode: InferenceMode.ONLY_IN_CLOUD, inCloudParams: jsonCloud(CLOUD_MODEL_DEEP, schema) }),
  );

export type ModelStatus = "unavailable" | "downloadable" | "downloading" | "available";

declare const LanguageModel: { availability(opts?: object): Promise<ModelStatus> } | undefined;

/** Same options the SDK uses for its own availability check, so both agree. */
export async function onDeviceStatus(): Promise<ModelStatus> {
  try {
    if (typeof LanguageModel === "undefined") return "unavailable";
    return await LanguageModel.availability(onDeviceCreate);
  } catch {
    return "unavailable";
  }
}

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
  runHybrid: async (prompt, schema) => {
    const res = await hybridModel(schema).generateContent(prompt);
    return { text: res.response.text(), ranOnDevice: res.response.inferenceSource === InferenceSource.ON_DEVICE };
  },
  runCloud: async (prompt, schema) => {
    const res = await cloudModel(schema).generateContent(prompt);
    return { text: res.response.text() };
  },
};

export { verdictSchema, secondOpinionSchema };
