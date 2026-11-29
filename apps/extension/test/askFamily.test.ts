// "Ask family before you pay" on the extension card (ask-family.md, 9.3): offscreen text, SW route, card markup,
// clipboard copy and the WhatsApp / Gmail controller flow. Fakes only; invented data (0000 blocks).
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ASK_FAMILY_STRINGS, buildAskFamilyMessage, type CheckResult, type ModelAdapters } from "@scamshield/core";
import { allowed, handleRequest, type HandlerDeps } from "../src/background/handler.ts";
import { askFamilyText, copyText } from "../src/content/askFamily.ts";
import { cardMarkup, WarningCard, type CardView } from "../src/content/card.ts";
import { WhatsAppController } from "../src/content/whatsappController.ts";
import { parseRequest, type AskFamilyResponse, type CheckResponse, type OffscreenRequest } from "../src/lib/messages.ts";
import { StatsStore, type KV } from "../src/lib/stats.ts";
import { createOffscreenHandler } from "../src/offscreen/handler.ts";
import FIXTURE from "./fixtures/whatsapp-mock.html?raw";

const MSG = "Dear Ayesha Khan, your parcel is held at the depot. Pay Rs 350 to 0311 0000482 at https://pakpost-parcel.top/pay today or it goes back.";
const PII = ["Ayesha", "Khan", "0311 0000482", "pakpost-parcel.top", "https://"];
const squash = (s: string) => s.replace(/[\s-]/g, "").toLowerCase();

const scam = (extra: Partial<CheckResult> = {}): CheckResult => ({
  verdict: "scam", confidence: 0.92, category: "courier_fee", redFlags: [], advice: "Don't pay.",
  language: "en", source: "on-device", latencyMs: 800, signals: [], stage: 1, ...extra,
});

const nano = (names: string[], verdict = "scam"): ModelAdapters => ({
  isOnDeviceAvailable: async () => true,
  runOnDevice: async () => ({ text: JSON.stringify({ verdict, confidence: 0.95, category: "courier_fee", redFlags: [], advice: "Don't pay.", names, language: "en" }) }),
  runHybrid: async () => { throw new Error("never"); },
  runCloud: async () => { throw new Error("never"); },
});

const offscreen = (names = ["Ayesha Khan"]) =>
  createOffscreenHandler({
    adapters: nano(names), modelStatus: async () => "available", cloudStatus: async () => ({ auth: true, appCheck: true }),
    online: () => true, config: () => ({ cloudEscalationEnabled: false }),
  });

describe("offscreen:ask-family", () => {
  it("masks with Gemini Nano's names, drops the link, and matches core byte for byte", async () => {
    const h = offscreen();
    const res = await h.handle({ target: "offscreen", type: "offscreen:check", id: "whatsapp:1", text: MSG, site: "whatsapp" });
    expect(res.ok).toBe(true);
    for (const lang of ["en", "ur"] as const) {
      const a = await h.handle({ target: "offscreen", type: "offscreen:ask-family", id: "whatsapp:1", lang });
      expect(a.ok).toBe(true);
      if (!a.ok) return;
      for (const v of PII) expect(squash(a.text)).not.toContain(squash(v));
      expect(a.text).toContain(ASK_FAMILY_STRINGS[lang].LINK);
      const result = res.ok ? res.result : scam();
      expect(a.text).toBe(buildAskFamilyMessage(MSG, result, ["Ayesha Khan"], lang)?.text);
      expect(Object.keys(a).sort()).toEqual(["ok", "text"]); // no names, no map
    }
  });

  it("unknown or forgotten message: unknown_message", async () => {
    const h = offscreen();
    expect(await h.handle({ target: "offscreen", type: "offscreen:ask-family", id: "nope", lang: "en" })).toEqual({ ok: false, error: "unknown_message" });
    await h.handle({ target: "offscreen", type: "offscreen:check", id: "whatsapp:2", text: MSG, site: "whatsapp" });
    await h.handle({ target: "offscreen", type: "offscreen:forget", id: "whatsapp:2" });
    expect(await h.handle({ target: "offscreen", type: "offscreen:ask-family", id: "whatsapp:2", lang: "en" })).toEqual({ ok: false, error: "unknown_message" });
  });
});

