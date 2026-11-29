// "Ask family before you pay" (PLAN 9.3) on the web verdict slip. Laptop path: copies the masked summary and opens
// WhatsApp's share link (window.open and the clipboard are stubbed, nothing leaves the page). Cloud calls are stubbed.
import { expect, test, type Page } from "@playwright/test";
import { S04, hideNano, runCloudCheck, stubCloud, type CloudCall } from "./helpers";

test.use({ reducedMotion: "reduce" });

async function stubShare(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    const log = { opened: [] as string[], copied: [] as string[] };
    w.__share = log;
    window.open = ((url?: string | URL) => {
      log.opened.push(String(url));
      return null;
    }) as typeof window.open;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (t: string) => void log.copied.push(t) },
    });
  });
}

const shared = (page: Page) => page.evaluate(() => (window as unknown as { __share: { opened: string[]; copied: string[] } }).__share);

test.describe("Ask family before you pay", () => {
  test("scam verdict: masked summary copied and WhatsApp share link opened, no raw details", async ({ page }) => {
    const calls: CloudCall[] = [];
    await hideNano(page);
    await stubCloud(page, calls);
    await stubShare(page);
    await page.goto("/check");
    await page.getByRole("textbox", { name: "The message you got" }).fill(S04.text);
    await page.getByRole("button", { name: "Check this message" }).click();
    await runCloudCheck(page);

    const btn = page.locator(".slip").getByRole("button", { name: "Ask family before you pay" });
    await expect(btn).toBeVisible();
    await btn.click();
    await expect(page.getByRole("status").filter({ hasText: "Copied. Paste it in a chat" })).toBeVisible();

    const s = await shared(page);
    expect(s.copied).toHaveLength(1);
    expect(s.opened).toHaveLength(1);
    expect(s.opened[0].startsWith("https://wa.me/?text=")).toBe(true);
    const text = s.copied[0];
    expect(decodeURIComponent(s.opened[0].slice("https://wa.me/?text=".length))).toBe(text);
    expect(text).toContain("ScamShield says");
    expect(text).toContain("Can you help me check it before I pay or reply?");
    for (const p of S04.pii ?? []) expect(text).not.toContain(p);
    expect(text).not.toMatch(/https?:\/\//);
  });

  test("safe verdict: no button", async ({ page }) => {
    await hideNano(page);
    await stubCloud(page, []);
    await page.goto("/check");
    await page.getByRole("textbox", { name: "The message you got" }).fill("ok see you at 5");
    await page.getByRole("button", { name: "Check this message" }).click();
    await expect(page.locator(".slip h2").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Ask family before you pay" })).toHaveCount(0);
  });
});
