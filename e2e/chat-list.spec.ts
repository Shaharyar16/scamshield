// Chat-list row markers (whatsapp-warning.md 2a) on the practice chat (/try/chat.html), in both DOM formats.
// The extension's own modules (chat-list watcher AND the open-chat controller, served by the Vite dev server) run
// against the real page together, with rules-only checks standing in for the service worker. Shows that:
// - an unread chat whose preview is a scam gets a marker, an unread ordinary chat doesn't, read rows aren't checked;
// - the open-chat checks still work next to it (a scam in the open chat still gets its card);
// - opening the marked chat runs the full check (card) and the marker goes with the unread badge.
// No network calls: the page is static and the checks are core's rules in the page.
import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";

const fsPath = (p: string) => `/@fs/${resolve(process.cwd(), p).replace(/\\/g, "/")}`;
const MODULES = {
  chatList: fsPath("apps/extension/src/content/chatList.ts"),
  controller: fsPath("apps/extension/src/content/whatsappController.ts"),
  core: fsPath("packages/core/src/index.ts"),
};

async function startExtensionModules(page: Page) {
  await page.evaluate(async (m) => {
    const [cl, wc, core] = await Promise.all([import(/* @vite-ignore */ m.chatList), import(/* @vite-ignore */ m.controller), import(/* @vite-ignore */ m.core)]);
    const w = window as unknown as { __ss: { previews: string[]; checks: string[]; diag: unknown; alerts: string[] } };
    w.__ss = { previews: [], checks: [], diag: null, alerts: [] };
    const rules = (text: string) => {
      const h = core.analyzeHeuristics(text);
      return h.needsModel ? core.rulesOnlyVerdict(h, 0) : { ...core.rulesOnlyVerdict(h, 0), verdict: "safe" };
    };
    const controller = new wc.WhatsAppController({
      doc: document, debounceMs: 20, checkingDelayMs: 0, askBeforeCloud: () => true,
      check: async (_id: string, text: string) => (w.__ss.checks.push(text), { ok: true, result: rules(text) }),
      explain: async () => ({ ok: false, error: "offline" }), feedback: async () => ({ ok: true }),
    });
    controller.start();
    const watcher = new cl.ChatListWatcher({
      doc: document, debounceMs: 20,
      check: async (text: string) => (w.__ss.previews.push(text), { ok: true, verdict: rules(text).verdict, source: "rules" }),
      onDiag: (d: unknown) => (w.__ss.diag = d),
      onAlert: (v: string) => w.__ss.alerts.push(v),
    });
    watcher.start();
  }, MODULES);
}
const ss = (page: Page) => page.evaluate(() => (window as unknown as { __ss: { previews: string[]; checks: string[]; diag: unknown; alerts: string[] } }).__ss);

for (const mode of ["new", "legacy"] as const) {
  test(`practice chat, ${mode} DOM: a scam preview in an unread chat gets a marker; open-chat checks still work`, async ({ page }) => {
    await page.goto(`/try/chat.html${mode === "legacy" ? "?dom=legacy" : ""}`);
    await expect(page.locator(mode === "new" ? '#pane-side [role="grid"][aria-label="Chat list"] [role="row"]' : '#side [role="list"] [role="listitem"]')).toHaveCount(3);
    await startExtensionModules(page);

    // On load: only the unread, incoming row (Hostel 4B, ordinary) is checked; no marker.
    await expect.poll(async () => (await ss(page)).diag).toEqual({ found: true, rows: 3, marked: 0 });
    expect((await ss(page)).previews).toEqual(["Zain: lights off at 12 tonight"]);
    await expect(page.locator("scamshield-row-marker")).toHaveCount(0);

    // A scam arrives in a chat that isn't open, from an unknown (invented) number.
    await page.getByRole("button", { name: "A scam arrives in another chat" }).click();
    const marker = page.locator('#side [data-chat="c736"] scamshield-row-marker');
    await expect(marker).toHaveCount(1);
    await expect(marker).toHaveAttribute("aria-label", "ScamShield: Looks like a scam — open to see why. Checked from the preview.");
    await expect(marker).toHaveCSS("pointer-events", "none");
    await expect.poll(async () => (await ss(page)).diag).toEqual({ found: true, rows: 4, marked: 1 });
    expect((await ss(page)).alerts).toEqual(["scam"]);
    // The marker stays inside its row's own box (nothing spills over WhatsApp's controls or the next row).
    // The unread badge stays fully inside the row and is not covered or pushed out.
    const [rowBox, markBox, badgeBox] = await Promise.all([
      page.locator('#side [data-chat="c736"]').boundingBox(), marker.boundingBox(), page.locator('#side [data-chat="c736"] .badge').boundingBox(),
    ]);
    expect(markBox!.y).toBeGreaterThanOrEqual(rowBox!.y);
    expect(markBox!.y + markBox!.height).toBeLessThanOrEqual(rowBox!.y + rowBox!.height);
    expect(markBox!.x + markBox!.width).toBeLessThanOrEqual(badgeBox!.x);
    expect(badgeBox!.x + badgeBox!.width).toBeLessThanOrEqual(rowBox!.x + rowBox!.width);
    if (process.env.SCAMSHIELD_SHOTS && mode === "new") await page.screenshot({ path: "docs/screenshots/ext-chatlist-marker.png" });

    // The open-chat checks are untouched: a scam in the open chat still gets its warning card.
    await page.getByRole("button", { name: "A fake prize message" }).click();
    await expect(page.locator("#main scamshield-card")).toHaveCount(1);

    // Opening the marked chat: the full open-chat check runs on the unread message, and the marker goes.
    await page.locator('#side [data-chat="c736"]').click();
    await expect(page.locator("#main header b")).toHaveText("+92 300 0000736");
    await expect(page.locator("#main scamshield-card")).toHaveCount(1);
    await expect(page.locator("scamshield-row-marker")).toHaveCount(0);
    await expect.poll(async () => (await ss(page)).diag).toEqual({ found: true, rows: 4, marked: 0 });
    const s = await ss(page);
    expect(s.checks.some((t) => t.startsWith("Aap ka parcel customs"))).toBe(true);
    expect(s.checks.some((t) => t.startsWith("Mubarak ho!"))).toBe(true);
    if (process.env.SCAMSHIELD_SHOTS && mode === "new") await page.screenshot({ path: "docs/screenshots/ext-chatlist-opened.png" });
  });
}

test("a page whose chat list matches nothing: no markers, no checks, 'not recognised'", async ({ page }) => {
  await page.goto("/try/chat.html");
  // Strip every role / id the watcher looks for from the chat list, as an unknown future layout might.
  await page.evaluate(() => {
    const pane = document.getElementById("pane-side")!;
    pane.removeAttribute("id");
    pane.querySelectorAll("[role]").forEach((el) => el.removeAttribute("role"));
  });
  const before = await page.locator("#side").innerHTML();
  await startExtensionModules(page);
  await expect.poll(async () => (await ss(page)).diag).toEqual({ found: false, rows: 0, marked: 0 });
  expect((await ss(page)).previews).toEqual([]);
  await expect(page.locator("scamshield-row-marker")).toHaveCount(0);
  expect(await page.locator("#side").innerHTML()).toBe(before);
  // The open chat is still checked.
  await page.getByRole("button", { name: "A fake prize message" }).click();
  await expect(page.locator("#main scamshield-card")).toHaveCount(1);
});
