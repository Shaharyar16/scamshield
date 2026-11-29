// The practice chat (/try/chat.html) in both WhatsApp Web DOM formats (P0, 2026-11-29): the NEW one by default
// (bare data-id, [data-icon="tail-in"/"tail-out"] on the first bubble of a group only) and ?dom=legacy
// ("false_/true_" data-id prefix). The extension's own selector module (apps/extension/src/content/
// whatsappSelectors.ts, served by the Vite dev server) runs against the real page and must find exactly the
// incoming messages. No network calls: the page is static and the module is pure DOM code.
import { expect, test } from "@playwright/test";
import { resolve } from "node:path";

const SELECTORS = `/@fs/${resolve(process.cwd(), "apps/extension/src/content/whatsappSelectors.ts").replace(/\\/g, "/")}`;

interface Seen {
  dom: string | null;
  ids: string[];
  tails: (string | null)[];
  sides: string[];
  incoming: string[];
}

for (const mode of ["new", "legacy"] as const) {
  test(`practice chat, ${mode} DOM: the extension's selectors find only the incoming messages`, async ({ page }) => {
    await page.goto(`/try/chat.html${mode === "legacy" ? "?dom=legacy" : ""}`);
    await page.getByRole("button", { name: "A fake prize message" }).click();
    await page.getByRole("button", { name: /family emergency/ }).click();
    await page.getByRole("button", { name: "An ordinary message" }).click();
    await expect(page.locator('#main [role="row"]')).toHaveCount(5);

    const seen = await page.evaluate(async (path): Promise<Seen> => {
      const m = await import(/* @vite-ignore */ path);
      const panel = m.findPanel(document);
      const all = m.messageElements(panel) as HTMLElement[];
      return {
        dom: document.documentElement.getAttribute("data-chat-dom"),
        ids: all.map((el) => el.getAttribute("data-id") ?? ""),
        tails: all.map((el) => el.querySelector("[data-icon]")?.getAttribute("data-icon") ?? null),
        sides: (m.classify(all, panel) as { side: string | null; rule: string | null }[]).map((c) => `${c.side}:${c.rule}`),
        incoming: (m.extractIncoming(panel) as { text: string }[]).map((x) => x.text.slice(0, 24)),
      };
    }, SELECTORS);

    expect(seen.dom).toBe(mode);
    expect(seen.incoming).toEqual(["Assalam o alaikum", "Mubarak ho! Aap ka numbe", "Ammi, it's me Bilal. My ", "Sir, the quiz has been m"]);
    if (mode === "new") {
      for (const id of seen.ids) expect(id.split("_").length, id).toBe(1);
      // Only the first bubble of each group has a tail; the three new messages after the outgoing one form one group.
      expect(seen.tails).toEqual(["tail-in", "tail-out", "tail-in", null, null]);
      expect(seen.sides).toEqual(["in:tail", "out:tail", "in:tail", "in:inherit", "in:inherit"]);
    } else {
      expect(seen.ids.map((id) => id.split("_")[0])).toEqual(["false", "true", "false", "false", "false"]);
      expect(seen.tails).toEqual([null, null, null, null, null]);
      expect(seen.sides).toEqual(["in:legacy", "out:legacy", "in:legacy", "in:legacy", "in:legacy"]);
    }
    // Incoming bubbles sit on the left, outgoing on the right (what the geometry fallback relies on).
    const lefts = await page.locator("#main [data-pre-plain-text]").evaluateAll((els) => {
      const p = document.getElementById("main")!.getBoundingClientRect();
      return els.map((e) => {
        const b = e.getBoundingClientRect();
        return b.left - p.left < p.right - b.right;
      });
    });
    expect(lefts).toEqual([true, false, true, true, true]);
  });
}
