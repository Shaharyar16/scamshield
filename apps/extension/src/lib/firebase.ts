// Firebase setup + the model adapters for packages/core. IMPORTED ONLY BY THE OFFSCREEN DOCUMENT.
// Mirrors apps/web/src/lib/firebase.ts (API names verified there against firebase@13.4.0 / @firebase/ai 3.1.0):
//   InferenceMode.{ONLY_ON_DEVICE, PREFER_ON_DEVICE, ONLY_IN_CLOUD}, HybridParams.onDeviceParams.promptOptions.responseConstraint,
//   generationConfig.responseJsonSchema + responseMimeType, response.inferenceSource === InferenceSource.ON_DEVICE.
// Extension differences:
//   - Auth comes from "firebase/auth/web-extension": the default build references remote scripts (gapi/reCAPTCHA
//     for popup/redirect sign-in), which MV3 forbids. Anonymous sign-in works with the web-extension build.
//   - App Check: reCAPTCHA cannot run in an extension, so we always use the debug-token flow
//     (debug tokens are accepted by the judges). The CustomProvider is a placeholder that is never called.

import { initializeApp } from "firebase/app";
import { CustomProvider, getToken, initializeAppCheck } from "firebase/app-check";
import { getAuth, signInAnonymously } from "firebase/auth/web-extension";
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, InferenceSource, type GenerativeModel } from "firebase/ai";
import { verdictSchema, secondOpinionSchema, type ModelAdapters } from "@scamshield/core";
import { onDeviceCreate, onDeviceStatus } from "./model.ts";

const env = import.meta.env;

export const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
});

// Must be set before initializeAppCheck; the SDK then exchanges this registered debug token for App Check tokens.
(self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN: boolean | string }).FIREBASE_APPCHECK_DEBUG_TOKEN =
  (env.VITE_APPCHECK_DEBUG_TOKEN as string | undefined) || true;

export const appCheck = initializeAppCheck(app, {
  provider: new CustomProvider({ getToken: () => Promise.reject(new Error("App Check in the extension uses the debug token flow")) }),
  isTokenAutoRefreshEnabled: true,
});

export const auth = getAuth(app);
export const ready: Promise<void> = signInAnonymously(auth).then(
  () => undefined,
  (e) => console.warn("Anonymous sign-in failed", e),
);

const ai = getAI(app, { backend: new GoogleAIBackend() });

/** Cloud models. Hybrid default in the SDK is gemini-3.5-flash-lite. */
export const CLOUD_MODEL_FAST = "gemini-3.5-flash-lite";
export const CLOUD_MODEL_DEEP = "gemini-3.5-flash";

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
 * ONLY_ON_DEVICE. PRIVACY: in @firebase/ai 3.1.0, if `LanguageModel` is undefined when getGenerativeModel() runs,
 * the SDK builds no on-device adapter and sends even ONLY_ON_DEVICE requests to the cloud. So this model is created
 * lazily, and only from runOnDevice after availability() === "available" (which implies LanguageModel exists).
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

/** Auth + App Check health, for the popup's status and for end-to-end checks. */
export async function cloudStatus(): Promise<{ auth: boolean; appCheck: boolean; error?: string }> {
  await ready;
  try {
    const t = await getToken(appCheck);
    return { auth: !!auth.currentUser, appCheck: !!t.token };
  } catch (e) {
    return { auth: !!auth.currentUser, appCheck: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export const adapters: ModelAdapters = {
  isOnDeviceAvailable: async () => (await onDeviceStatus()) === "available",
  runOnDevice: async (prompt, schema) => {
    // Guard at call time, before any SDK call: raw text must never reach a path that can run in the cloud.
    if ((await onDeviceStatus()) !== "available") throw new Error("on-device unavailable");
    const res = await onDeviceModel(schema).generateContent(prompt);
    if (res.response.inferenceSource !== InferenceSource.ON_DEVICE) {
      console.error("PRIVACY: ONLY_ON_DEVICE request did not run on-device", res.response.inferenceSource);
      throw new Error("on-device call did not run on-device");
    }
    return { text: res.response.text() };
  },
  runHybrid: async (prompt, schema) => {
    await ready;
    const res = await hybridModel(schema).generateContent(prompt);
    return { text: res.response.text(), ranOnDevice: res.response.inferenceSource === InferenceSource.ON_DEVICE };
  },
  runCloud: async (prompt, schema) => {
    await ready;
    const res = await cloudModel(schema).generateContent(prompt);
    return { text: res.response.text() };
  },
};

export { verdictSchema, secondOpinionSchema, onDeviceStatus };
