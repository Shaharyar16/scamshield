// QA round 4 fixes: softer "Check first" link title and low-risk links left alone (P1-03), and the
// ask-first confirm / cloud hint for "Why is this a scam?" (P2-07).
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckResult, ModelAdapters } from "@scamshield/core";
import { cardMarkup, type CardView } from "../src/content/card.ts";
import { isLowRiskLink, linksToDisable, withoutLowRiskLinkFlags } from "../src/content/verdictLinks.ts";
import { WhatsAppController } from "../src/content/whatsappController.ts";
import { verdictTitle } from "../src/lib/labels.ts";
import type { CheckResponse, ExplainResponse } from "../src/lib/messages.ts";
import { createOffscreenHandler } from "../src/offscreen/handler.ts";
import FIXTURE from "./fixtures/whatsapp-mock.html?raw";

const SHARE = "Here is the place for Sunday lunch, see you at 1: https://www.google.com/maps";
const S02 = "Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai. Inaam lene ke liye apna CNIC number aur abhi bheja gaya 6-digit code reply karein. Aaj 6 baje tak. bisp-inaam.site/claim";
const settle = async (n = 30) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 2));
};
const result = (verdict: CheckResult["verdict"], extra: Partial<CheckResult> = {}): CheckResult => ({
  verdict, confidence: 0.9, category: "phishing_link", redFlags: [], advice: "Check first.",
  language: "en", source: "on-device", latencyMs: 900, signals: [], stage: 1, ...extra,
});
const view = (r: CheckResult, extra: Partial<Extract<CardView, { kind: "verdict" }>> = {}): CardView => ({
  kind: "verdict", result: r, linksOff: false, expanded: false, opinion: { status: "idle" }, askBeforeCloud: true, cloudEnabled: true, ...extra,
});

let seq = 0;
function addRow(html: string): HTMLElement {
  const row = document.createElement("div");
  row.setAttribute("role", "row");
  row.innerHTML = `<div tabindex="-1" data-id="false_923110000482@c.us_3EB0QA4${seq++}"><div class="bubble"><div class="copyable-text" data-pre-plain-text="[10:42, 29/11/2026] +92 311 0000482: "><div><span dir="ltr"><span>${html}</span></span></div></div></div></div>`;
  document.querySelector('#main [role="application"]')!.appendChild(row);
  return row.querySelector("[data-id]") as HTMLElement;
}
const link = (href: string) => `<a href="${href}" target="_blank">${href.replace(/^http:\/\//, "")}</a>`;

beforeEach(() => {
  document.documentElement.innerHTML = FIXTURE.replace(/^[\s\S]*?<html[^>]*>/i, "").replace(/<\/html>\s*$/i, "");
});

