// The demo path a judge follows: landing → try box → /check (quick look, then a verdict) → second opinion →
// history → scams this week → under the hood.
//
// Rules for this suite:
// - Gemini Nano is hidden (LanguageModel removed before any script runs), so checks take the masked cloud path.
// - EVERY cloud model call is intercepted and answered with canned JSON. No real Gemini quota is ever spent;
//   any request to a Gemini endpoint that isn't stubbed fails the test.
// - Every request body sent to the cloud is recorded and checked: it must never contain fixture PII.
// - Firestore reads (the community board) are real.
import { expect, test } from "@playwright/test";
import { ALL_PII, S04, hideNano, norm, stubCloud, type CloudCall } from "./helpers";

test.describe.configure({ mode: "serial" });

test("demo path: landing → check → second opinion → history → community → under the hood", async ({ page }) => {
  const calls: CloudCall[] = [];
  const consoleErrors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });

  // Hide Gemini Nano so the run is deterministic (MCP/automation browsers report it unavailable anyway).
  await hideNano(page);
  await stubCloud(page, calls);

  // ---- Landing → try box ----
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const tryBox = page.getByLabel("The message you got");
  await tryBox.scrollIntoViewIfNeeded();
  await tryBox.fill(S04.text);
  await page.getByRole("button", { name: "Check this message" }).click();

  // ---- /check: the instant quick look (no AI, nothing sent) ----
  await expect(page).toHaveURL(/\/check$/);
  const quickStamp = page.getByRole("img", { name: /Verdict: Scam\. Quick check/ });
  await expect(quickStamp).toBeVisible();
  await expect(page.getByText("Quick check, no AI").first()).toBeVisible();
  await expect(page.getByText(/0 bytes/).first()).toBeVisible();
  expect(calls.length, "the quick look must not call the cloud").toBe(0);

  // Default settings ask before any cloud call: ask for the masked cloud check and confirm it.
  await page.getByRole("button", { name: "Check with Gemini in the cloud" }).click();
  const sendMasked = page.getByRole("button", { name: /Send the masked copy|Send it/ });
  await expect(sendMasked).toBeVisible();
  // Focus starts on the primary action, not on the "change this in Privacy" link (QA3-P2-02).
  await expect(sendMasked).toBeFocused();
  // The confirm dialog shows the masked copy: placeholder chips, never the raw number.
  const dialog = page.locator("dialog[open]");
  await expect(dialog).toContainText("Phone 1");
  await expect(dialog).not.toContainText("0321 0000917");
  await sendMasked.click();

  // While the (stubbed, delayed) cloud call runs, the quick look stays on screen with an honest status line.
  await expect(page.getByText(/at first glance|reading the masked message/i).first()).toBeVisible();

  // ---- The final verdict slip: stamp + provenance tag ----
  const slip = page.locator(".slip").filter({ has: page.locator(".stamp") }).last();
  await expect(page.locator(".slip .stamp").first()).toBeVisible();
  // The final verdict carries a provenance tag: in this run it went to the cloud, masked.
  await expect(page.locator(".tag.cloud").filter({ hasText: /Cloud, masked/ }).first()).toBeVisible({ timeout: 30_000 });
  await expect(slip.locator(".stamp")).toContainText(/scam/i);
  // Red flags are underlined in the message.
  await expect(page.locator("mark.flag").first()).toBeVisible();

  expect(calls.filter((c) => c.kind === "verdict").length).toBeGreaterThanOrEqual(1);
  const verdictBody = calls.find((c) => c.kind === "verdict")!.body;
  expect(verdictBody).toContain("[PHONE_1]");
  expect(norm(verdictBody)).not.toContain(norm("0321 0000917"));

  // ---- Second opinion (/check/explain) ----
  const explainBtn = page.getByRole("button", { name: /Explain in detail|Read the second opinion/ }).or(page.getByRole("link", { name: /Explain in detail|Read the second opinion/ }));
  await explainBtn.first().click();
  // If the app asks before sending to the cloud, confirm.
  const confirm = page.getByRole("button", { name: /Send it and explain|Send the masked copy/ });
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
  await expect(page).toHaveURL(/\/check\/explain/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/second opinion/i);

  const sentBox = page.getByRole("region", { name: "Sent to Gemini, masked" });
  await expect(sentBox).toBeVisible();
  await expect(sentBox).toContainText("Phone 1"); // [PHONE_1] rendered as a chip
  await expect(sentBox).not.toContainText("0321 0000917");
  await expect(sentBox).not.toContainText("Bilal");

  await expect.poll(() => calls.filter((c) => c.kind === "opinion").length, { timeout: 30_000 }).toBeGreaterThanOrEqual(1);
  const opinionBody = calls.find((c) => c.kind === "opinion")!.body;
  expect(opinionBody).toContain("[PHONE_1]");
  expect(norm(opinionBody)).not.toContain(norm("0321 0000917"));
  // The name comes back only on this page (unmasked on the client).
  await expect(page.getByText("Someone is pretending to be Bilal")).toBeVisible({ timeout: 30_000 });

  // ---- History has the entry ----
  await page.goto("/history");
  await expect(page.getByRole("heading", { level: 1, name: "Your past checks" })).toBeVisible();
  const row = page.locator(".hrow-item").first();
  await expect(row).toBeVisible();
  await expect(row).toContainText(/Family emergency/i);
  await expect(page.locator(".hlist")).not.toContainText("0321 0000917");
  await expect(page.locator(".hlist")).not.toContainText("Bilal");

  // ---- Scams this week: real Firestore seed rows ----
  await page.goto("/community");
  await expect(page.locator(".cm-table tbody tr").first()).toBeVisible({ timeout: 30_000 });
  expect(await page.locator(".cm-table tbody tr").count()).toBeGreaterThanOrEqual(5);
  await expect(page.getByText(/example reports added by the ScamShield team/)).toBeVisible();
  await expect(page.locator("svg.spark").first()).toHaveAttribute("aria-label", /Reports per day this week: /);

  // ---- Under the hood: the check is in the log ----
  await page.goto("/under-the-hood");
  await expect(page.getByRole("heading", { name: "Recent checks" })).toBeVisible();
  await expect(page.locator(".uth-table tbody tr").first()).toBeVisible();

  // ---- Privacy: no cloud request body ever held a fixture PII string ----
  expect(calls.length).toBeGreaterThanOrEqual(2);
  for (const c of calls) {
    const body = norm(c.body);
    for (const p of ALL_PII) {
      // Short single-word names (e.g. "Ali") can occur inside other words; check them as whole words.
      if (/^[A-Za-z]+$/.test(p)) expect(new RegExp(`\\b${p}\\b`, "i").test(c.body), `cloud body leaked name ${p}`).toBe(false);
      else expect(body, `cloud body leaked ${p}`).not.toContain(norm(p));
    }
  }
  expect(consoleErrors.filter((e) => /Privacy guard|PrivacyViolation/.test(e))).toEqual([]);
});

