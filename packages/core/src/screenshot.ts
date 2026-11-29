// Screenshot check (docs/features/screenshot-check.md). ON-DEVICE ONLY.
// Images can't be masked, so this never calls runHybrid, runCloud or redact, and there is no fallback.

import type { CheckOptions, ImageInput, ModelAdapters, ScreenshotArea, ScreenshotFinding, ScreenshotResult, Verdict } from "./types.ts";
import { screenshotPrompt } from "./prompts.ts";
import { screenshotSchema } from "./schema.ts";
import { parseJson, withTimeout, OnDeviceTimeout, DEFAULT_ON_DEVICE_TIMEOUT_MS } from "./router.ts";

/** Thrown when this device can't check images privately. The UI offers "Type it instead". */
export class ScreenshotUnavailable extends Error {
  /** on_device_unavailable: images can't run on this device; timeout: Nano didn't answer in time. */
  readonly reason: "on_device_unavailable" | "timeout";
  constructor(reason: "on_device_unavailable" | "timeout" = "on_device_unavailable") {
    super(reason === "timeout" ? "Gemini Nano took too long to check this screenshot." : "This laptop can’t check screenshots privately.");
    this.name = "ScreenshotUnavailable";
    this.reason = reason;
  }
}

const AREAS: readonly ScreenshotArea[] = ["amount", "time", "date", "name", "reference", "status_bar", "logo", "layout", "other"];
export const SCREENSHOT_FALLBACK_ADVICE = "Don’t hand anything over until the money shows in your own account.";

/**
 * Valid box → [x, y, w, h] in percent. Accepts an array or {x,y,w,h}; boxes given in 0..1 are scaled to percent.
 * Dropped unless all numbers are finite, inside 0..100 (x+w and y+h too) and w, h >= 2.
 */
export function normalizeBox(raw: unknown): [number, number, number, number] | undefined {
  let v: unknown[] | undefined;
  if (Array.isArray(raw)) v = raw;
  else if (raw && typeof raw === "object") { const o = raw as Record<string, unknown>; v = [o.x, o.y, o.w ?? o.width, o.h ?? o.height]; }
  if (!v || v.length !== 4 || !v.every((n) => typeof n === "number" && Number.isFinite(n))) return undefined;
  let [x, y, w, h] = v as number[];
  if (Math.max(x, y, w, h) <= 1 && w > 0 && h > 0) { x *= 100; y *= 100; w *= 100; h *= 100; }
  const r = (n: number) => Math.round(n * 10) / 10;
  if (x < 0 || y < 0 || w < 2 || h < 2 || x + w > 100.001 || y + h > 100.001) return undefined;
  return [r(x), r(y), r(w), r(h)];
}

interface RawScreenshot { verdict?: unknown; confidence?: unknown; findings?: unknown; advice?: unknown }

/** At most 3 findings (each one costs Nano seconds, and three is all a worried parent needs). */
export const MAX_SCREENSHOT_FINDINGS = 3;

const MONTHS: Record<string, number> = { jan: 31, feb: 29, mar: 31, apr: 30, may: 31, jun: 30, jul: 31, aug: 31, sep: 30, oct: 31, nov: 30, dec: 31 };

/** An HH:MM that no clock shows (minutes >= 60 or hours >= 24), e.g. "14:72". */
export function hasImpossibleTime(text: string): boolean {
  for (const m of text.matchAll(/(?<![\d:])(\d{1,2}):(\d{2})(?![\d:])/g)) if (Number(m[2]) >= 60 || Number(m[1]) >= 24) return true;
  return false;
}

