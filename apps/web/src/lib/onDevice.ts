// Gemini Nano availability without loading Firebase (the landing page and the model tag only need this).
// lib/firebase.ts uses the same options for its ONLY_ON_DEVICE / PREFER_ON_DEVICE models, so both agree.

export type ModelStatus = "unavailable" | "downloadable" | "downloading" | "available";

export const onDeviceCreate = {
  expectedInputs: [{ type: "text" as const, languages: ["en"] }],
  expectedOutputs: [{ type: "text" as const, languages: ["en"] }],
};

/** Screenshot check: text + image in. */
export const onDeviceImageCreate = {
  expectedInputs: [{ type: "text" as const, languages: ["en"] }, { type: "image" as const }],
  expectedOutputs: [{ type: "text" as const, languages: ["en"] }],
};

declare const LanguageModel: { availability(opts?: object): Promise<ModelStatus> } | undefined;

export async function onDeviceStatus(): Promise<ModelStatus> {
  try {
    if (typeof LanguageModel === "undefined") return "unavailable";
    return await LanguageModel.availability(onDeviceCreate);
  } catch {
    return "unavailable";
  }
}

/** Can this laptop read images on-device? (LanguageModel.availability with image input.) */
export async function onDeviceImageStatus(): Promise<ModelStatus> {
  try {
    if (typeof LanguageModel === "undefined") return "unavailable";
    return await LanguageModel.availability(onDeviceImageCreate);
  } catch {
    return "unavailable";
  }
}
