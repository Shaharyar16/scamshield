// Writes the Kotlin parity golden for the screenshot check (packages/core/src/screenshot.ts + screenshotPrompt +
// screenshotStamp). ScreenshotParityTest.kt replays the same inputs through the Kotlin port.
//
//   node --experimental-strip-types apps/android/tools/screenshot-golden.ts           (rewrite)
//   node --experimental-strip-types apps/android/tools/screenshot-golden.ts --check   (exit 1 if stale)
//
// Separate from parity-golden.ts so it does not depend on the message fixtures.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  hasImpossibleTime, hasImpossibleDate, plausibleFinding, normalizeBox, normalizeScreenshot, screenshotPrompt, screenshotStamp,
  SCREENSHOT_FALLBACK_ADVICE, MAX_SCREENSHOT_FINDINGS,
} from "../../../packages/core/src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const outPath = resolve(here, "../core/src/test/resources/parity/screenshot-golden.json");

const texts = [
  "Time 14:72", "at 25:10", "9:60 pm", "14:59", "9:41", "00:00", "Rs 25,000", "TX-00213", "12:30:45", "1:5", "Time: 23:59",
  "31 Feb", "Feb 30", "32 March", "31st Apr", "0 Jan", "29 Nov 2026", "Feb 29", "31 Dec", "Nov 2026", "29 Nov", "Sept 31",
  "30 FEB 2026", "Date 31.Jun", "the 2nd of May", "Transfer successful 29 Nov 2026 14:72 Ref TX-00213",
];

const findings: Array<[string, string, string]> = [
  ["Impossible time (14:72)", "Minutes only go to 59.", "time"],
  ["Phone clock says 9:41, payment says 14:72", "Taken before the payment.", "status_bar"],
  ["Amount is in a different font", "Edited numbers rarely match the app's font.", "amount"],
  ["Impossible date (31 Feb)", "That day doesn't exist.", "date"],
  ["Date is 29 Nov 2026", "2026 is in the future.", "date"],
  ["The date is in the future", "Payments can't be made in the future.", "other"],
  ["Impossible time", "The time can't exist.", "time"],
  ["Time looks wrong", "Odd time.", "time"],
  ["Invalid date shown", "The date does not exist.", "other"],
  ["The status bar time is earlier", "The screenshot was taken first.", "time"],
  ["This payment hasn’t happened yet", "Odd.", "other"],
  ["No such reference number format", "Real ones are longer.", "reference"],
  ["Logo missing", "Real receipts show it.", "logo"],
  ["Minutes say 75", "That clock time is not real.", "other"],
];

const boxes: unknown[] = [
  [10, 10, 1, 10], [-1, 10, 10, 10], [10, 10, 10], [10, "a", 10, 10], { x: 5, y: 5, w: 20, h: 10 }, [0, 0, 100, 100],
  [10, 20, 30, 6], [0.7, 0.01, 0.25, 0.04], [90, 10, 30, 5], { x: 0.1, y: 0.2, width: 0.3, height: 0.1 }, null, "box",
  [12.34, 56.78, 9.99, 3.05], [1, 1, 1, 1], [0.5, 0.5, 0.5, 0.6],
];

const raws: unknown[] = [
  {
    verdict: "scam", confidence: 0.88, advice: "Check your own balance first.",
    findings: [
      { finding: "The time says 14:72", why: "That time doesn't exist.", area: "time", box: [10, 20, 30, 6] },
      { finding: "The amount uses a different font", why: "It may have been typed on.", area: "amount" },
      { finding: "Phone clock shows 9:41", why: "It doesn't match the receipt time.", area: "status_bar", box: [0.7, 0.01, 0.25, 0.04] },
    ],
  },
  { verdict: "safe", confidence: 95, advice: "", findings: Array.from({ length: 6 }, (_, i) => ({ finding: `f${i}`, why: "w", area: i === 0 ? "banner" : "amount", box: i === 1 ? [90, 10, 30, 5] : undefined })) },
  { verdict: "maybe", findings: "x" },
  { verdict: "scam", confidence: 0.9, findings: [
    { finding: "Impossible date", why: "The date shown can't exist.", area: "date" },
    { finding: "Date 29 Nov 2026", why: "2026 is in the future.", area: "date" },
  ] },
  { verdict: "scam", confidence: 0.8, findings: [
    { finding: "Impossible time 14:72", why: "Minutes only go to 59.", area: "time" },
    { finding: "Amount uses a different font", why: "Looks pasted in.", area: "amount" },
    { finding: "Phone clock 9:41 is before the payment time", why: "Screenshot taken before paying.", area: "status_bar" },
    { finding: "Logo missing", why: "Real receipts show it.", area: "logo" },
  ] },
  { verdict: "suspicious", confidence: -3, findings: [
    { finding: "   ", why: "blank" }, { finding: 7, why: "number" }, "text", null,
    { finding: "One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty twenty-one,", why: 5, area: "layout" },
    { finding: "  The reference number is missing  ", why: "  A real receipt always has one, every single time you pay anyone anywhere in the whole country;  ", area: "reference" },
  ] },
  { verdict: "safe", confidence: "high", findings: [], advice: "  Looks fine.  " },
  {},
];

const golden = {
  prompt: screenshotPrompt(),
  fallbackAdvice: SCREENSHOT_FALLBACK_ADVICE,
  maxFindings: MAX_SCREENSHOT_FINDINGS,
  stamps: (["looks_edited", "cant_confirm", "no_edits_found"] as const).map((editSignal) => ({ editSignal, ...screenshotStamp({ editSignal }) })),
  times: texts.map((t) => ({ text: t, time: hasImpossibleTime(t), date: hasImpossibleDate(t) })),
  plausible: findings.map(([finding, why, area]) => ({ finding, why, area, keep: plausibleFinding({ finding, why, area: area as never }) })),
  boxes: boxes.map((raw) => ({ raw: raw === undefined ? null : raw, box: normalizeBox(raw) ?? null })),
  normalized: raws.map((raw) => ({ raw, out: normalizeScreenshot(raw as never) })),
};

const json = `${JSON.stringify(golden, null, 1)}\n`;
if (process.argv.includes("--check")) {
  const same = existsSync(outPath) && readFileSync(outPath, "utf8") === json;
  if (!same) {
    console.error("screenshot-golden.json is stale: node --experimental-strip-types apps/android/tools/screenshot-golden.ts");
    process.exit(1);
  }
  console.log("screenshot-golden.json is up to date");
} else {
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, json);
  console.log(`wrote ${outPath}`);
}
