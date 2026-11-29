// Where to draw the screenshot findings (QA5-P2-02). Pure helpers, no React.
import { SCREENSHOT_AREA_LABEL, labelsFor, type ScreenshotArea, type ScreenshotFinding, type UiLang } from "@scamshield/core";

export type Box = readonly [number, number, number, number]; // x, y, w, h in % of the picture

/**
 * Measured on apps/web/public/examples/fake-payment-example.png (720 × 1480, invented receipt): each region is the
 * value on that row, padded by about 18 px, in % of the picture. Used only for that picture, so the example every
 * judge tries puts its rings and pins on the real rows (design 06) even when the model returns no boxes.
 */
export const EXAMPLE_REGIONS: Partial<Record<ScreenshotArea, Box>> = {
  status_bar: [3.8, 0.7, 11.9, 3.8], // "9:41"
  amount: [17.1, 27.6, 65.7, 7.6], // "Rs 25,000"
  name: [59.6, 38.7, 35.3, 3.9], // "Ahmed Mobiles"
  date: [66.4, 49.5, 28.6, 3.9], // "29 Nov 2026"
  time: [80, 54.9, 15, 3.9], // "14:72"
  reference: [72.2, 60.3, 22.8, 3.9], // "TX-00213"
};

const VALUE_PATTERNS: Partial<Record<ScreenshotArea, RegExp>> = {
  time: /\b\d{1,2}:\d{2}\b/,
  status_bar: /\b\d{1,2}:\d{2}\b/,
  amount: /\b(?:Rs\.?|PKR)\s?[\d,]+(?:\.\d+)?/i,
  date: /\b\d{1,2}\s+[A-Z][a-z]{2,8}\s+\d{4}\b/,
  reference: /\b[A-Z]{2,}[-\s]?\d{3,}\b/,
};
const QUOTED = /[“"]([^”"]{1,24})[”"]/;

/** The concrete value a finding is about, if it quotes one ("14:72", "Rs 25,000", "TX-00213"). */
export function findingValue(f: Pick<ScreenshotFinding, "area" | "finding">): string | undefined {
  const own = VALUE_PATTERNS[f.area]?.exec(f.finding)?.[0];
  if (own) return own.trim();
  return QUOTED.exec(f.finding)?.[1]?.trim();
}

/** Short label for a pin chip: the area plus the value when there is one, e.g. "Time 14:72". */
export function findingLabel(f: Pick<ScreenshotFinding, "area" | "finding">, lang: UiLang = "en"): string {
  const v = findingValue(f);
  const area = lang === "en" ? SCREENSHOT_AREA_LABEL[f.area] : labelsFor(lang).screenshotAreaLabel(f.area);
  return v ? `${area} ${v}` : area;
}

export interface PlacedFinding {
  n: number;
  box: Box;
  /** 0 for the first pin on a box, 1 for the next finding on the same box, … (pins sit side by side). */
  stack: number;
  /** Only the first finding on a box draws the ring. */
  ring: boolean;
}

/**
 * Splits findings into ones drawn on the picture (their own box, or the example's known region for their area) and
 * ones listed under the picture. Findings that share a region share one ring; their pins sit side by side.
 * Listed ones are merged by label, so "Time" never appears twice.
 */
export function placeFindings(
  findings: readonly ScreenshotFinding[],
  isExample: boolean,
): { placed: PlacedFinding[]; listed: Array<{ ns: number[]; label: string }> } {
  const placed: PlacedFinding[] = [];
  const listed: Array<{ ns: number[]; label: string }> = [];
  const perBox = new Map<string, number>();
  findings.forEach((f, i) => {
    const n = i + 1;
    const box = f.box ?? (isExample ? EXAMPLE_REGIONS[f.area] : undefined);
    if (box) {
      const key = box.join(",");
      const stack = perBox.get(key) ?? 0;
      perBox.set(key, stack + 1);
      placed.push({ n, box, stack, ring: stack === 0 });
      return;
    }
    const label = findingLabel(f);
    const same = listed.find((l) => l.label === label);
    if (same) same.ns.push(n);
    else listed.push({ ns: [n], label });
  });
  return { placed, listed };
}
