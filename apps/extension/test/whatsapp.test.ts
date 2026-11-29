// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckResult, SecondOpinion } from "@scamshield/core";
import { cardMarkup, maskedHtml, WarningCard, type CardView } from "../src/content/card.ts";
import { quoteRanges } from "../src/content/highlights.ts";
import { disableLinks, isDisabled, restoreLinks } from "../src/content/links.ts";
import { WhatsAppController } from "../src/content/whatsappController.ts";
import { extractIncoming, findPanel, linksIn, messageId, messageText } from "../src/content/whatsappSelectors.ts";
import type { CheckResponse } from "../src/lib/messages.ts";

import FIXTURE from "./fixtures/whatsapp-mock.html?raw";
const SENDER = "+92 311 0000482";
/** The fixture chat's messages are from 10:41-10:42 on 29/11/2026: "now" is a few minutes later. */
const FIXTURE_NOW = () => new Date(2026, 10, 29, 10, 45).getTime();
const S02 = "Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai. Inaam lene ke liye apna CNIC number aur abhi bheja gaya 6-digit code reply karein. Aaj 6 baje tak. bisp-inaam.site/claim";
const S04 = "Ammi, it's me Bilal. My phone fell in water, this is my new number 0321 0000917. I'm at the hospital, please send Rs 35,000 to 0110 0000 4455 urgently. Don't call, I can't talk right now.";
const S12 = "Aap ka Easypaisa account band ho jayega. Apni verification ke liye 4-digit PIN aur CNIC number is number par bhejein: 0345 0000611";
const U04 = "I have sent you Rs 25,000 for the phone, check the screenshot. Please hand over the phone to my driver now, I am in a meeting.";

let seq = 0;
/** Appends an incoming/outgoing row exactly like the mock page's addIncoming() (which jsdom doesn't run). */
function addRow(text: string, incoming = true, link?: string): HTMLElement {
  const id = `${incoming ? "false" : "true"}_923110000482@c.us_3EB0TEST${seq++}`;
  const row = document.createElement("div");
  row.setAttribute("role", "row");
  const body = link ? text.replace(link, `<a href="http://${link}" target="_blank">${link}</a>`) : text;
  row.innerHTML = `<div tabindex="-1" data-id="${id}"><div class="bubble"><div class="copyable-text" data-pre-plain-text="[10:42, 29/11/2026] ${incoming ? SENDER : "You"}: "><div><span dir="ltr" class="selectable-text copyable-text"><span>${body}</span></span></div></div><span class="meta" dir="auto">10:42</span></div></div>`;
  document.querySelector('#main [role="application"]')!.appendChild(row);
  return row.querySelector("[data-id]") as HTMLElement;
}

const result = (verdict: CheckResult["verdict"], extra: Partial<CheckResult> = {}): CheckResult => ({
  verdict, confidence: 0.9, category: verdict === "safe" ? "none" : verdict === "scam" ? "fake_prize" : "fake_payment",
  redFlags: verdict === "safe" ? [] : [{ quote: "6-digit code", reason: "Nobody real asks for your login code." }],
  advice: verdict === "scam" ? "Don't reply and don't share the code." : "Check with the sender another way first.",
  language: "en", source: "on-device", latencyMs: 900, signals: [], stage: 1, ...extra,
});

const opinion: SecondOpinion = {
  verdict: "scam", confidence: 0.95, category: "fake_prize", stage: 2, title: "This is a fake BISP prize.", explanation: "BISP never asks for codes.",
  steps: ["Don't reply.", "Block the number."], reportTo: ["Report the number to PTA"],
  maskedPayload: "Pay Rs 500 to [PHONE_1] now, [PERSON_1].", latencyMs: 4000,
};

const settle = async () => {
  for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 2));
};

beforeEach(() => {
  document.documentElement.innerHTML = FIXTURE.replace(/^[\s\S]*?<html[^>]*>/i, "").replace(/<\/html>\s*$/i, "");
});