test("an ordinary message is answered on this laptop with zero cloud calls", async ({ page }) => {
  const calls: CloudCall[] = [];
  await hideNano(page);
  await stubCloud(page, calls, 0);
  await page.goto("/");
  await page.getByRole("button", { name: "Ordinary message" }).click();
  await expect(page).toHaveURL(/\/check$/);
  // Without Nano and with "ask before cloud" on, a message with no warning signs gets either the green quick-look
  // stamp (clearly ordinary chat) or the neutral "Not checked yet" slip (QA2W-P1-01). Neither may call the cloud.
  await expect(
    page.getByRole("img", { name: /Verdict: Looks safe/ }).or(page.getByRole("heading", { name: /haven.t checked this with Gemini yet/ })),
  ).toBeVisible();
  await expect(page.getByText(/0 bytes/).first()).toBeVisible();
  // Give any stray request a moment to show up, then prove nothing went to the cloud.
  await page.waitForTimeout(1500);
  expect(calls).toEqual([]);
});

test("the judges tour starts the example check without sending anything", async ({ page }) => {
  const calls: CloudCall[] = [];
  await hideNano(page);
  await stubCloud(page, calls, 0);
  await page.goto("/");
  await page.getByRole("link", { name: /For judges: a 2.minute tour/ }).click();
  await expect(page).toHaveURL(/\/judges$/);
  await expect(page.getByRole("heading", { level: 1, name: /For judges/ })).toBeVisible();
  await page.getByRole("button", { name: "Check the example message" }).click();
  await expect(page).toHaveURL(/\/check$/);
  // Without Nano, "ask before cloud" is on by default: the quick look, with numbered red flags, and nothing sent.
  await expect(page.getByRole("img", { name: /Verdict: Scam\. Quick check/ })).toBeVisible();
  await expect(page.locator("mark.flag").first()).toBeVisible();
  await page.waitForTimeout(1000);
  expect(calls).toEqual([]);
});

test("the screenshot check always has an example to try, and sends nothing", async ({ page }) => {
  const calls: CloudCall[] = [];
  await hideNano(page);
  await stubCloud(page, calls, 0);
  await page.goto("/check?mode=screenshot");
  await page.getByRole("button", { name: "Try it with our example screenshot" }).click();
  // Without Gemini Nano: the recorded example, labelled, with the amber stamp and numbered findings (QA3-P1-06).
  await expect(page.getByRole("note").filter({ hasText: "Example." })).toBeVisible();
  await expect(page.getByRole("img", { name: /Verdict: Check first/ })).toBeVisible();
  await expect(page.locator(".shot-side .find li")).toHaveCount(3);
  await page.waitForTimeout(500);
  expect(calls).toEqual([]);
});
