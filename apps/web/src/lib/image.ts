// Screenshot preprocessing (docs/features/screenshot-check.md §4). Runs only in this tab:
// decode → downscale (longest edge ≤ 1024 px) → re-encode as PNG, which also drops EXIF/GPS.
// The bytes live in memory and an object URL; they are never stored or uploaded.
import type { ImageInput } from "@scamshield/core";

export const MAX_BYTES = 10 * 1024 * 1024;
export const MAX_EDGE = 1024;
export const ACCEPTED = ["image/png", "image/jpeg"] as const;

export type FileProblem = "wrong_type" | "too_large";

/** Why a file can't be checked, or null. */
export function fileProblem(f: { type: string; size: number }): FileProblem | null {
  if (!(ACCEPTED as readonly string[]).includes(f.type)) return "wrong_type";
  if (f.size > MAX_BYTES) return "too_large";
  return null;
}

/** Size that fits inside max×max, keeping the aspect ratio (never upscales). */
export function fitWithin(width: number, height: number, max = MAX_EDGE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export interface PreparedImage extends ImageInput {
  width: number;
  height: number;
  /** For the <img> on the page. Revoke with URL.revokeObjectURL when the check is cleared. */
  objectUrl: string;
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export async function prepareImage(file: Blob): Promise<PreparedImage> {
  const bmp = await createImageBitmap(file);
  const { width, height } = fitWithin(bmp.width, bmp.height);
  let blob: Blob;
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, width, height);
    blob = await canvas.convertToBlob({ type: "image/png" });
  } else {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, width, height);
    blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Could not encode the picture"))), "image/png"));
  }
  bmp.close();
  return { mimeType: "image/png", base64: toBase64(await blob.arrayBuffer()), width, height, objectUrl: URL.createObjectURL(blob) };
}

/** First PNG/JPEG file in a drop or paste, if any. */
export function imageFromDataTransfer(dt: DataTransfer | null): File | null {
  if (!dt) return null;
  for (const item of Array.from(dt.items ?? [])) {
    if (item.kind === "file") {
      const f = item.getAsFile();
      if (f) return f;
    }
  }
  return dt.files?.[0] ?? null;
}

/** True when a drag carries files (so the page can show "Let go to check this screenshot"). */
export function dragHasFile(dt: DataTransfer | null): boolean {
  return !!dt && Array.from(dt.types ?? []).includes("Files");
}
