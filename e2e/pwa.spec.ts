// PLAN 9.5 (PWA). Runs against the PRODUCTION build (vite preview on :4173, like prod-csp.spec.ts): the service
// worker registers only in production builds. The production CSP from firebase.json is injected on the first load.
// Gemini Nano is faked and every cloud call is stubbed (and must not happen): zero real quota.
import { expect, test, type Page } from "@playwright/test";
import { S04, VERDICT, enforceProductionCsp, fakeNano, hideNano, stubCloud, type CloudCall } from "./helpers";

const PREVIEW = "http://localhost:4173";

/** PNG width and height from the IHDR chunk. */
const pngSize = (b: Buffer) => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20) });

/** Open /check, then wait until the service worker is active (precache done) and controls the page. */
async function openWithWorker(page: Page) {
  await page.goto(`${PREVIEW}/check`);
  await expect(page.getByRole("textbox", { name: "The message you got" })).toBeVisible();
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  expect(scope).toBe(`${PREVIEW}/`);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

test.describe("PWA", () => {
  test("the manifest is linked, served and valid, with real icons", async ({ page, request }) => {
    await page.goto(`${PREVIEW}/`);
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", "/icons/apple-touch-icon.png");

    const res = await request.get(`${PREVIEW}/manifest.webmanifest`);
    expect(res.status()).toBe(200);
    const m = JSON.parse(await res.text());
    expect(m).toMatchObject({
      name: "ScamShield",
      short_name: "ScamShield",
      start_url: "/check",
      display: "standalone",
      background_color: "#EEF1EC",
      theme_color: "#1B2A35",
      lang: "en",
    });
    const want = [
      { sizes: "192x192", purpose: "any" },
      { sizes: "512x512", purpose: "any" },
      { sizes: "512x512", purpose: "maskable" },
    ];
    for (const w of want) {
      const icon = m.icons.find((i: { sizes: string; purpose: string }) => i.sizes === w.sizes && i.purpose === w.purpose);
      expect(icon, `${w.sizes} ${w.purpose} icon`).toBeTruthy();
      const img = await request.get(`${PREVIEW}${icon.src}`);
      expect(img.status()).toBe(200);
      expect(img.headers()["content-type"]).toContain("image/png");
      const [ww, hh] = w.sizes.split("x").map(Number);
      expect(pngSize(await img.body())).toEqual({ w: ww, h: hh });
    }
    const apple = await request.get(`${PREVIEW}/icons/apple-touch-icon.png`);
    expect(pngSize(await apple.body())).toEqual({ w: 180, h: 180 });

    // The worker served is stamped with a build id and a precache list (never the raw placeholders).
    const sw = await (await request.get(`${PREVIEW}/sw.js`)).text();
    expect(sw).not.toContain("__SCAMSHIELD_");
    expect(sw).toMatch(/const BUILD_ID = "[0-9a-f]{8}";/);
  });

  test("with Gemini Nano: the worker registers under the real CSP, and offline /check still loads and checks on this laptop", async ({ page, context }) => {
    const calls: CloudCall[] = [];
    const violations = await enforceProductionCsp(page);
    await fakeNano(page, VERDICT);
    await stubCloud(page, calls, 0);

    await openWithWorker(page);
    expect(violations, `CSP violations:\n${violations.join("\n")}`).toEqual([]);

    await context.setOffline(true);
    await page.reload();
    const box = page.getByRole("textbox", { name: "The message you got" });
    await expect(box).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await box.fill(S04.text);
    await page.getByRole("button", { name: "Check this message" }).click();
    await expect(page.getByRole("img", { name: /Verdict: Scam/ }).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("You’re offline. This check ran on your laptop.")).toBeVisible();
    const nano = await page.evaluate(() => (window as unknown as { __nano: { prompts: number } }).__nano);
    expect(nano.prompts, "the check must reach the on-device model").toBeGreaterThanOrEqual(1);
    expect(calls, "nothing may go to the cloud").toEqual([]);
    await context.setOffline(false);
  });

  test("without Gemini Nano: offline /check still loads and the quick check runs", async ({ page, context }) => {
    const calls: CloudCall[] = [];
    await hideNano(page);
    await stubCloud(page, calls, 0);

    await openWithWorker(page);
    await context.setOffline(true);
    await page.reload();
    const box = page.getByRole("textbox", { name: "The message you got" });
    await expect(box).toBeVisible();
    await box.fill(S04.text);
    await page.getByRole("button", { name: "Check this message" }).click();
    await expect(page.getByRole("img", { name: /Verdict: Scam\. Quick check/ })).toBeVisible({ timeout: 30_000 });
    expect(calls).toEqual([]);
    await context.setOffline(false);
  });

  test("visiting a static page (the practice chat) never replaces the app shell", async ({ page, context }) => {
    await hideNano(page);
    await openWithWorker(page);
    await page.goto(`${PREVIEW}/try/chat.html`);
    await expect(page.locator("body")).toContainText("Practice chat");
    await context.setOffline(true);
    await page.goto(`${PREVIEW}/check`);
    await expect(page.getByRole("textbox", { name: "The message you got" })).toBeVisible();
    await context.setOffline(false);
  });
});
