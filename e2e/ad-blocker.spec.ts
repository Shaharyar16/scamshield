// Real-world QA 2026-11-30: with an ad blocker, Firestore's Listen channel fails with net::ERR_BLOCKED_BY_CLIENT
// and the SDK just keeps retrying. The board, the family page and the report sheet must end calmly with a hint;
// the scam-wave banner stays quiet; /check keeps working.
import { expect, test, type Page } from "@playwright/test";
import { hideNano, stubCloud, type CloudCall } from "./helpers";

test.use({ reducedMotion: "reduce" });

async function blockFirestore(page: Page) {
  await page.route(/firestore\.googleapis\.com/, (route) => route.abort("blockedbyclient"));
}

test("scams board ends with an ad-blocker hint and a retry", async ({ page }) => {
  await blockFirestore(page);
  await page.goto("/community");
  await expect(page.getByText("An ad blocker may be blocking it. Checking messages still works.")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("family page ends with an ad-blocker hint instead of loading forever", async ({ page }) => {
  await blockFirestore(page);
  await page.goto("/family");
  await expect(page.getByRole("heading", { name: "We couldn’t load your family circle." })).toBeVisible({ timeout: 25_000 });
  await expect(page.getByText("An ad blocker may be blocking it. Checking messages still works.")).toBeVisible();
});

test("/check still works with Firestore blocked; no wave banner", async ({ page }) => {
  const calls: CloudCall[] = [];
  await blockFirestore(page);
  await hideNano(page);
  await stubCloud(page, calls, 0);
  await page.goto("/");
  await page.getByRole("button", { name: "Ordinary message" }).click();
  await expect(page).toHaveURL(/\/check$/);
  await expect(
    page.getByRole("img", { name: /Verdict: Looks safe/ }).or(page.getByRole("heading", { name: /haven.t checked this with Gemini yet/ })),
  ).toBeVisible();
  await page.waitForTimeout(11_000);
  await expect(page.getByTestId("scam-wave")).toHaveCount(0);
  await expect(page.getByText(/0 bytes/).first()).toBeVisible();
});
