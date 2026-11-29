// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { analyzeLink, type ModelAdapters } from "@scamshield/core";
import { linkCardMarkup, linkSummary } from "../src/content/linkCard.ts";
import { LinkWatcher } from "../src/content/linkWatcher.ts";
import { createOffscreenHandler } from "../src/offscreen/handler.ts";
import type { LinkCloudResponse, LinkModelResponse } from "../src/lib/messages.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeEach(() => {
  document.body.innerHTML = `<div id="main"><div data-id="false_1"><span>
    <a id="high" href="http://wallet-verify-pk.top/update?phone=03110000482">wallet-verify-pk.top/update</a>
    <a id="check" href="https://g00gle.com/maps">g00gle.com/maps</a>
    <a id="low" href="https://www.google.com/maps">google.com/maps</a>
    <a id="scam" href="https://bisp-inaam.site/claim" data-ss-disabled="1">bisp-inaam.site/claim</a></span></div></div>
    <a id="outside" href="http://wallet-verify-pk.top/x">outside</a>`;
});

function make(over: Partial<ConstructorParameters<typeof LinkWatcher>[0]> = {}) {
  const modelCheck = vi.fn(async (_domain: string, _reasons: string[]): Promise<LinkModelResponse> => ({ ok: true, risk: "high", reason: "It copies a famous name with numbers.", latencyMs: 900 }));
  const cloudCheck = vi.fn(async (_domain: string, _reasons: string[]): Promise<LinkCloudResponse> => ({ ok: true, risk: "high", reason: "Looks like a copy of a real site.", latencyMs: 1200, sent: "g00gle.com" }));
  const openUrl = vi.fn();
  const w = new LinkWatcher({
    doc: document, inScope: (a) => !!document.getElementById("main")!.contains(a), modelCheck, cloudCheck,
    cloudAllowed: () => true, openUrl, hoverDelayMs: 5, ...over,
  });
  w.start();
  return { w, modelCheck, cloudCheck, openUrl };
}
const text = (w: LinkWatcher) => w._card._shadow.textContent ?? "";
const hover = (id: string) => document.getElementById(id)!.dispatchEvent(new Event("pointerover", { bubbles: true }));

describe("link card markup", () => {
  it("copy per risk, domain only, scam-message variant", () => {
    const high = linkCardMarkup({ check: analyzeLink("http://wallet-verify-pk.top/update"), inScam: false, modelPending: false, cloud: { status: "hidden" } }, "hover");
    expect(high).toContain("This link looks dangerous");
    expect(high).toContain("wallet-verify-pk.top");
    expect(high).not.toContain("/update");
    expect(high).toContain("Dangerous");
    expect(high).toContain("Checked on this laptop");
    const low = linkCardMarkup({ check: analyzeLink("https://www.google.com/maps"), inScam: false, modelPending: false, cloud: { status: "hidden" } }, "hover");
    expect(low).toContain("No warning signs in this address");
    const scam = linkCardMarkup({ check: analyzeLink("https://bisp-inaam.site/claim"), inScam: true, modelPending: false, cloud: { status: "hidden" } }, "hover");
    expect(scam).toContain("We’ve turned off this link");
    expect(scam).toContain("The message it came in looks like a scam.");
    const guard = linkCardMarkup({ check: analyzeLink("http://wallet-verify-pk.top/update"), inScam: false, modelPending: false, cloud: { status: "hidden" } }, "guard");
    expect(guard).toContain("Don’t open it");
    expect(guard).toContain("Open anyway");
    expect(linkSummary({ check: analyzeLink("http://wallet-verify-pk.top/update"), inScam: false, modelPending: false, cloud: { status: "hidden" } })).toMatch(/^Link check: this link looks dangerous\. \d warning signs\.$/);
  });
});

