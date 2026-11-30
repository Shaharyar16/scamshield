// Renders the PWA icons (PLAN 9.5) from the seal mark (src/components/Brand.tsx, `.mark .seal` in docs/design/base.css):
// a red double ring with the red tick, on paper. Dev-only: uses the repo's Playwright + Chrome, no runtime deps.
// Run from the repo root: `node apps/web/scripts/render-icons.mjs`. Output: apps/web/public/icons/*.png (committed).
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), "../public/icons");
const PAPER = "#EEF1EC";
const RED = "#C4162A";

/** The seal at `d` px, in the proportions of the 30 px design seal (2.5 px ring, 1 px inner ring at 3 px, 14 px tick). */
function seal(d) {
  const k = d / 30;
  return `<div style="width:${d}px;height:${d}px;border-radius:50%;box-sizing:border-box;border:${2.5 * k}px solid ${RED};background:${PAPER};display:grid;place-items:center;position:relative">
    <div style="position:absolute;inset:${3 * k}px;border-radius:50%;border:${1 * k}px solid ${RED}"></div>
    <svg viewBox="0 0 24 24" width="${14 * k}" height="${14 * k}" fill="none" stroke="${RED}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
  </div>`;
}

/** size: canvas px; sealD: seal diameter; bg: full-bleed paper or transparent. */
const ICONS = [
  { file: "icon-192.png", size: 192, sealD: 184, bg: "transparent" },
  { file: "icon-512.png", size: 512, sealD: 492, bg: "transparent" },
  // Maskable: full-bleed paper, the seal inside the 80% safe circle.
  { file: "icon-maskable-512.png", size: 512, sealD: 320, bg: PAPER },
  // iOS rounds the corners itself and shows no transparency.
  { file: "apple-touch-icon.png", size: 180, sealD: 128, bg: PAPER },
];

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const icon of ICONS) {
    const page = await browser.newPage({ viewport: { width: icon.size, height: icon.size }, deviceScaleFactor: 1 });
    await page.setContent(
      `<!doctype html><html><body style="margin:0;width:${icon.size}px;height:${icon.size}px;display:grid;place-items:center;background:${icon.bg}">${seal(icon.sealD)}</body></html>`,
    );
    await page.screenshot({ path: resolve(OUT, icon.file), omitBackground: icon.bg === "transparent" });
    await page.close();
    console.log(`wrote ${icon.file}`);
  }
} finally {
  await browser.close();
}
