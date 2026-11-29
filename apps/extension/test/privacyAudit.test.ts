// Privacy / security audit (2026-11-29). These tests FAIL on the current code and describe the fix.
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckResult, ModelAdapters } from "@scamshield/core";
import { linksToDisable } from "../src/content/verdictLinks.ts";
import { WhatsAppController } from "../src/content/whatsappController.ts";
import type { CheckResponse } from "../src/lib/messages.ts";
import { createOffscreenHandler } from "../src/offscreen/handler.ts";
import FIXTURE from "./fixtures/whatsapp-mock.html?raw";

const settle = async (n = 30) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 2));
};
const scam = (extra: Partial<CheckResult> = {}): CheckResult => ({
  verdict: "scam", confidence: 0.9, category: "fake_prize", redFlags: [], advice: "Don't reply.",
  language: "en", source: "on-device", latencyMs: 900, signals: [], stage: 1, ...extra,
});
let seq = 0;
function addRow(html: string): HTMLElement {
  const row = document.createElement("div");
  row.setAttribute("role", "row");
  row.innerHTML = `<div tabindex="-1" data-id="false_923110000482@c.us_3EB0AUD${seq++}"><div class="bubble"><div class="copyable-text" data-pre-plain-text="[10:42, 29/11/2026] +92 311 0000482: "><div><span dir="ltr"><span>${html}</span></span></div></div></div></div>`;
  document.querySelector('#main [role="application"]')!.appendChild(row);
  return row.querySelector("[data-id]") as HTMLElement;
}
const a = (href: string) => `<a href="${href}" target="_blank">${href}</a>`;

beforeEach(() => {
  document.documentElement.innerHTML = FIXTURE.replace(/^[\s\S]*?<html[^>]*>/i, "").replace(/<\/html>\s*$/i, "");
});

// The "low risk" link rules only look at the host: free form / site builders, open redirects and any plain
// .com/.pk host with no warning sign are "low". On a SCAM verdict those links stay clickable.
const PHISHING_ON_LOW_RISK_HOSTS = [
  "https://forms.gle/AbCdEf123",                                   // Google Form collecting CNIC + code
  "https://docs.google.com/forms/d/e/1FAIpQLSf0000/viewform",
  "https://sites.google.com/view/bisp-claim-2026",                 // free site builder
  "https://www.google.com/url?q=https://bisp-inaam.site/claim",    // open redirect to a .site scam page
  "https://pakpost-parcel.com/pay",                                // ordinary-looking .com
];

describe("audit: links in a scam message", () => {
  it.each(PHISHING_ON_LOW_RISK_HOSTS)("a scam verdict turns off %s", (href) => {
    const row = addRow(`BISP: aap ka Rs 25,000 inaam nikla. CNIC aur code yahan bharein: ${a(href)}`);
    const link = row.querySelector("a")!;
    expect(linksToDisable("scam", [link])).toEqual([link]);
  });

  it("controller: a Google Form link in a message Gemini Nano calls a scam is not clickable", async () => {
    const check = vi.fn(async (): Promise<CheckResponse> => ({ ok: true, result: scam() }));
    const c = new WhatsAppController({ doc: document, check, explain: vi.fn(), feedback: vi.fn(async () => ({ ok: true as const })), askBeforeCloud: () => true, debounceMs: 1, checkingDelayMs: 0 });
    c.start();
    await settle();
    const msg = addRow(`Mubarak ho! BISP ka Rs 25,000 inaam. Apna CNIC aur 6-digit code is form mein bharein: ${a("https://forms.gle/AbCdEf123")}`);
    await settle();
    expect(check).toHaveBeenCalled();
    expect(msg.querySelector("a")!.hasAttribute("data-ss-disabled")).toBe(true);
    c.stop();
  });
});

describe("audit: 'It's not a scam' forgets the message, even when Gemini Nano answers late", () => {
  it("a late on-device answer does not put the forgotten text back in offscreen memory", async () => {
    let resolve!: (v: { text: string }) => void;
    const answer = new Promise<{ text: string }>((r) => (resolve = r));
    const adapters: ModelAdapters = {
      isOnDeviceAvailable: async () => true,
      runOnDevice: () => answer,
      runHybrid: async () => { throw new Error("never"); },
      runCloud: async () => { throw new Error("never"); },
    };
    const h = createOffscreenHandler({
      adapters, modelStatus: async () => "available" as const, cloudStatus: async () => ({ auth: true, appCheck: true }), onDeviceTimeoutMs: 5,
    });
    const text = "Mubarak ho! BISP qurandazi mein Rs 50,000 jeet gaya. Apna CNIC aur 6-digit code bhejein. bisp-inaam.site/claim";
    const res = await h.handle({ target: "offscreen", type: "offscreen:check", id: "whatsapp:m1", text, site: "whatsapp" });
    expect(res).toMatchObject({ ok: true, late: true });
    // The content script asks for the late answer straight away (whatsappController.awaitLate).
    const late = h.handle({ target: "offscreen", type: "offscreen:check-late", id: "whatsapp:m1" });
    // The user taps "It's not a scam" on the quick card: the SW sends offscreen:forget.
    await h.handle({ target: "offscreen", type: "offscreen:forget", id: "whatsapp:m1" });
    expect(h._memorySize()).toBe(0);
    resolve({ text: JSON.stringify({ verdict: "scam", confidence: 0.9, category: "fake_prize", redFlags: [], advice: "x", names: [], language: "roman_urdu" }) });
    await late;
    expect(h._memorySize()).toBe(0); // FAILS: the late path calls remember() and the raw text is back
  });
});
