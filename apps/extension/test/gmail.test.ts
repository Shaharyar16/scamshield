// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckResult, ModelAdapters } from "@scamshield/core";
import FIXTURE from "./fixtures/gmail-mock.html?raw";
import { cardMarkup } from "../src/content/card.ts";
import { GmailController } from "../src/content/gmailController.ts";
import { accountEmail, findBody, linksInBody, openedEmails } from "../src/content/gmailSelectors.ts";
import { isDisabled } from "../src/content/links.ts";
import { createOffscreenHandler } from "../src/offscreen/handler.ts";
import type { CheckResponse } from "../src/lib/messages.ts";

const S03 = "Dear customer, your mobile wallet account will be BLOCKED in 2 hours due to incomplete biometric verification. Update now: wallet-verify-pk.top/update and enter your 4-digit PIN to keep your account active.";

beforeEach(() => {
  document.documentElement.innerHTML = FIXTURE.replace(/^[\s\S]*?<html[^>]*>/i, "").replace(/<\/html>\s*$/i, "");
});

/** Appends an expanded message to the open thread (like the mock's openEmail, which jsdom doesn't run). */
function addMessage(id: string, from: { name: string; email: string }, bodyHtml: string): HTMLElement {
  const item = document.createElement("div");
  item.setAttribute("role", "listitem");
  item.innerHTML = `<div data-message-id="${id}"><div class="head"><h3><span email="${from.email}" name="${from.name}">${from.name}</span></h3>
    <div class="to">to <span email="someone@example.com" name="me">me</span></div></div><div class="body"><div dir="ltr">${bodyHtml}</div></div></div>`;
  document.querySelector('[role="main"] [role="list"]')!.appendChild(item);
  return item.querySelector("[data-message-id]") as HTMLElement;
}

const result = (verdict: CheckResult["verdict"], extra: Partial<CheckResult> = {}): CheckResult => ({
  verdict, confidence: 0.9, category: verdict === "scam" ? "account_blocked" : "other",
  redFlags: verdict === "safe" ? [] : [{ quote: "BLOCKED in 2 hours", reason: "It rushes you so you don't stop to check." }],
  advice: "Don't click the link or share your PIN.", language: "en", source: "on-device", latencyMs: 900, signals: [], stage: 1, ...extra,
});

const settle = async () => {
  for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 2));
};

describe("Gmail selectors", () => {
  it("reads only the expanded message: subject + sender domain + body, without quote or signature", () => {
    const mails = openedEmails(document);
    expect(mails).toHaveLength(1); // the collapsed one has no body yet
    const [m] = mails;
    expect(m.messageId).toBe("#msg-f:1789000000000301");
    expect(m.text.startsWith("Subject: Your wallet account will be blocked\nFrom: Wallet Support (wallet-verify-pk.top)\n\n")).toBe(true);
    expect(m.text).toContain("BLOCKED in 2 hours");
    expect(m.text).not.toContain("support@"); // never the full address
    expect(m.text).not.toContain("Reminder"); // quoted reply
    expect(m.text).not.toContain("Customer Care Department"); // signature
    expect(m.body.getAttribute("dir")).toBe("ltr");
  });

  it("finds the signed-in account and the body's links", () => {
    expect(accountEmail(document)).toBe("testuser@example.com");
    const body = findBody(document.querySelector('[data-message-id="#msg-f:1789000000000301"]')!)!;
    expect(linksInBody(body).map((a) => a.getAttribute("href"))).toEqual(["http://wallet-verify-pk.top/update"]);
  });

  it("does not read the inbox list", () => {
    document.querySelector('[role="main"]')!.innerHTML = `<table role="grid"><tr role="row" data-legacy-thread-id="x"><td>Wallet Support</td><td>${S03}</td></tr></table>`;
    expect(openedEmails(document)).toEqual([]);
  });
});

