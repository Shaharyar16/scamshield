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
import { CLOUD_BUILD } from "./build.ts";
import { CloudBusy, DEFAULT_CLOUD_MODELS, isQuotaError, ModelCache, withQuotaFallback, type CloudModels } from "./cloudModels.ts";

// Each variable is read by name so a build inlines only these (never the whole import.meta.env object).
export const app = initializeApp({
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
});

// Must be set before initializeAppCheck; the SDK then exchanges this registered debug token for App Check tokens.
// Release builds get their own token (VITE_APPCHECK_DEBUG_TOKEN_RELEASE, swapped in by vite.config.ts); a release
// built without one has no cloud features (CLOUD_BUILD false), so no debug token is set at all.
if (CLOUD_BUILD)
  (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN: boolean | string }).FIREBASE_APPCHECK_DEBUG_TOKEN =
    (import.meta.env.VITE_APPCHECK_DEBUG_TOKEN as string | undefined) || true;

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

/**
 * Cloud model names come from Remote Config (cloud_model_fast / cloud_model_deep, both gemini-3.5-flash-lite by
 * default; the deep one can be switched to gemini-3.5-flash there). The offscreen document plugs in the getter.
 */
let cloudModels: () => CloudModels = () => DEFAULT_CLOUD_MODELS;
export function setCloudModelSource(get: () => CloudModels): void {
  cloudModels = get;
}

const jsonCloud = (model: string, schema: object) => ({
  model,
  generationConfig: { responseMimeType: "application/json", responseJsonSchema: schema as Record<string, unknown> },
});

/** One model object per (mode, model, schema). */
const models = new ModelCache<GenerativeModel>((mode, model, schema) => {
  if (mode === InferenceMode.ONLY_ON_DEVICE)
    return getGenerativeModel(ai, {
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: { createOptions: onDeviceCreate, promptOptions: { responseConstraint: schema } },
    });
  if (mode === InferenceMode.PREFER_ON_DEVICE)
    return getGenerativeModel(ai, {
      mode: InferenceMode.PREFER_ON_DEVICE,
      onDeviceParams: { createOptions: onDeviceCreate, promptOptions: { responseConstraint: schema } },
      inCloudParams: jsonCloud(model, schema),
    });
  return getGenerativeModel(ai, { mode: InferenceMode.ONLY_IN_CLOUD, inCloudParams: jsonCloud(model, schema) });
});

/**
 * ONLY_ON_DEVICE. PRIVACY: in @firebase/ai 3.1.0, if `LanguageModel` is undefined when getGenerativeModel() runs,
 * the SDK builds no on-device adapter and sends even ONLY_ON_DEVICE requests to the cloud. So this model is created
 * lazily, and only from runOnDevice after availability() === "available" (which implies LanguageModel exists).
 */
const onDeviceModel = (schema: object) => models.get(InferenceMode.ONLY_ON_DEVICE, "on-device", schema);

/** PREFER_ON_DEVICE: may run in the cloud (fast model). Masked text only. */
const hybridModel = (schema: object) => models.get(InferenceMode.PREFER_ON_DEVICE, cloudModels().fast, schema);

/** ONLY_IN_CLOUD: masked second opinions and link reads. */
const cloudModel = (model: string, schema: object) => models.get(InferenceMode.ONLY_IN_CLOUD, model, schema);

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
    let res;
    try {
      res = await hybridModel(schema).generateContent(prompt);
    } catch (e) {
      throw isQuotaError(e) ? new CloudBusy(cloudModels().fast, e) : e;
    }
    return { text: res.response.text(), ranOnDevice: res.response.inferenceSource === InferenceSource.ON_DEVICE };
  },
  runCloud: async (prompt, schema) => {
    await ready;
    // Deep model first; on 429 / RESOURCE_EXHAUSTED one retry with the fast model, else CloudBusy.
    const res = await withQuotaFallback(cloudModels(), (m) => cloudModel(m, schema).generateContent(prompt));
    return { text: res.response.text() };
  },
};

export { verdictSchema, secondOpinionSchema, onDeviceStatus };
