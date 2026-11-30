// Urdu UI (PLAN Phase 9.1): the English | اردو switch, right-to-left layout, Urdu stamp text from core labelsFor("ur"),
// no sideways scroll at 390 and 1280 px, no serious/critical axe violations, and switching back restores English.
// Cloud model calls are stubbed (no real quota). Set URDU_SHOTS=1 to also write docs/screenshots/urdu-*.png.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { labelsFor } from "../packages/core/src/i18n.ts";
import { PRACTICE_BANK } from "../packages/core/src/practice.ts";
import { PRACTICE_BANK_UR } from "../packages/core/src/practice.ur.ts";
import { S04, hideNano, stubCloud, type CloudCall } from "./helpers";

test.use({ reducedMotion: "reduce" });

const UR = labelsFor("ur");
const SHOTS = !!process.env.URDU_SHOTS;
const shot = (page: Page, name: string, fullPage = false) =>
  SHOTS ? page.screenshot({ path: `docs/screenshots/${name}.png`, fullPage }) : Promise.resolve();

async function noSidewaysScroll(page: Page, label: string) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, `horizontal overflow at ${label}`).toBeLessThanOrEqual(0);
}

async function axeClean(page: Page, label: string) {
  await page.waitForTimeout(400);
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  const report = bad.map((v) => `${v.id} [${v.impact}] ${v.help}\n    ${v.nodes.slice(0, 6).map((n) => n.target.join(" ")).join("\n    ")}`).join("\n");
  expect(bad, `axe violations (${label}):\n${report}`).toEqual([]);
}

/** /check in Urdu: paste s04, quick check, then the masked cloud check (stubbed), confirmed in the dialog. */
async function urduScamResult(page: Page) {
  await page.getByRole("textbox", { name: "آپ کو آیا ہوا پیغام" }).fill(S04.text);
  await page.getByRole("button", { name: "یہ پیغام چیک کریں" }).click();
  await page.getByRole("button", { name: "کلاؤڈ میں Gemini سے چیک کروائیں (چھپا کر)" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "چھپائی ہوئی کاپی بھیجیں" }).click();
  await expect(page.locator(".slip .tag.cloud").filter({ hasText: "کلاؤڈ، چھپا کر" })).toBeVisible({ timeout: 30_000 });
}

test.describe("Urdu UI", () => {
  test("switch to اردو on /check, check a scam, mirror the page, switch back", async ({ page }) => {
    const calls: CloudCall[] = [];
    await hideNano(page);
    await stubCloud(page, calls, 300);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/check");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");

    // The switch: a labelled group of two toggle buttons, English pressed.
    const urdu = page.getByRole("button", { name: "اردو" }).first();
    await expect(page.getByRole("button", { name: "English" }).first()).toHaveAttribute("aria-pressed", "true");
    await urdu.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("html")).toHaveAttribute("lang", "ur");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(urdu).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveTitle(/پیغام چیک کریں/);

    await urduScamResult(page);
    // Stamp words come from core labelsFor("ur"), not from the web strings file.
    const stamp = UR.stampFor("scam", 0.93);
    await expect(page.locator(".slip .stamp .big").first()).toHaveText(stamp.big);
    await expect(page.getByRole("img", { name: `فیصلہ: ${stamp.big}۔ ${stamp.small}` }).first()).toBeVisible();
    await expect(page.locator(".slip .kind")).toHaveText(UR.categoryLabel("family_emergency"));
    await expect(page.locator(".slip h2")).toHaveText(UR.nextStepFor({ verdict: "scam", category: "family_emergency" })!);
    // Only masked text went to the (stubbed) cloud.
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) expect(c.body).not.toContain("0321 0000917");

    // The pasted English message keeps its own direction and language inside the RTL page.
    await expect(page.locator(".msg-text")).toHaveAttribute("lang", "en");
    // The slip sits on the start (right) side in RTL: its right edge is right of the message column's.
    const [slip, msg] = await Promise.all([page.locator(".check-side").boundingBox(), page.locator(".check-main").boundingBox()]);
    expect(slip!.x).toBeLessThan(msg!.x);

    await noSidewaysScroll(page, "1280");
    await axeClean(page, "1280");
    await shot(page, "urdu-check-scam");

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await noSidewaysScroll(page, "390");
    await axeClean(page, "390");
    await shot(page, "urdu-check-scam-390");

    // Back to English: from the phone menu.
    await page.getByRole("button", { name: "مینو" }).click();
    await page.locator("#site-menu").getByRole("button", { name: "English" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await expect(page.locator(".slip .stamp .big").first()).toHaveText("Scam");
    await expect(page.locator(".slip h2")).toHaveText(labelsFor("en").nextStepFor({ verdict: "scam", category: "family_emergency" })!);

    // The choice is remembered.
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });

  test("?lang=ur opens the landing page in Urdu and is saved", async ({ page }) => {
    await hideNano(page);
    await stubCloud(page, [], 300);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/?lang=ur");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page).not.toHaveURL(/lang=/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("جواب دینے سے پہلے جان لیں کہ یہ فراڈ ہے۔");
    await noSidewaysScroll(page, "landing 1280");
    await axeClean(page, "landing 1280");
    await shot(page, "urdu-landing");
    await page.goto("/privacy");
    await expect(page.locator("html")).toHaveAttribute("lang", "ur");
    await noSidewaysScroll(page, "privacy 1280");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await noSidewaysScroll(page, "landing 390");
  });

  test("second opinion in Urdu", async ({ page }) => {
    const calls: CloudCall[] = [];
    await hideNano(page);
    await stubCloud(page, calls, 300);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/check?lang=ur");
    await urduScamResult(page);
    await page.getByRole("button", { name: "تفصیل سے سمجھائیں" }).click();
    const confirm = page.getByRole("button", { name: /بھیجیں اور سمجھائیں|چھپائی ہوئی کاپی بھیجیں/ });
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
    // The canned cloud answer is English: in Urdu mode the guard (core urduReply.ts) shows the Urdu category name
    // and the fixed Urdu next step instead, never English or Roman Urdu.
    await expect(page.getByText("گھر کی ایمرجنسی کے نام پر پیسوں کا تقاضا").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Someone is pretending to be Bilal")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("دوسری رائے کے لیے ہم نے کیا بھیجا");
    await noSidewaysScroll(page, "explain 1280");
    await axeClean(page, "explain 1280");
    await shot(page, "urdu-explain");
  });
});