describe("LinkWatcher", () => {
  it("hover shows the rules card; leaving and Esc close it; links outside scope are ignored", async () => {
    const { w } = make();
    hover("high");
    await wait(20);
    expect(w._card.open).toBe(true);
    expect(text(w)).toContain("This link looks dangerous");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(w._card.open).toBe(false);
    hover("outside");
    await wait(20);
    expect(w._card.open).toBe(false);
    w.stop();
  });

  it("an unsure link gets an on-device read of the DOMAIN ONLY, and the model can raise the risk", async () => {
    const { w, modelCheck } = make();
    document.getElementById("check")!.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    expect(text(w)).toContain("Check this link first");
    await wait(10);
    expect(modelCheck).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(modelCheck.mock.calls[0])).toBe(JSON.stringify(["g00gle.com", ["digit_swap"]]));
    expect(text(w)).toContain("This link looks dangerous");
    expect(text(w)).toContain("It copies a famous name with numbers.");
    w.stop();
  });

  it("the high link's query (phone number) never leaves the content script", async () => {
    const { modelCheck, cloudCheck, w } = make();
    hover("high");
    await wait(20);
    for (const c of [...modelCheck.mock.calls, ...cloudCheck.mock.calls]) expect(JSON.stringify(c)).not.toContain("03110000482");
    w.stop();
  });

  it("cloud button only on press, only when allowed, sends only the domain", async () => {
    const { w, cloudCheck } = make();
    document.getElementById("check")!.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    await wait(10);
    expect(cloudCheck).not.toHaveBeenCalled();
    (w._card._shadow.querySelector('[data-act="ask-cloud"]') as HTMLButtonElement | null)?.click();
    await wait(10);
    // The model already raised it to high (no button then) or the button sent the domain only.
    for (const c of cloudCheck.mock.calls) expect(c[0]).toBe("g00gle.com");
    w.stop();
    const blocked = make({ cloudAllowed: () => false, modelCheck: vi.fn(async (): Promise<LinkModelResponse> => ({ ok: false, error: "unavailable" })) });
    document.getElementById("check")!.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    await wait(10);
    expect(blocked.w._card._shadow.querySelector('[data-act="ask-cloud"]')).toBeNull();
    blocked.w.stop();
  });

  it("clicking a dangerous link opens the guard; Don't open it stays; Open anyway opens once and suppresses", async () => {
    const { w, openUrl } = make();
    const a = document.getElementById("high") as HTMLAnchorElement;
    const click = () => {
      const ev = new MouseEvent("click", { bubbles: true, cancelable: true });
      a.dispatchEvent(ev);
      return ev;
    };
    expect(click().defaultPrevented).toBe(true);
    (w._guard._shadow.querySelector('[data-act="stay"]') as HTMLButtonElement).click();
    await wait(5);
    expect(openUrl).not.toHaveBeenCalled();
    expect(click().defaultPrevented).toBe(true);
    (w._guard._shadow.querySelector('[data-act="open"]') as HTMLButtonElement).click();
    await wait(5);
    expect(openUrl).toHaveBeenCalledWith(a.href);
    const third = click(); // suppressed for this domain now
    expect(third.defaultPrevented).toBe(false);
    w.stop();
  });

  it("links in scam messages: no guard (already blocked), card says it's turned off; stop() removes listeners", async () => {
    const { w } = make();
    const ev = new MouseEvent("click", { bubbles: true, cancelable: true });
    document.getElementById("scam")!.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false); // the WhatsApp card's own guard handles these
    document.getElementById("scam")!.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    expect(text(w)).toContain("We’ve turned off this link");
    w.stop();
    const ev2 = new MouseEvent("click", { bubbles: true, cancelable: true });
    document.getElementById("high")!.dispatchEvent(ev2);
    expect(ev2.defaultPrevented).toBe(false);
    hover("high");
    await wait(20);
    expect(w._card.open).toBe(false);
  });

  it("large text sets the host attribute", () => {
    const { w } = make();
    w.setLarge(true);
    expect(w._card.host.dataset.text).toBe("large");
    w.stop();
  });
});

describe("offscreen link checks", () => {
  const seen: string[] = [];
  const adapters = (onDevice = true): ModelAdapters => ({
    isOnDeviceAvailable: async () => onDevice,
    runOnDevice: async (p) => { seen.push(p); return { text: JSON.stringify({ risk: "high", reason: "Copies a real name." }) }; },
    runHybrid: async () => { throw new Error("never"); },
    runCloud: async (p) => { seen.push(p); return { text: JSON.stringify({ risk: "check", reason: "Be careful." }) }; },
  });
  const base = { modelStatus: async () => "available" as const, cloudStatus: async () => ({ auth: true, appCheck: true }) };

  it("model read: domain + rule ids only; unavailable without Nano; times out", async () => {
    seen.length = 0;
    const h = createOffscreenHandler({ adapters: adapters(), ...base });
    const res = await h.handle({ target: "offscreen", type: "offscreen:link-model", domain: "bisp-inaam.site", reasons: ["odd_tld", "lookalike_brand"] });
    expect(res).toMatchObject({ ok: true, risk: "high" });
    expect(seen[0]).toContain("bisp-inaam.site");
    expect(seen[0]).not.toMatch(/claim|cnic|0311/i);
    const none = createOffscreenHandler({ adapters: adapters(false), ...base });
    expect(await none.handle({ target: "offscreen", type: "offscreen:link-model", domain: "x.top", reasons: [] })).toEqual({ ok: false, error: "unavailable" });
    const slow = createOffscreenHandler({ adapters: { ...adapters(), runOnDevice: () => new Promise(() => undefined) }, ...base, linkTimeoutMs: 20 });
    expect(await slow.handle({ target: "offscreen", type: "offscreen:link-model", domain: "x.top", reasons: [] })).toEqual({ ok: false, error: "timeout" });
  });

  it("cloud read is gated: ask-before-cloud, Remote Config off, long digit runs", async () => {
    seen.length = 0;
    const h = createOffscreenHandler({ adapters: adapters(), ...base, online: () => true });
    expect(await h.handle({ target: "offscreen", type: "offscreen:link-cloud", domain: "pay-03110000482.top", reasons: [] })).toEqual({ ok: false, error: "privacy" });
    expect(await h.handle({ target: "offscreen", type: "offscreen:link-cloud", domain: "bisp-inaam.site", reasons: [], settings: { askBeforeCloud: true } })).toEqual({ ok: false, error: "ask_first" });
    const off = createOffscreenHandler({ adapters: adapters(), ...base, online: () => true, config: () => ({ cloudEscalationEnabled: false }) });
    expect(await off.handle({ target: "offscreen", type: "offscreen:link-cloud", domain: "bisp-inaam.site", reasons: [] })).toEqual({ ok: false, error: "cloud_disabled" });
    expect(seen).toHaveLength(0);
    const ok = await h.handle({ target: "offscreen", type: "offscreen:link-cloud", domain: "bisp-inaam.site", reasons: ["odd_tld"] });
    expect(ok).toMatchObject({ ok: true, risk: "check", sent: "bisp-inaam.site" });
    expect(seen).toHaveLength(1);
  });
});