describe("service worker route", () => {
  const memKV = (): KV => ({ get: async () => ({}), set: async () => undefined });
  it("content scripts may ask; the request is validated and forwarded with the language", async () => {
    expect(allowed("ask-family", "content")).toBe(true);
    expect(parseRequest({ type: "ask-family", id: "whatsapp:1", lang: "ur" })).toEqual({ type: "ask-family", id: "whatsapp:1", lang: "ur" });
    expect(parseRequest({ type: "ask-family", id: "whatsapp:1", lang: "xx" })).toEqual({ type: "ask-family", id: "whatsapp:1", lang: "en" });
    expect(parseRequest({ type: "ask-family", id: "" })).toBeNull();
    const seen: OffscreenRequest[] = [];
    const deps: HandlerDeps = {
      toOffscreen: (async (r: OffscreenRequest) => (seen.push(r), { ok: true, text: "masked" })) as HandlerDeps["toOffscreen"],
      closeOffscreen: async () => undefined, stats: new StatsStore(memKV()), sites: async () => ({ whatsapp: true, gmail: true }),
      settings: async () => ({}), downloadProgress: async () => undefined, local: memKV(),
    };
    expect(await handleRequest({ type: "ask-family", id: "whatsapp:1", lang: "ur" }, deps)).toEqual({ ok: true, text: "masked" });
    expect(seen).toEqual([{ target: "offscreen", type: "offscreen:ask-family", id: "whatsapp:1", lang: "ur" }]);
  });
});

describe("askFamilyText", () => {
  const o = { id: "whatsapp:1", text: MSG, result: scam(), lang: "en" as const };
  it("uses the offscreen text", async () => {
    expect(await askFamilyText(o, { askFamily: async () => ({ ok: true, text: "from offscreen" }) })).toBe("from offscreen");
  });
  it("falls back to a local masked build only when the offscreen document forgot the message", async () => {
    const local = await askFamilyText(o, { askFamily: async () => ({ ok: false, error: "unknown_message" }) });
    expect(local).toBeTruthy();
    for (const v of ["0311 0000482", "pakpost-parcel.top", "https://"]) expect(squash(local!)).not.toContain(squash(v));
    expect(await askFamilyText(o, { askFamily: async () => { throw new Error("no SW"); } })).toBeTruthy();
  });
  it("a refusal stands: privacy -> nothing", async () => {
    expect(await askFamilyText(o, { askFamily: async () => ({ ok: false, error: "privacy" }) })).toBeNull();
  });
  it("never for a safe verdict", async () => {
    const ask = vi.fn(async (): Promise<AskFamilyResponse> => ({ ok: true, text: "x" }));
    expect(await askFamilyText({ ...o, result: scam({ verdict: "safe" }) }, { askFamily: ask })).toBeNull();
    expect(ask).not.toHaveBeenCalled();
  });
});

describe("copyText", () => {
  afterEach(() => vi.restoreAllMocks());
  it("uses the Clipboard API", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    expect(await copyText("hello", document)).toBe(true);
    expect(writeText).toHaveBeenCalledWith("hello");
  });
  it("falls back to a hidden textarea + execCommand, and leaves nothing behind", async () => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { throw new Error("denied"); } }, configurable: true });
    let copied = "";
    (document as unknown as { execCommand: (c: string) => boolean }).execCommand = (c: string) => {
      copied = c === "copy" ? (document.activeElement as HTMLTextAreaElement).value : "";
      return true;
    };
    expect(await copyText("fallback text", document)).toBe(true);
    expect(copied).toBe("fallback text");
    expect(document.querySelector("textarea")).toBeNull();
  });
});

describe("card markup", () => {
  const view = (r: CheckResult, extra: Partial<Extract<CardView, { kind: "verdict" }>> = {}): CardView => ({
    kind: "verdict", result: r, linksOff: false, expanded: false, opinion: { status: "idle" }, askBeforeCloud: true, cloudEnabled: true,
    askFamily: { copied: false }, ...extra,
  });
  const btn = (html: string) => (html.match(/data-action="ask-family"/g) ?? []).length;

  it("scam and check first: one quiet (ghost) button in the UI language", () => {
    const en = cardMarkup(view(scam()), "en");
    expect(btn(en)).toBe(1);
    expect(en).toContain(`class="btn ghost" data-action="ask-family">${ASK_FAMILY_STRINGS.en.BUTTON}`);
    expect(btn(cardMarkup(view(scam({ verdict: "suspicious" })), "en"))).toBe(1);
    expect(cardMarkup(view(scam()), "ur")).toContain(ASK_FAMILY_STRINGS.ur.BUTTON);
    expect(btn(cardMarkup(view(scam(), { variant: "email" }), "en"))).toBe(1);
  });
  it("not while the quick card waits for Gemini Nano, and not without the flag", () => {
    expect(btn(cardMarkup(view(scam(), { pending: true }), "en"))).toBe(0);
    expect(btn(cardMarkup(view(scam(), { askFamily: undefined }), "en"))).toBe(0);
  });
  it("copied: the COPIED line as a status", () => {
    const html = cardMarkup(view(scam(), { askFamily: { copied: true } }), "en");
    expect(html).toContain(`role="status">${ASK_FAMILY_STRINGS.en.COPIED}`);
    expect(cardMarkup(view(scam()), "en")).not.toContain(ASK_FAMILY_STRINGS.en.COPIED);
  });
});