describe("QA4-P1-03: a harmless link is not a 'Dangerous link'", () => {
  it("a Check first link verdict gets the softer title; a scam keeps 'Dangerous link'", () => {
    expect(verdictTitle(result("suspicious"))).toBe("Check this link first");
    expect(verdictTitle(result("scam"))).toBe("Dangerous link");
    expect(verdictTitle(result("suspicious", { category: "fake_prize" }))).toBe("Fake prize message");
    expect(cardMarkup(view(result("suspicious")))).toContain("Check this link first");
    expect(cardMarkup(view(result("suspicious")))).not.toContain("Dangerous link");
  });

  it("low-risk links are never underlined or numbered", () => {
    const r = result("suspicious", { redFlags: [{ quote: "https://www.google.com/maps", reason: "Has a link." }, { quote: "bisp-inaam.site/claim", reason: "Fake site." }] });
    expect(withoutLowRiskLinkFlags(r).redFlags.map((f) => f.quote)).toEqual(["bisp-inaam.site/claim"]);
  });

  it("a scam turns off every link (audit H1); a downgrade turns only low-risk links back on", () => {
    const row = addRow(`x ${link("https://www.google.com/maps")} ${link("http://bisp-inaam.site/claim")} ${link("https://bit.ly/3abcd")}`);
    const [plain, bad, short] = Array.from(row.querySelectorAll("a"));
    expect(isLowRiskLink(plain!)).toBe(true);
    expect(isLowRiskLink(short!)).toBe(false); // a link shortener is "check", not "low"
    expect(linksToDisable("scam", [plain!, bad!, short!])).toEqual([plain, bad, short]);
    expect(linksToDisable("suspicious", [plain!, bad!, short!])).toEqual([bad, short]);
    expect(linksToDisable("safe", [plain!, bad!, short!])).toEqual([bad, short]);
  });

  it("on a scam the link red flags stay underlined, low risk or not", () => {
    const r = result("scam", { redFlags: [{ quote: "https://forms.gle/AbCdEf123", reason: "A form asking for your CNIC." }] });
    expect(withoutLowRiskLinkFlags(r)).toBe(r);
  });

  it("controller: the shared Maps link is not struck out or underlined on a Check first card", async () => {
    const check = vi.fn(async (): Promise<CheckResponse> => ({ ok: true, result: result("suspicious", { redFlags: [{ quote: "https://www.google.com/maps", reason: "Has a link." }] }) }));
    const c = new WhatsAppController({ doc: document, check, explain: vi.fn(), feedback: vi.fn(async () => ({ ok: true as const })), askBeforeCloud: () => true, debounceMs: 1, checkingDelayMs: 0 });
    c.start();
    await settle();
    // A real risk sign (a money ask) so the Check first card shows at all (cards need one, gateVerdict).
    const msg = addRow(("Pay Rs 500 for " + SHARE).replace("https://www.google.com/maps", link("https://www.google.com/maps")));
    await settle();
    expect(msg.querySelector("a")!.hasAttribute("data-ss-disabled")).toBe(false);
    const entry = c._entry((msg.nextElementSibling as HTMLElement).getAttribute("data-ss-for")!)!;
    expect(entry.result?.redFlags).toEqual([]);
    expect(entry.card!._shadow.querySelector("h3")?.textContent).toBe("Check this link first");
    c.stop();
  });
});

