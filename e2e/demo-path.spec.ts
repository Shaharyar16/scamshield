// The demo path a judge follows: landing → try box → /check (quick look, then a verdict) → second opinion →
// history → scams this week → under the hood.
//
// Rules for this suite:
// - Gemini Nano is hidden (LanguageModel removed before any script runs), so checks take the masked cloud path.
// - EVERY cloud model call is intercepted and answered with canned JSON. No real Gemini quota is ever spent;
//   any request to a Gemini endpoint that isn't stubbed fails the test.
// - Every request body sent to the cloud is recorded and checked: it must never contain fixture PII.
// - Firestore reads (the community board) are real.
import { expect, test, type Page, type Route } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

interface Fixture { id: string; text: string; pii?: string[] }
const fixtures: Fixture[] = JSON.parse(readFileSync(resolve(process.cwd(), "packages/core/test/fixtures/messages.json"), "utf8"));
const S04 = fixtures.find((f) => f.id === "s04")!; // "Ammi, it's me Bilal… new number 0321 0000917… send Rs 35,000 to 0110 0000 4455…"
const ALL_PII = fixtures.flatMap((f) => f.pii ?? []);
const norm = (s: string) => s.replace(/[\s.\-]/g, "").toLowerCase();

/** Canned stage-1 verdict. Quotes are real substrings of s04 so the UI can underline them. */
const VERDICT = {
  verdict: "scam",
  confidence: 0.93,
  category: "family_emergency",
  redFlags: [
    { quote: "this is my new number", reason: "A new number asking for money is a common trick." },
    { quote: "Don't call", reason: "They don't want you to check with the real person." },
  ],
  advice: "Call your family member on the number you already have before you send anything.",
  names: [],
  language: "en",
};

/** Canned second opinion. [PERSON_1] must be swapped back to the real name on the client only. */
const OPINION = {
  verdict: "scam",
  confidence: 0.95,
  category: "family_emergency",
  title: "Someone is pretending to be [PERSON_1]",
  explanation: "A new number, an urgent money request and a request not to call are the usual signs of this scam.",
  steps: ["Don't send money.", "Call [PERSON_1] on the old number you already have.", "Block the new number."],
  reportTo: ["Report the number to PTA."],
};

const geminiResponse = (obj: unknown) => ({
  candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify(obj) }] }, finishReason: "STOP", index: 0 }],
  usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50, totalTokenCount: 150 },
});

interface CloudCall { url: string; body: string; kind: "verdict" | "opinion" }

async function stubCloud(page: Page, calls: CloudCall[], delayMs = 1500) {
  const handler = async (route: Route) => {
    const req = route.request();
    const body = req.postData() ?? "";
    if (!/:generateContent|:streamGenerateContent/.test(req.url())) return route.fulfill({ status: 404, body: "{}" });
    // Second opinions carry the second-opinion schema (it has "title"/"explanation"); stage-1 carries the verdict schema.
    const kind: CloudCall["kind"] = /"explanation"/.test(body) && /"reportTo"/.test(body) ? "opinion" : "verdict";
    calls.push({ url: req.url(), body, kind });
    // A short delay so the "quick look" state is visible, like a real network call.
    await new Promise((r) => setTimeout(r, delayMs));
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(geminiResponse(kind === "opinion" ? OPINION : VERDICT)) });
  };
  await page.route(/firebasevertexai\.googleapis\.com/, handler);
  // Belt and braces: the Gemini Developer API host must never be reached for real either.
  await page.route(/generativelanguage\.googleapis\.com/, handler);
}

test.describe.configure({ mode: "serial" });

test("demo path: landing → check → second opinion → history → community → under the hood", async ({ page }) => {
  const calls: CloudCall[] = [];
  const consoleErrors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });

  // Hide Gemini Nano so the run is deterministic (MCP/automation browsers report it unavailable anyway).
  await page.addInitScript(() => {
    try {
      Object.defineProperty(window, "LanguageModel", { value: undefined, configurable: true, writable: true });
    } catch {
      /* ignore */
    }
  });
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
  const quickStamp = page.getByRole("img", { name: /Verdict: Scam\. Quick look/ });
  await expect(quickStamp).toBeVisible();
  await expect(page.getByText("Quick look, no AI").first()).toBeVisible();
  await expect(page.getByText(/0 bytes/).first()).toBeVisible();
  expect(calls.length, "the quick look must not call the cloud").toBe(0);

  // Default settings ask before any cloud call: ask for the masked cloud check and confirm it.
  await page.getByRole("button", { name: "Check with Gemini in the cloud" }).click();
  const sendMasked = page.getByRole("button", { name: /Send the masked copy|Send it/ });
  await expect(sendMasked).toBeVisible();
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
  await page.addInitScript(() => {
    try {
      Object.defineProperty(window, "LanguageModel", { value: undefined, configurable: true, writable: true });
    } catch {
      /* ignore */
    }
  });
  await stubCloud(page, calls, 0);
  await page.goto("/");
  await page.getByRole("button", { name: "Ordinary message" }).click();
  await expect(page).toHaveURL(/\/check$/);
  await expect(page.getByRole("img", { name: /Verdict: Looks safe/ })).toBeVisible();
  await expect(page.getByText(/0 bytes/).first()).toBeVisible();
  // Give any stray request a moment to show up, then prove nothing went to the cloud.
  await page.waitForTimeout(1500);
  expect(calls).toEqual([]);
});