describe("email card copy", () => {
  const view = (r: CheckResult, more: object = {}) => ({ kind: "verdict" as const, variant: "email" as const, result: r, linksOff: true, expanded: false, opinion: { status: "idle" as const }, askBeforeCloud: false, cloudEnabled: true, ...more });
  it("scam / suspicious / not-scam / paused / ask-first", () => {
    const scam = cardMarkup(view(result("scam")));
    expect(scam).toContain("Fake account warning");
    // Our own plain line (QA1-P1-12); the model's reason and advice only appear under "Why is this a scam?".
    expect(scam).toContain("Banks and wallets never ask for your PIN or a code in a message. Don’t reply. Call the helpline printed on your card. We’ve disabled the links in this email.");
    expect(scam).not.toContain("It rushes you");
    expect(scam).not.toContain("share your PIN.");
    const why = cardMarkup(view(result("scam"), { expanded: true }));
    expect(why).toContain("It rushes you so you don&#39;t stop to check.");
    expect(why).toContain("Don&#39;t click the link or share your PIN.");
    expect(scam).toContain('aria-label="ScamShield warning"');
    const sus = cardMarkup(view(result("suspicious"), { linksOff: false }));
    expect(sus).toContain("This email has warning signs");
    expect(sus).toContain("Why should I be careful?");
    expect(cardMarkup({ kind: "not-scam", variant: "email", linksRestored: true, result: result("scam") })).toContain("Thanks. We won’t warn you about this email again.");
    expect(cardMarkup(view(result("scam"), { expanded: true, cloudEnabled: false }))).toContain("Second opinions are paused right now.");
    const ask = cardMarkup(view(result("scam"), { expanded: true, askBeforeCloud: true }));
    expect(ask).toContain("Send a masked copy to Gemini in the cloud for a second opinion?");
    expect(ask).toContain("Send the masked copy");
    expect(ask).toContain("Not now");
    expect(cardMarkup({ kind: "checking", variant: "email" })).toContain("ScamShield is checking this email on your laptop");
  });
});

describe("Gmail controller", () => {
  function make(verdictFor: (text: string) => CheckResult["verdict"]) {
    const check = vi.fn(async (_id: string, text: string): Promise<CheckResponse> => ({ ok: true, result: result(verdictFor(text)) }));
    const feedback = vi.fn(async () => ({ ok: true as const }));
    const c = new GmailController({ doc: document, check, explain: vi.fn(), feedback, askBeforeCloud: () => false, debounceMs: 1, checkingDelayMs: 0 });
    return { c, check, feedback };
  }
  const hostBefore = (body: Element) => body.previousElementSibling?.tagName.toLowerCase();

  it("scam: one check per message, card above the body, links moved out of href; not-scam restores", async () => {
    const { c, check, feedback } = make((t) => (t.includes("BLOCKED") ? "scam" : "safe"));
    c.start();
    await settle();
    expect(check).toHaveBeenCalledTimes(1);
    expect(check.mock.calls[0][0]).toBe("gmail:#msg-f:1789000000000301");
    const msg = document.querySelector('[data-message-id="#msg-f:1789000000000301"]')!;
    const body = findBody(msg)!;
    expect(hostBefore(body)).toBe("scamshield-card");
    const a = body.querySelector("a")!;
    expect(isDisabled(a)).toBe(true);
    expect(a.hasAttribute("href")).toBe(false);
    expect(a.getAttribute("data-scamshield-href")).toBe("http://wallet-verify-pk.top/update");

    // Re-render (Gmail rebuilds nodes): card comes back, no second check.
    const thread = document.querySelector(".thread")!;
    thread.replaceWith(thread.cloneNode(true));
    await settle();
    expect(check).toHaveBeenCalledTimes(1);
    const body2 = findBody(document.querySelector('[data-message-id="#msg-f:1789000000000301"]')!)!;
    expect(body2.previousElementSibling?.tagName.toLowerCase()).toBe("scamshield-card");

    const entry = c._entry("#msg-f:1789000000000301")!;
    (entry.card!._shadow.querySelector('[data-action="not-scam"]') as HTMLButtonElement).click();
    await settle();
    expect(body2.querySelector("a")!.getAttribute("href")).toBe("http://wallet-verify-pk.top/update");
    expect(entry.card!._shadow.textContent).toContain("We won’t warn you about this email again.");
    expect(feedback).toHaveBeenCalledWith("gmail:#msg-f:1789000000000301", true);
    c.stop();
  });

  it("skips the user's own messages and checks a newly expanded one", async () => {
    const { c, check } = make(() => "safe");
    c.start();
    await settle();
    addMessage("#msg-f:own", { name: "me", email: "testuser@example.com" }, "Thank you, I will bring them.");
    addMessage("#msg-f:new", { name: "Prof. Ahmed", email: "ahmed@university.example" }, "Sir, the quiz has been moved to Thursday.");
    await settle();
    expect(check.mock.calls.map((x) => x[0])).toEqual(["gmail:#msg-f:1789000000000301", "gmail:#msg-f:new"]);
    c.stop();
  });

  it("turning Gmail off removes cards and restores links", async () => {
    const { c } = make(() => "scam");
    c.start();
    await settle();
    const body = findBody(document.querySelector('[data-message-id="#msg-f:1789000000000301"]')!)!;
    expect(hostBefore(body)).toBe("scamshield-card");
    c.stop();
    expect(document.querySelector("scamshield-card")).toBeNull();
    expect(body.querySelector("a")!.getAttribute("href")).toBe("http://wallet-verify-pk.top/update");
  });

  it("suspicious after a quick scam look keeps a high-risk link off (QA3-P1-01)", async () => {
    const { c } = make(() => "suspicious");
    c.start();
    await settle();
    const body = findBody(document.querySelector('[data-message-id="#msg-f:1789000000000301"]')!)!;
    expect(isDisabled(body.querySelector("a")!)).toBe(true); // wallet-verify-pk.top: the link rules say high risk
    c.stop();
  });
});

