// Screenshot check flow (docs/features/screenshot-check.md). ON-DEVICE ONLY: core checkScreenshot calls only
// runOnDeviceImage. There is no hybrid or cloud path for images (they can't be masked).
// PRIVACY: image bytes are never stored. History and the check log get text about the findings only
// (masked again), with preview "Payment screenshot". Screenshot results never go to Firestore (no report, no
// family alert) and never to the cloud; local history is the only place their text is kept.
import { PROMPT_VERSION, ScreenshotUnavailable, maskText, residualNameRisk, type ImageInput, type ScreenshotResult } from "@scamshield/core";
import type { NewCheck } from "./history";
import type { CheckLogEntry } from "./checkLog";

export const SCREENSHOT_PREVIEW = "Payment screenshot";
export const DO_THIS_INSTEAD = "open your own wallet or bank app and check your balance. A screenshot is never proof of payment.";
export const SAFE_HEADING = "We didn’t find signs of editing, but a screenshot is never proof of payment.";

export type ImageModelStatus = "available" | "downloadable" | "downloading" | "unavailable";

export type ScreenshotOutcome =
  | { kind: "result"; result: ScreenshotResult }
  | { kind: "not-ready"; status: Exclude<ImageModelStatus, "available"> }
  /** Gemini Nano is there but didn't answer in time. Not "this laptop can't" (QA4 follow-up). */
  | { kind: "timeout" }
  | { kind: "error"; message: string };

export interface ScreenshotDeps {
  imageStatus: () => Promise<ImageModelStatus>;
  check: (image: ImageInput) => Promise<ScreenshotResult>;
}

/** Runs one check. Never throws; never touches the cloud (deps.check is core checkScreenshot on-device). */
export async function runScreenshotCheck(image: ImageInput, deps: ScreenshotDeps): Promise<ScreenshotOutcome> {
  const status = await deps.imageStatus().catch(() => "unavailable" as const);
  if (status !== "available") return { kind: "not-ready", status };
  try {
    return { kind: "result", result: await deps.check(image) };
  } catch (e) {
    if (e instanceof ScreenshotUnavailable) {
      if (e.reason === "timeout") return { kind: "timeout" };
      const again = await deps.imageStatus().catch(() => "unavailable" as const);
      return { kind: "not-ready", status: again === "available" ? "unavailable" : again };
    }
    return { kind: "error", message: String((e as Error)?.message ?? e) };
  }
}

/** Screen-reader summary: "Check first. Looks edited. 3 things to look at." */
export function announceResult(stampSmall: string, findings: number): string {
  const things = findings === 0 ? "Nothing specific to look at." : findings === 1 ? "1 thing to look at." : `${findings} things to look at.`;
  return `Check first. ${stampSmall}. ${things}`;
}

/**
 * Text Gemini Nano wrote about a screenshot, masked for keeping. Findings can quote what the image shows, payer
 * names included (prompt v7), so after the usual masking any word that still looks like a name is hidden too.
 * This can hide a harmless word ("Raast"); in a history row that is the safer mistake.
 */
export function maskFindingText(s: string): string {
  const first = maskText(s).masked;
  const left = residualNameRisk(first);
  return left.length ? maskText(s, left).masked : first;
}

/** Local history record: no image data, findings masked again. */
export function screenshotHistoryRecord(r: ScreenshotResult): NewCheck {
  const mask = maskFindingText;
  return {
    kind: "screenshot",
    surface: "web",
    site: "web",
    preview: SCREENSHOT_PREVIEW,
    verdict: r.verdict,
    confidence: r.confidence,
    category: "fake_payment",
    language: "en",
    source: "on-device",
    latencyMs: Math.round(r.latencyMs),
    stage: 1,
    flagReasons: r.findings.map((f) => mask(f.finding)).filter(Boolean),
    advice: mask(r.advice),
  };
}

/** Under the hood entry: one ONLY_ON_DEVICE call, 0 bytes sent. */
export function screenshotLogEntry(r: ScreenshotResult, availability: string): Omit<CheckLogEntry, "id" | "at"> {
  return {
    kind: "check",
    stage: 1,
    source: "on-device",
    verdict: r.verdict,
    category: "fake_payment",
    confidence: r.confidence,
    latencyMs: r.latencyMs,
    calls: [{ stage: "on-device", adapter: "runOnDeviceImage", mode: "ONLY_ON_DEVICE", inferenceSource: "on_device", ms: r.latencyMs, ok: true, bytesSent: 0 }],
    preview: SCREENSHOT_PREVIEW,
    note: "Screenshot: checked on this laptop only. Images are never sent to the cloud.",
    signals: [],
    language: "en",
    availability,
    promptVersion: PROMPT_VERSION,
  };
}

/** Pin position for a finding box ([x, y, w, h] in % of the image): ring + pin at its top-right. */
export function pinPlacement(box: readonly [number, number, number, number]) {
  const [x, y, w, h] = box;
  return {
    ring: { left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%` },
    pin: { left: `min(calc(${x + w}% + 6px), calc(100% - 26px))`, top: `max(calc(${y}% - 4px), 0px)` },
  };
}
