// Accessibility: every route, at 1280 and 390 px, must have no serious or critical axe violations
// (WCAG 2.0/2.1 A and AA rules). Cloud model calls are stubbed (no real quota); Firestore reads are real.
// Reduced motion is on so stamp animations don't skew colour-contrast measurements.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { hideNano, runCloudCheck, startS04FromLanding, stubCloud, type CloudCall } from "./helpers";

test.use({ reducedMotion: "reduce" });

interface Case {
  name: string;
  /** Reach the state to audit. */
  open: (page: Page) => Promise<void>;
  /** Known violations owned by another area: QA id in docs/QA.md ("QA round 1 — axe"). */
  fixme?: string;
}

const h1 = (page: Page) => expect(page.locator("main h1, h1").first()).toBeVisible();

const CASES: Case[] = [
  { name: "landing /", open: async (p) => { await p.goto("/"); await h1(p); } },
  { name: "check /check (empty)", open: async (p) => { await p.goto("/check"); await h1(p); } },
  {
    name: "check /check (cloud result)",
    open: async (p) => {
      await startS04FromLanding(p);
      await runCloudCheck(p);
    },
    // QA1-AXE-01: color-contrast on the shared SourceTag latency (`.tag .tag-lat{opacity:.85}` in
    // apps/web/src/styles/components.css) inside the cloud tag. Owned by the shared components; remove when fixed.
    fixme: "QA1-AXE-01",
  },
  {
    name: "explain /check/explain",
    open: async (p) => {
      await startS04FromLanding(p);
      await runCloudCheck(p);
      await p.getByRole("button", { name: /Explain in detail|Read the second opinion/ }).first().click();
      const confirm = p.getByRole("button", { name: /Send it and explain|Send the masked copy/ });
      if (await confirm.isVisible().catch(() => false)) await confirm.click();
      await expect(p.getByText("Someone is pretending to be Bilal")).toBeVisible({ timeout: 30_000 });
    },
  },
  { name: "history /history (empty)", open: async (p) => { await p.goto("/history"); await expect(p.getByText("No checks yet")).toBeVisible(); } },
  {
    // ?demo=1 seeds invented sample checks; it exists only in dev builds (the e2e server is `pnpm dev:web`).
    name: "history /history (list, expanded row)",
    open: async (p) => {
      await p.goto("/history?demo=1");
      await expect(p.locator(".hrow-item")).toHaveCount(7, { timeout: 15_000 });
      await p.locator(".hrow").nth(1).click();
    },
  },
  { name: "community /community", open: async (p) => { await p.goto("/community"); await expect(p.locator(".cm-table tbody tr").first()).toBeVisible({ timeout: 30_000 }); } },
  { name: "privacy /privacy", open: async (p) => { await p.goto("/privacy"); await h1(p); } },
  { name: "under the hood /under-the-hood", open: async (p) => { await p.goto("/under-the-hood"); await expect(p.getByRole("heading", { name: "Recent checks" })).toBeVisible(); } },
  { name: "practice /practice (intro)", open: async (p) => { await p.goto("/practice"); await expect(p.getByRole("button", { name: "Start practising" })).toBeVisible(); } },
  {
    name: "practice /practice (question and feedback)",
    open: async (p) => {
      await p.goto("/practice");
      await p.getByRole("button", { name: "Start practising" }).click();
      await p.getByRole("button", { name: "It’s a scam" }).click();
      await expect(p.getByRole("button", { name: /Next message|See my score/ })).toBeVisible();
    },
  },
  { name: "family /family (signed out)", open: async (p) => { await p.goto("/family"); await expect(p.getByRole("button", { name: "Sign in with Google" })).toBeVisible({ timeout: 30_000 }); } },
  { name: "family /family?example=1", open: async (p) => { await p.goto("/family?example=1"); await expect(p.getByText(/Example — not real alerts/)).toBeVisible(); } },
  { name: "404", open: async (p) => { await p.goto("/this-page-does-not-exist"); await h1(p); } },
];

const WIDTHS = [
  { label: "1280", width: 1280, height: 800 },
  { label: "390", width: 390, height: 844 },
];

for (const w of WIDTHS) {
  test.describe(`axe @ ${w.label}px`, () => {
    test.use({ viewport: { width: w.width, height: w.height } });
    for (const c of CASES) {
      const run = c.fixme ? test.fixme : test;
      run(`${c.name} has no serious or critical violations`, async ({ page }) => {
        const calls: CloudCall[] = [];
        await hideNano(page);
        await stubCloud(page, calls, 300);
        await c.open(page);
        // Let late content (fonts, live data) settle before measuring.
        await page.waitForTimeout(400);
        const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
        const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
        const report = bad.map((v) => `${v.id} [${v.impact}] ${v.help}\n    ${v.nodes.slice(0, 6).map((n) => n.target.join(" ")).join("\n    ")}`).join("\n");
        expect(bad, `axe violations on ${c.name} at ${w.label}px:\n${report}`).toEqual([]);
      });
    }
  });
}
