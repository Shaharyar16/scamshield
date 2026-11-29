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

// "unavailable" doesn't change while the page is open (hardware, flags or Chrome version), and every
// availability() call on such a browser logs "Unable to create a text session…" (QA2W-P2-18). Ask once.
let textUnavailable = false;
let imageUnavailable = false;

export async function onDeviceStatus(): Promise<ModelStatus> {
  if (textUnavailable) return "unavailable";
  try {
    if (typeof LanguageModel === "undefined") return "unavailable";
    const s = await LanguageModel.availability(onDeviceCreate);
    if (s === "unavailable") textUnavailable = true;
    return s;
  } catch {
    return "unavailable";
  }
}

/** Can this laptop read images on-device? (LanguageModel.availability with image input.) */
export async function onDeviceImageStatus(): Promise<ModelStatus> {
  if (imageUnavailable || textUnavailable) return "unavailable";
  try {
    if (typeof LanguageModel === "undefined") return "unavailable";
    const s = await LanguageModel.availability(onDeviceImageCreate);
    if (s === "unavailable") imageUnavailable = true;
    return s;
  } catch {
    return "unavailable";
  }
}