/** A day that no calendar has: "31 Feb", "Feb 30", "32 Mar", "0 Jan". */
export function hasImpossibleDate(text: string): boolean {
  const mon = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?";
  const re = new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?\s+${mon}|\b${mon}\s+(\d{1,2})\b`, "gi");
  for (const m of text.matchAll(re)) {
    const day = Number(m[1] ?? m[4]);
    const month = (m[2] ?? m[3]).slice(0, 3).toLowerCase();
    if (day < 1 || day > MONTHS[month]) return true;
  }
  return false;
}

/**
 * Drop findings a small model invents (QA: Nano echoed the prompt's own examples, called the current year
 * "the future" and reported times that weren't there). Deterministic checks on the model's own words:
 * - a "time" finding stays only if it quotes an impossible HH:MM, or compares with the phone's clock;
 * - a "date" finding stays only if it quotes an impossible day;
 * - "future" reasoning is always dropped (the model doesn't know today's date);
 * - any finding that claims an impossible time/date must quote one.
 */
export function plausibleFinding(f: Pick<ScreenshotFinding, "finding" | "why" | "area">): boolean {
  const text = `${f.finding} ${f.why}`;
  if (/\bfuture\b|not (happened|occurred) yet|hasn['’]t happened/i.test(text)) return false;
  const claimsImpossible = /\b(impossible|invalid|doesn['’]t exist|does not exist|can['’]?not exist|not a real|not real|no such)\b/i.test(text);
  const clock = /\b(status[- ]?bar|phone['’]?s? (clock|time)|clock at the top|top clock)\b/i.test(text);
  const timeWords = /\b(time|minute|hour|clock)s?\b|\d:\d\d/i.test(text);
  const dateWords = /\b(date|day|month|calendar)s?\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i.test(text);
  if (f.area === "time" && !hasImpossibleTime(text) && !clock) return false;
  if (f.area === "date" && !hasImpossibleDate(text)) return false;
  if (claimsImpossible && timeWords && !dateWords && !hasImpossibleTime(text) && !clock) return false;
  if (claimsImpossible && dateWords && !timeWords && !hasImpossibleDate(text)) return false;
  return true;
}

/** At most `max` words (a model that ignores "max 12 words" is cut at a word boundary, with no dangling comma). */
function clipWords(text: string, max = 20): string {
  const words = text.trim().split(/\s+/);
  return words.length <= max ? text.trim() : `${words.slice(0, max).join(" ").replace(/[,;:\-–—]+$/u, "")}…`;
}

export function normalizeScreenshot(raw: RawScreenshot): Omit<ScreenshotResult, "latencyMs"> {
  let verdict: Verdict = raw.verdict === "scam" || raw.verdict === "suspicious" || raw.verdict === "safe" ? raw.verdict : "suspicious";
  const c = typeof raw.confidence === "number" && Number.isFinite(raw.confidence) ? raw.confidence : 0.5;
  const confidence = Math.max(0, Math.min(1, c > 1 ? c / 100 : c));
  const findings: ScreenshotFinding[] = (Array.isArray(raw.findings) ? raw.findings : [])
    .filter((f): f is Record<string, unknown> => !!f && typeof f === "object")
    .filter((f) => typeof f.finding === "string" && f.finding.trim() !== "")
    .map((f) => {
      const area = AREAS.includes(f.area as ScreenshotArea) ? (f.area as ScreenshotArea) : "other";
      const box = normalizeBox(f.box); // older prompts asked for boxes; v7 doesn't (findings go in the pin rail)
      return { finding: clipWords(String(f.finding)), why: typeof f.why === "string" ? clipWords(f.why) : "", area, ...(box ? { box } : {}) };
    })
    .filter(plausibleFinding)
    .slice(0, MAX_SCREENSHOT_FINDINGS);
  // A "looks edited" with nothing believable left to show is only "can't confirm".
  if (verdict === "scam" && findings.length === 0) verdict = "suspicious";
  const advice = typeof raw.advice === "string" && raw.advice.trim() ? raw.advice.trim() : SCREENSHOT_FALLBACK_ADVICE;
  const editSignal = verdict === "scam" ? "looks_edited" : verdict === "suspicious" ? "cant_confirm" : "no_edits_found";
  return { verdict, editSignal, stamp: "check_first", confidence, findings, advice, source: "on-device", stage: 1 };
}

/** Can this device check screenshots privately right now? */
export async function screenshotSupported(models: ModelAdapters): Promise<boolean> {
  if (typeof models.runOnDeviceImage !== "function") return false;
  if (typeof models.isOnDeviceImageAvailable === "function") return models.isOnDeviceImageAvailable();
  return models.isOnDeviceAvailable();
}

/**
 * Check a payment screenshot on this device. Throws ScreenshotUnavailable if images can't run on-device,
 * and a parse error if the model's JSON is unusable. Never touches the cloud.
 */
export async function checkScreenshot(image: ImageInput, models: ModelAdapters, opts: Pick<CheckOptions, "now" | "onDeviceTimeoutMs"> = {}): Promise<ScreenshotResult> {
  const now = opts.now ?? (() => performance.now());
  const t0 = now();
  if (image.mimeType !== "image/png" && image.mimeType !== "image/jpeg") throw new TypeError("Only PNG or JPEG screenshots can be checked.");
  if (!(await screenshotSupported(models)) || !models.runOnDeviceImage) throw new ScreenshotUnavailable();
  let res: { text: string };
  try {
    res = await withTimeout(models.runOnDeviceImage(screenshotPrompt(), image, screenshotSchema), opts.onDeviceTimeoutMs ?? DEFAULT_ON_DEVICE_TIMEOUT_MS);
  } catch (e) {
    if (e instanceof OnDeviceTimeout) throw new ScreenshotUnavailable("timeout");
    throw e;
  }
  const out = normalizeScreenshot(parseJson<RawScreenshot>(res.text));
  return { ...out, latencyMs: Math.round(now() - t0) };
}
