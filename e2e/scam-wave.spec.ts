// Scam-wave banner (PLAN 9.4) on /check. The wave is forced with the dev-only ?wave= parameter (the same path as
// Remote Config scam_wave_category); Firestore reads are real (the 14-day window of masked reports).
import { expect, test } from "@playwright/test";

test.use({ reducedMotion: "reduce" });

test("forced wave shows, links to the board, and hides for the week", async ({ page }) => {
  await page.goto("/check?wave=courier_fee");
  const banner = page.getByTestId("scam-wave");
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("Going around this week: Courier fee");
  await expect(banner.getByRole("link", { name: "See scams this week" })).toHaveAttribute("href", "/community");
  await banner.getByRole("button", { name: "Hide this for a week" }).click();
  await expect(banner).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("textbox", { name: "The message you got" })).toBeVisible();
  await expect(page.getByTestId("scam-wave")).toHaveCount(0);
});

test("Urdu banner", async ({ page }) => {
  await page.goto("/check?lang=ur&wave=fake_job");
  const banner = page.getByTestId("scam-wave");
  await expect(banner).toContainText("اس ہفتے یہ فراڈ عام ہے");
});