describe("Gmail privacy (offscreen, Nano unavailable)", () => {
  it("cloud-capable adapters never see s13's account number, name or an @ address", async () => {
    const seen: string[] = [];
    const adapters: ModelAdapters = {
      isOnDeviceAvailable: async () => false,
      runOnDevice: async () => { throw new Error("unavailable"); },
      runHybrid: async (p) => { seen.push(p); return { text: JSON.stringify({ verdict: "scam", confidence: 0.9, category: "family_emergency", redFlags: [], advice: "Call her on her usual number.", names: [], language: "en" }), ranOnDevice: false }; },
      runCloud: async (p) => { seen.push(p); return { text: JSON.stringify({ verdict: "scam", title: "x", explanation: "y", steps: [], reportTo: [] }) }; },
    };
    const h = createOffscreenHandler({ adapters, modelStatus: async () => "downloading", cloudStatus: async () => ({ auth: true, appCheck: true }) });
    const text = "Subject: Need help urgently\nFrom: Sara (mailbox.example)\n\nHi Mama, this is Sara from a friend's phone. Mine is broken. I need Rs 15,000 urgently for my fees, can you transfer to this account PK36SCBL0000001123456702? Will explain later. Reply to sara.k@mailbox.example";
    // The user chose "don't ask" (the default asks first without Nano; see routing.test.ts).
    const res = await h.handle({ target: "offscreen", type: "offscreen:check", id: "gmail:#m", text, site: "gmail", settings: { askBeforeCloud: false } });
    expect(res.ok).toBe(true);
    await h.handle({ target: "offscreen", type: "offscreen:explain", id: "gmail:#m", settings: { askBeforeCloud: false } });
    expect(seen.length).toBeGreaterThan(0);
    for (const p of seen) {
      expect(p).not.toContain("PK36SCBL0000001123456702");
      expect(p).not.toContain("Sara");
      expect(p).not.toMatch(/[\w.]+@[\w-]+\.[\w.]+/);
    }
  });
});