describe("QA4-P2-07: the cloud waits for a yes", () => {
  it("asking on: the open card shows exactly what would be sent and a 'Send the masked copy' button", () => {
    const html = cardMarkup(view(result("scam", { category: "fake_prize" }), { expanded: true, cloudPreview: "Send Rs 500 to [PHONE_1] now" }));
    expect(html).toContain("Send a masked copy to Gemini in the cloud for a second opinion?");
    expect(html).toContain('data-action="ask">Send the masked copy</button>');
    expect(html).toContain("Not now");
    expect(html).toContain('role="group" aria-labelledby="ss-ask-q"');
    expect(html).not.toContain("ss-cloud-hint");
  });

  it("asking off: one line next to the button says a masked copy goes to the cloud", () => {
    const html = cardMarkup(view(result("scam", { category: "fake_prize" }), { askBeforeCloud: false }));
    // QA5-P2-03: the line names the button it describes, and the button points at it.
    expect(html).toContain("<b>Why is this a scam?</b> sends a masked copy to Gemini in the cloud for a second opinion. Names and numbers are hidden first.");
    expect(cardMarkup(view(result("suspicious"), { askBeforeCloud: false }))).toContain("<b>Why should I be careful?</b> sends a masked copy");
    expect(html).toContain('aria-describedby="ss-cloud-hint"');
    expect(html).toMatch(/<p class="note hint" id="ss-cloud-hint"><svg class="ic"/); // sized by .note.hint .ic
    // No hint once the cloud can't be used, or once the opinion is on screen.
    expect(cardMarkup(view(result("scam"), { askBeforeCloud: false, cloudEnabled: false }))).not.toContain("ss-cloud-hint");
    expect(cardMarkup(view(result("scam"), { askBeforeCloud: false, opinion: { status: "loading" } }))).not.toContain("ss-cloud-hint");
  });

  it("controller: 'Why is this a scam?' sends nothing until 'Send the masked copy'", async () => {
    const explain = vi.fn(async (_id: string, _userAsked: boolean): Promise<ExplainResponse> => ({ ok: false, error: "offline" }));
    const check = vi.fn(async (): Promise<CheckResponse> => ({ ok: true, result: result("scam", { category: "fake_prize" }), askFirst: true, cloudPreview: "Mubarak ho! ... [CNIC]" }));
    const c = new WhatsAppController({ doc: document, check, explain, feedback: vi.fn(async () => ({ ok: true as const })), askBeforeCloud: () => true, debounceMs: 1, checkingDelayMs: 0 });
    c.start();
    await settle();
    const msg = addRow(S02);
    await settle();
    const shadow = c._entry((msg.nextElementSibling as HTMLElement).getAttribute("data-ss-for")!)!.card!._shadow;
    (shadow.querySelector('[data-action="explain"]') as HTMLButtonElement).click();
    await settle();
    expect(explain).not.toHaveBeenCalled();
    expect(shadow.textContent).toContain("This is exactly what it will see:");
    (shadow.querySelector('[data-action="ask"]') as HTMLButtonElement).click();
    await settle();
    expect(explain).toHaveBeenCalledTimes(1);
    expect(explain.mock.calls[0]![1]).toBe(true); // userAsked
    c.stop();
  });

  it("offscreen: the default setting asks first, even with Gemini Nano ready; nothing goes to the cloud", async () => {
    const cloud = vi.fn();
    const adapters: ModelAdapters = {
      isOnDeviceAvailable: async () => true,
      runOnDevice: async () => ({ text: JSON.stringify({ verdict: "scam", confidence: 0.4, category: "fake_prize", redFlags: [], advice: "Don't reply.", names: [], language: "en" }) }),
      runHybrid: async () => { cloud(); throw new Error("never"); },
      runCloud: async () => { cloud(); throw new Error("never"); },
    };
    const h = createOffscreenHandler({ adapters, modelStatus: async () => "available", cloudStatus: async () => ({ auth: true, appCheck: true }) });
    const res = await h.handle({ target: "offscreen", type: "offscreen:check", id: "m", text: S02, site: "whatsapp", settings: { askBeforeCloud: null } });
    expect(res).toMatchObject({ ok: true, askFirst: true });
    expect((res as { cloudPreview?: string }).cloudPreview).toBeDefined();
    expect(await h.handle({ target: "offscreen", type: "offscreen:explain", id: "m", settings: { askBeforeCloud: null } })).toEqual({ ok: false, error: "ask_first" });
    expect(cloud).not.toHaveBeenCalled(); // low confidence, but no background second opinion without a yes
  });
});

describe("audit L3: a stored null means 'ask' in the offscreen document too", () => {
  it("checked under 'Never ask', switched back to 'Always ask': 'Try again' doesn't send without the masked copy", async () => {
    const cloud = vi.fn();
    const adapters: ModelAdapters = {
      isOnDeviceAvailable: async () => true,
      runOnDevice: async () => ({ text: JSON.stringify({ verdict: "scam", confidence: 0.95, category: "fake_prize", redFlags: [], advice: "Don't reply.", names: [], language: "en" }) }),
      runHybrid: async () => { cloud(); throw new Error("never"); },
      runCloud: async () => { cloud(); throw new Error("never"); },
    };
    const h = createOffscreenHandler({ adapters, modelStatus: async () => "available", cloudStatus: async () => ({ auth: true, appCheck: true }) });
    const res = await h.handle({ target: "offscreen", type: "offscreen:check", id: "m", text: S02, site: "whatsapp", settings: { askBeforeCloud: false } });
    expect(res).not.toHaveProperty("askFirst");
    expect(await h.handle({ target: "offscreen", type: "offscreen:explain", id: "m", settings: { askBeforeCloud: null } })).toEqual({ ok: false, error: "ask_first" });
    expect(cloud).not.toHaveBeenCalled();
  });
});