describe("WhatsApp controller: tap -> copy -> 'Copied'", () => {
  const settle = async (n = 30) => {
    for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 2));
  };
  let seq = 0;
  function addRow(text: string): HTMLElement {
    const row = document.createElement("div");
    row.setAttribute("role", "row");
    row.innerHTML = `<div tabindex="-1" data-id="false_923110000482@c.us_3EB0AF${seq++}"><div class="bubble"><div class="copyable-text" data-pre-plain-text="[10:42, 29/11/2026] +92 311 0000482: "><div><span dir="ltr"><span>${text}</span></span></div></div></div></div>`;
    document.querySelector('#main [role="application"]')!.appendChild(row);
    return row.querySelector("[data-id]") as HTMLElement;
  }
  beforeEach(() => {
    document.documentElement.innerHTML = FIXTURE.replace(/^[\s\S]*?<html[^>]*>/i, "").replace(/<\/html>\s*$/i, "");
  });

  it("copies the offscreen text and shows the status line; the raw text never goes to the clipboard", async () => {
    const writeText = vi.fn(async (_t: string) => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const askFamily = vi.fn(async (): Promise<AskFamilyResponse> => ({ ok: true, text: "ScamShield says a message I got is a scam: [Person 1]" }));
    const check = vi.fn(async (): Promise<CheckResponse> => ({ ok: true, result: scam() }));
    const c = new WhatsAppController({ doc: document, check, explain: vi.fn(), feedback: vi.fn(async () => ({ ok: true as const })), askBeforeCloud: () => true, askFamily, debounceMs: 1, checkingDelayMs: 0 });
    c.start();
    await settle();
    const msg = addRow("Dear Ayesha Khan, your parcel is held. Pay Rs 350 to 0311 0000482 today.");
    await settle();
    const host = msg.nextElementSibling as HTMLElement;
    expect(host.tagName.toLowerCase()).toBe("scamshield-card");
    // The shadow root is closed: reach it through the controller's card (tests only).
    const card = (c as unknown as { entries: Map<string, { card?: WarningCard }> }).entries;
    const shadow = [...card.values()].find((e) => e.card?.host === host)!.card!._shadow;
    shadow.querySelector<HTMLButtonElement>('[data-action="ask-family"]')!.click();
    await settle();
    expect(askFamily).toHaveBeenCalledWith(expect.any(String), "en");
    expect(writeText).toHaveBeenCalledWith("ScamShield says a message I got is a scam: [Person 1]");
    expect(shadow.querySelector('[role="status"].askfam-done')?.textContent).toBe(ASK_FAMILY_STRINGS.en.COPIED);
    expect(shadow.activeElement?.getAttribute("data-action")).toBe("ask-family");
    c.stop();
  });

  it("a refused build copies nothing and shows nothing", async () => {
    const writeText = vi.fn(async (_t: string) => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const c = new WhatsAppController({
      doc: document, check: async () => ({ ok: true, result: scam() }), explain: vi.fn(), feedback: vi.fn(async () => ({ ok: true as const })),
      askBeforeCloud: () => true, askFamily: async () => ({ ok: false, error: "privacy" }), debounceMs: 1, checkingDelayMs: 0,
    });
    c.start();
    await settle();
    const msg = addRow("Pay Rs 350 to 0311 0000482 today or your parcel goes back.");
    await settle();
    const entries = (c as unknown as { entries: Map<string, { card?: WarningCard }> }).entries;
    const shadow = [...entries.values()].find((e) => e.card?.host === msg.nextElementSibling)!.card!._shadow;
    shadow.querySelector<HTMLButtonElement>('[data-action="ask-family"]')!.click();
    await settle();
    expect(writeText).not.toHaveBeenCalled();
    expect(shadow.querySelector(".askfam-done")).toBeNull();
    c.stop();
  });
});
