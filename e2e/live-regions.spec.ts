// QA round 6 (assistive technology): one short announcement per stage, focus never falls to <body>, and Urdu
// script is shown right to left with lang="ur". Gemini Nano is faked; the cloud is stubbed and must not be called.
import { expect, test } from "@playwright/test";
import { fakeNano, hideNano, stubCloud, type CloudCall } from "./helpers";

const SCAM = {
  verdict: "scam",
  confidence: 0.95,
  category: "family_emergency",
  redFlags: [{ quote: "send Rs 35,000", reason: "Asks for money urgently." }],
  advice: "Call them on the number you already have.",
  names: [],
  language: "en",
};

const URDU = "آپ کا موبائل والیٹ اکاؤنٹ دو گھنٹے میں بند ہو جائے گا۔ ابھی wallet-verify-pk.top پر جا کر اپنا 4 ہندسوں کا PIN درج کریں۔";

test("a keyboard check keeps focus on the result side and announces it once, with no ticking seconds (QA6-P1-03/04)", async ({ page }) => {
  const calls: CloudCall[] = [];
  await fakeNano(page, SCAM);
  await stubCloud(page, calls, 0);
  await page.goto("/check");
  const chip = page.getByRole("button", { name: "Family emergency" });
  await chip.focus();
  await page.keyboard.press("Enter");

  const side = page.locator("aside.check-side");
  const status = side.locator("p.vh[role=status]");
  await expect(status).toHaveText(/^Result: Scam/);
  // Focus is on the result heading, not on <body>.
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest("aside.check-side") !== null && document.activeElement?.tagName)).toBe("H2");
  // Exactly one live region on the result side, and the seconds counter is never inside it.
  await expect(side.locator("[role=status], [aria-live]")).toHaveCount(1);
  await expect(status).not.toHaveText(/\d+ s\b/);
  expect(calls).toEqual([]);
});

test("Urdu script is typed and shown right to left, read as Urdu (QA6-P1-05)", async ({ page }) => {
  const calls: CloudCall[] = [];
  await hideNano(page);
  await stubCloud(page, calls, 0);
  await page.goto("/check");
  const box = page.locator("#check-text");
  await box.fill(URDU);
  await expect(box).toHaveAttribute("dir", "auto");
  await expect(box).toHaveAttribute("lang", "ur");
  await page.getByRole("button", { name: "Check this message" }).click();
  const shown = page.locator("p.msg-text");
  await expect(shown).toHaveAttribute("dir", "auto");
  await expect(shown).toHaveAttribute("lang", "ur");
  expect(await shown.evaluate((el) => getComputedStyle(el).direction)).toBe("rtl");
  await page.waitForTimeout(500);
  expect(calls).toEqual([]);
});