describe("WhatsApp selectors", () => {
  it("finds the panel and only incoming text messages, without quoted replies or sender metadata", () => {
    expect(findPanel(document)?.id).toBe("main");
    const msgs = extractIncoming(findPanel(document)!);
    expect(msgs.map((m) => m.text)).toEqual(["Assalam o alaikum", "Can you call me when you're free? Need to discuss the plan for Eid."]);
    for (const m of msgs) {
      expect(m.dataId.startsWith("false_")).toBe(true);
      expect(m.text).not.toContain(SENDER);
      expect(m.text).not.toContain("Walaikum"); // the quoted outgoing message
    }
  });

  it("skips outgoing and media-only messages", () => {
    addRow("Ok, I'll check and get back to you.", false);
    expect(extractIncoming(document.body).some((m) => m.text.includes("get back"))).toBe(false);
    expect(extractIncoming(document.body).length).toBe(2); // photo row has no text
  });

  it("messageId is stable and differs for the same text in two rows", async () => {
    const a = await messageId("false_1@c.us_A", "hello");
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(await messageId("false_1@c.us_A", "hello")).toBe(a);
    expect(await messageId("false_1@c.us_B", "hello")).not.toBe(a);
  });
});

describe("links", () => {
  it("disables links in a message (click, middle click, Enter) and restores them", () => {
    const msg = addRow(S02, true, "bisp-inaam.site/claim");
    const [a] = linksIn(msg);
    expect(a).toBeDefined();
    expect(disableLinks(msg, linksIn(msg))).toBe(1);
    expect(a.getAttribute("aria-disabled")).toBe("true");
    expect(a.getAttribute("title")).toBe("ScamShield turned off this link");
    expect(a.getAttribute("href")).toBe("http://bisp-inaam.site/claim"); // href kept for WhatsApp's own code
    for (const ev of [new MouseEvent("click", { bubbles: true, cancelable: true }), new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 }), new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })]) {
      a.dispatchEvent(ev);
      expect(ev.defaultPrevented).toBe(true);
    }
    restoreLinks(msg);
    expect(isDisabled(a)).toBe(false);
    expect(a.hasAttribute("aria-disabled")).toBe(false);
    expect(a.hasAttribute("style")).toBe(false);
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    a.addEventListener("click", (e) => e.preventDefault()); // stop jsdom navigation; we only check our guard let it through
    const spy = vi.fn();
    msg.addEventListener("click", spy);
    a.dispatchEvent(click);
    expect(spy).toHaveBeenCalled();
  });
});

describe("card markup", () => {
  const verdict = (r: CheckResult, more: Partial<Extract<CardView, { kind: "verdict" }>> = {}): CardView => ({
    kind: "verdict", result: r, linksOff: r.verdict === "scam", expanded: false, opinion: { status: "idle" }, askBeforeCloud: false, cloudEnabled: true, ...more,
  });

  it("scam, on-device", () => {
    const html = cardMarkup(verdict(result("scam")));
    expect(html).toContain(">Scam<");
    expect(html).toContain("Fake prize message");
    expect(html).toContain("Checked on this laptop");
    expect(html).toContain("We’ve turned off the link.");
    expect(html).toContain("Why is this a scam?");
    expect(html).toContain("It’s not a scam");
    expect(html).toContain('aria-label="ScamShield warning: Scam"');
  });

  it("suspicious, cloud", () => {
    const html = cardMarkup(verdict(result("suspicious", { source: "cloud" }), { linksOff: false }));
    expect(html).toContain("Check first");
    expect(html).toContain("Fake payment proof");
    expect(html).toContain("Cloud, masked");
    expect(html).toContain("Why should I be careful?");
    expect(html).toContain("It’s safe");
    expect(html).not.toContain("turned off the link");
  });

  it("rules fallback shows the neutral Quick check tag", () => {
    expect(cardMarkup(verdict(result("suspicious", { source: "rules" })))).toContain("Quick check");
  });

  it("expanded: numbered red flags, loading, ready opinion with masked chips, and error copy", () => {
    const loading = cardMarkup(verdict(result("scam"), { expanded: true, opinion: { status: "loading" } }));
    expect(loading).toContain("What gave it away");
    expect(loading).toContain("Nobody real asks for your login code.");
    expect(loading).toContain("Asking Gemini in the cloud for more detail. Names and numbers are masked first.");
    const ready = cardMarkup(verdict(result("scam"), { expanded: true, opinion: { status: "ready", opinion } }));
    expect(ready).toContain("This is a fake BISP prize.");
    expect(ready).toContain("Second opinion, masked");
    expect(ready).toContain('<bdi class="mask">Phone 1</bdi>');
    expect(ready).toContain("Report the number to PTA");
    expect(ready).toContain("Show less");
    expect(cardMarkup(verdict(result("scam"), { expanded: true, opinion: { status: "error", code: "offline" } }))).toContain("You’re offline.");
    expect(cardMarkup(verdict(result("scam"), { expanded: true, opinion: { status: "error", code: "privacy" } }))).toContain("couldn’t hide every name and number");
    expect(cardMarkup(verdict(result("scam"), { expanded: true, opinion: { status: "error", code: "unknown" } }))).toContain("Try again");
    expect(cardMarkup(verdict(result("scam"), { expanded: true, askBeforeCloud: true }))).toContain("Send the masked copy");
    const withPreview = cardMarkup(verdict(result("scam"), { expanded: true, askBeforeCloud: true, cloudPreview: "Send Rs 500 to [PHONE_1] now, [PERSON_1]" }));
    expect(withPreview).toContain("This is exactly what it will see:");
    expect(withPreview).toContain('aria-label="Phone 1, hidden phone number"');
    expect(cardMarkup(verdict(result("scam"), { expanded: true, cloudEnabled: false }))).not.toContain("Gemini");
  });

  it("not-scam note and escaping", () => {
    expect(cardMarkup({ kind: "not-scam", linksRestored: true, result: result("scam") })).toContain("You marked this as safe. Links are back on.");
    expect(maskedHtml("<b>[PERSON_2]</b>")).toBe('&lt;b&gt;<bdi class="mask">Person 2</bdi>&lt;/b&gt;');
    expect(cardMarkup(verdict(result("scam", { advice: "<img src=x onerror=alert(1)>" })))).not.toContain("<img");
  });

  it("renders into a closed shadow root that page CSS can't reach", () => {
    const card = new WarningCard(document, "x", () => undefined);
    card.render(verdict(result("scam")));
    document.body.appendChild(card.host);
    expect(card.host.shadowRoot).toBeNull(); // closed
    expect(card._shadow.querySelector("h3")?.textContent).toBe("Fake prize message");
  });
});

