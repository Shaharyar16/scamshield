import { afterEach, describe, expect, it, vi } from "vitest";
import { startModelDownload } from "../src/lib/model.ts";
import { step2, step2Kind, step3, welcomeHtml, type WelcomeState } from "../src/welcome/view.ts";

const base: WelcomeState = {
  step: 2, model: "downloadable", downloading: false, downloadError: false, online: true, cloudWhileDownloading: true,
  sites: { whatsapp: true, gmail: true }, perms: { whatsapp: "granted", gmail: "granted" }, privacyUrl: "https://example.test/privacy",
};

describe("step 2: model states", () => {
  it.each<[Partial<WelcomeState>, string]>([
    [{}, "downloadable"],
    [{ model: "downloading" }, "downloading"],
    [{ downloading: true }, "downloading"],
    [{ model: "available" }, "available"],
    [{ model: "unavailable" }, "unavailable"],
    [{ downloadError: true }, "error"],
    [{ model: "downloading", online: false }, "offline"],
  ])("%o -> %s", (over, want) => {
    expect(step2Kind({ ...base, ...over })).toBe(want);
  });

  it("copy for each state, Next always available", () => {
    expect(step2(base)).toContain("Download Gemini Nano");
    expect(step2(base)).toContain("Chrome needs to download Gemini Nano once");
    const dl = step2({ ...base, model: "downloading", progress: 0.5 });
    expect(dl).toContain("50%");
    expect(dl).toContain('aria-valuenow="50"');
    expect(dl).toContain("Usually takes a few minutes");
    const unknown = step2({ ...base, model: "downloading" });
    expect(unknown).toContain("indeterminate");
    expect(unknown).not.toMatch(/\d+%/); // never a made-up percentage
    expect(step2({ ...base, model: "available" })).toContain("Gemini Nano is ready on this laptop.");
    const un = step2({ ...base, model: "unavailable" });
    expect(un).toContain("This laptop can’t run Gemini Nano");
    expect(un).toContain("https://example.test/privacy");
    expect(un).not.toContain('data-act="download"');
    expect(step2({ ...base, downloadError: true })).toContain("The download stopped. Check your internet connection, then try again.");
    expect(step2({ ...base, model: "downloading", online: false })).toContain("The download will carry on when you’re back online.");
    for (const m of ["downloadable", "downloading", "available", "unavailable"] as const) expect(step2({ ...base, model: m })).toContain('data-act="next"');
  });

  it("quick-look line when the cloud isn't used while downloading", () => {
    expect(step2({ ...base, cloudWhileDownloading: false })).toContain("Until it finishes, messages get the quick look only.");
    expect(step2(base)).toContain("You’re protected already.");
  });
});

describe("step 3 and done", () => {
  it("toggles and permission states", () => {
    expect(step3(base)).toContain('aria-checked="true"');
    expect(step3({ ...base, sites: { whatsapp: false, gmail: true } })).toMatch(/WhatsApp Web<span>Off<\/span>/);
    const withheld = step3({ ...base, perms: { whatsapp: "withheld", gmail: "granted" } });
    expect(withheld).toContain("Chrome isn’t letting ScamShield read WhatsApp Web. Choose Allow to fix it.");
    expect(withheld).toContain('data-allow="whatsapp"');
    expect(step3({ ...base, perms: { whatsapp: "declined", gmail: "granted" } })).toContain("ScamShield can’t watch WhatsApp Web until you allow it.");
  });

  it("header shows the step in text, done screen has both buttons", () => {
    expect(welcomeHtml({ ...base, step: 1 })).toContain("Step 1 of 3");
    expect(welcomeHtml({ ...base, step: 1 })).toContain("ScamShield checks your messages for scams, right on this laptop.");
    const done = welcomeHtml({ ...base, step: "done" });
    expect(done).toContain("You’re all set.");
    expect(done).toContain("Open WhatsApp Web");
    expect(done).toContain("Try it on the website first");
  });
});

describe("startModelDownload (fake LanguageModel)", () => {
  const g = globalThis as Record<string, unknown>;
  afterEach(() => {
    delete g.LanguageModel;
    delete g.chrome;
  });

  function fakeChrome() {
    const saved: unknown[] = [];
    g.chrome = { storage: { local: { set: async (x: unknown) => void saved.push(x) } } };
    return saved;
  }

  it("reports 10%, 50%, 100%, then the ready status, and saves progress for the popup", async () => {
    const saved = fakeChrome();
    let status = "downloading";
    g.LanguageModel = {
      availability: async () => status,
      create: async (opts: { monitor?: (m: { addEventListener: (t: string, cb: (e: { loaded: number }) => void) => void }) => void }) => {
        const listeners: ((e: { loaded: number }) => void)[] = [];
        opts.monitor?.({ addEventListener: (_t, cb) => listeners.push(cb) });
        for (const loaded of [0.1, 0.5, 1]) listeners.forEach((cb) => cb({ loaded }));
        status = "available";
        return { destroy: () => undefined };
      },
    };
    const seen: number[] = [];
    expect(await startModelDownload((p) => seen.push(p))).toBe("available");
    expect(seen).toEqual([0.1, 0.5, 1]);
    expect(saved.length).toBeGreaterThanOrEqual(3);
  });

  it("create() failing rejects, so the page shows the download-error copy", async () => {
    fakeChrome();
    g.LanguageModel = { availability: async () => "downloadable", create: vi.fn(async () => { throw new Error("network"); }) };
    await expect(startModelDownload()).rejects.toThrow("network");
  });

  it("no LanguageModel: no download attempted", async () => {
    fakeChrome();
    expect(await startModelDownload()).toBe("unavailable");
  });
});