// QA8-P1-01: without Gemini Nano the round uses the practice set, and in Urdu every message, warning sign and tip is Urdu.
test("practice in Urdu: practice-set messages, signs and tips are Urdu", async ({ page }) => {
  await hideNano(page);
  await stubCloud(page, [], 300);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/practice?lang=ur");
  await page.getByRole("button", { name: "مشق شروع کریں" }).click();
  const urTexts = new Set(Object.values(PRACTICE_BANK_UR).map((u) => u.text));
  const urdu = /[؀-ۿ]/;
  for (let round = 0; round < 3; round++) {
    await expect(page.getByRole("button", { name: "یہ فراڈ ہے" })).toBeVisible({ timeout: 30_000 });
    const text = (await page.locator(".pr-msg .msg-text").textContent())!.trim();
    expect(urTexts.has(text), `message is an Urdu practice-set text: ${text}`).toBe(true);
    await expect(page.locator(".pr-msg .msg-text")).toHaveAttribute("lang", "ur");
    await page.getByRole("button", { name: "یہ فراڈ ہے" }).click();
    const slip = page.locator(".pr-slip");
    await expect(slip).toBeVisible();
    const entry = Object.entries(PRACTICE_BANK_UR).find(([, u]) => u.text === text)!;
    const english = PRACTICE_BANK.find((i) => i.id === entry[0])!;
    await expect(slip.locator(".do p")).toHaveText(entry[1].tip);
    // No English teaching text left: the reasons / why-fine lines are the Urdu ones.
    const lines = await slip.locator(english.kind === "scam" ? ".pr-flags li span[dir=auto]" : ".pr-why li").allTextContents();
    expect(lines.length).toBe(english.kind === "scam" ? english.redFlags.length : english.whySafe.length);
    for (const l of lines) expect(urdu.test(l), `Urdu line: ${l}`).toBe(true);
    if (round === 0) {
      await noSidewaysScroll(page, "practice feedback 1280");
      await axeClean(page, "practice feedback 1280");
      await shot(page, "urdu-practice");
    }
    await page.getByRole("button", { name: "اگلا پیغام" }).click();
  }
});

// Every page in Urdu: right to left, no sideways scroll at 1280 and 390 px, no serious/critical axe violations.
const ROUTES = ["/", "/check", "/history", "/history?demo=1", "/community", "/privacy", "/under-the-hood", "/practice", "/family", "/family?example=1", "/judges", "/check?mode=screenshot", "/nope"];
for (const w of [
  { label: "1280", width: 1280, height: 800 },
  { label: "390", width: 390, height: 844 },
]) {
  test(`every page in Urdu at ${w.label}px: RTL, no overflow, axe clean`, async ({ page }) => {
    test.setTimeout(240_000);
    await hideNano(page);
    await stubCloud(page, [], 300);
    await page.setViewportSize({ width: w.width, height: w.height });
    await page.goto("/?lang=ur");
    for (const r of ROUTES) {
      await page.goto(r);
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      await expect(page.locator("main h1, h1").first()).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(600);
      await noSidewaysScroll(page, `${r} @ ${w.label}`);
      await axeClean(page, `${r} @ ${w.label}`);
    }
  });
}