describe("highlights", () => {
  it("finds quote ranges across text nodes", () => {
    const el = document.createElement("span");
    el.innerHTML = "Send the <b>6-digit</b> code now";
    const [r] = quoteRanges(el, ["6-digit code"]);
    expect(r.toString()).toBe("6-digit code");
  });
});

describe("controller", () => {
  function make(verdictFor: (text: string) => CheckResult["verdict"]) {
    const check = vi.fn(async (_id: string, text: string): Promise<CheckResponse> => ({ ok: true, result: result(verdictFor(text)) }));
    const explain = vi.fn(async () => ({ ok: true as const, opinion }));
    const feedback = vi.fn(async () => ({ ok: true as const }));
    const c = new WhatsAppController({ doc: document, check, explain, feedback, askBeforeCloud: () => false, debounceMs: 1, checkingDelayMs: 0, now: FIXTURE_NOW });
    return { c, check, explain, feedback };
  }
  const shadowOf = (c: WhatsAppController, msg: HTMLElement) => {
    const host = msg.nextElementSibling as HTMLElement;
    expect(host?.tagName.toLowerCase()).toBe("scamshield-card");
    return c._entry(host.getAttribute("data-ss-for")!)!.card!._shadow;
  };

  it("checks only new incoming messages; payload is the bubble text only (no data-id, no sender number)", async () => {
    const { c, check } = make(() => "safe");
    c.start();
    await settle();
    expect(check.mock.calls.map((x) => x[1])).toEqual(["Can you call me when you're free? Need to discuss the plan for Eid.", "Assalam o alaikum"]); // newest first
    check.mockClear();
    addRow(S04);
    addRow(S12);
    addRow("Thanks, see you.", false);
    await settle();
    const payloads = check.mock.calls.map((x) => x[1]);
    expect(payloads.sort()).toEqual([S04, S12].sort());
    for (const call of check.mock.calls) {
      const json = JSON.stringify(call);
      expect(json).not.toContain("false_");
      expect(json).not.toContain("0000482"); // sender number from data-id / data-pre-plain-text
      expect(json).not.toContain("29/11/2026");
    }
    c.stop();
  });

  it("scam: card under the message, link disabled; re-render re-attaches without a second check; not-scam / undo", async () => {
    const { c, check, explain, feedback } = make((t) => (t === S02 ? "scam" : "safe"));
    c.start();
    await settle();
    const msg = addRow(S02, true, "bisp-inaam.site/claim");
    await settle();
    expect(check).toHaveBeenCalledWith(expect.any(String), S02);
    const shadow = shadowOf(c, msg);
    expect(shadow.textContent).toContain("Scam");
    expect(shadow.textContent).toContain("We’ve turned off the link.");
    expect(isDisabled(linksIn(msg)[0])).toBe(true);

    // WhatsApp re-renders the row: new element, same data-id and text.
    const calls = check.mock.calls.length;
    const row = msg.closest('[role="row"]')!;
    const clone = msg.cloneNode(true) as HTMLElement;
    for (const a of Array.from(clone.querySelectorAll("a"))) for (const at of ["data-ss-disabled", "aria-disabled", "style", "title"]) a.removeAttribute(at);
    row.replaceChildren(clone);
    await settle();
    expect(check.mock.calls.length).toBe(calls);
    expect(clone.nextElementSibling?.tagName.toLowerCase()).toBe("scamshield-card");
    expect(isDisabled(linksIn(clone)[0])).toBe(true);

    // Why is this a scam? -> second opinion inline
    (shadowOf(c, clone).querySelector('[data-action="explain"]') as HTMLButtonElement).click();
    await settle();
    expect(explain).toHaveBeenCalledTimes(1);
    expect(shadowOf(c, clone).textContent).toContain("This is a fake BISP prize.");

    // It's not a scam -> links back on, note, feedback without text
    (shadowOf(c, clone).querySelector('[data-action="not-scam"]') as HTMLButtonElement).click();
    await settle();
    expect(isDisabled(linksIn(clone)[0])).toBe(false);
    expect(shadowOf(c, clone).textContent).toContain("You marked this as safe. Links are back on.");
    expect(feedback).toHaveBeenCalledWith(expect.any(String), true);
    expect(JSON.stringify(feedback.mock.calls)).not.toContain("BISP");

    (shadowOf(c, clone).querySelector('[data-action="undo"]') as HTMLButtonElement).click();
    await settle();
    expect(isDisabled(linksIn(clone)[0])).toBe(true);
    expect(shadowOf(c, clone).textContent).toContain("Why is this a scam?");
    c.stop();
  });

  it("suspicious keeps links on; safe gets no card; stop() halts new checks", async () => {
    const { c, check } = make((t) => (t.startsWith(U04) ? "suspicious" : "safe"));
    c.start();
    await settle();
    const sus = addRow(`${U04} pay-now.com`, true, "pay-now.com");
    const safe = addRow("Khana kha liya?");
    await settle();
    expect(shadowOf(c, sus).textContent).toContain("Check first");
    expect(isDisabled(linksIn(sus)[0])).toBe(false);
    expect(safe.nextElementSibling).toBeNull();
    c.stop();
    check.mockClear();
    addRow(S04);
    await settle();
    expect(check).not.toHaveBeenCalled();
  });

  it("a row re-rendered while its check is pending still gets its card", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const check = vi.fn(async (_id: string, text: string): Promise<CheckResponse> => {
      if (text === S04) await gate;
      return { ok: true, result: result(text === S04 ? "scam" : "safe") };
    });
    const c = new WhatsAppController({ doc: document, check, explain: vi.fn(), feedback: vi.fn(), askBeforeCloud: () => false, debounceMs: 1, checkingDelayMs: 0, now: FIXTURE_NOW });
    c.start();
    await settle();
    const msg = addRow(S04);
    await settle();
    expect(msg.nextElementSibling?.tagName.toLowerCase()).toBe("scamshield-card"); // checking chip
    const clone = msg.cloneNode(true) as HTMLElement;
    msg.closest('[role="row"]')!.replaceChildren(clone);
    await settle();
    release();
    await settle();
    expect(clone.nextElementSibling?.tagName.toLowerCase()).toBe("scamshield-card");
    expect(check).toHaveBeenCalledTimes(3); // 2 initial + S04 once
    c.stop();
  });

  it("does not check older history that loads above already-seen messages", async () => {
    const { c, check } = make(() => "safe");
    c.start();
    await settle();
    check.mockClear();
    const list = document.querySelector('#main [role="application"]')!;
    const old = addRow("Older message from last week");
    list.insertBefore(old.closest('[role="row"]')!, list.children[1]);
    await settle();
    expect(check).not.toHaveBeenCalled();
    c.stop();
  });
});
