// QA round 2 fixes: instant stage-0 card + pending link guard (P1-01), Nano timeout (P1-02), focus (P1-03),
// ask-before-cloud setting (P1-04), practice pages (P1-06) and the extension P2s.
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckResult, ModelAdapters } from "@scamshield/core";
import { handleRequest, type HandlerDeps } from "../src/background/handler.ts";
import { cardMarkup, WarningCard, type CardView } from "../src/content/card.ts";
import { quickScam } from "../src/content/quickLook.ts";
import { isPracticePage } from "../src/content/siteSettings.ts";
import { WhatsAppController } from "../src/content/whatsappController.ts";
import { parseRequest, type CheckResponse, type OffscreenRequest } from "../src/lib/messages.ts";
import { settingsFrom, StatsStore, STATS_KEY, type KV } from "../src/lib/stats.ts";
import { createOffscreenHandler } from "../src/offscreen/handler.ts";
import FIXTURE from "./fixtures/whatsapp-mock.html?raw";

const S02 = "Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai. Inaam lene ke liye apna CNIC number aur abhi bheja gaya 6-digit code reply karein. Aaj 6 baje tak. bisp-inaam.site/claim";
const N04 = "Sir, the quiz has been moved to Thursday. Please bring your calculators and the lab manual.";
const settle = async () => {
  for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 2));
};
let seq = 0;
function addRow(text: string, link?: string): HTMLElement {
  const row = document.createElement("div");
  row.setAttribute("role", "row");
  const body = link ? text.replace(link, `<a href="http://${link}" target="_blank">${link}</a>`) : text;
  row.innerHTML = `<div tabindex="-1" data-id="false_923110000482@c.us_3EB0QA2${seq++}"><div class="bubble"><div class="copyable-text" data-pre-plain-text="[10:42, 29/11/2026] +92 311 0000482: "><div><span dir="ltr"><span>${body}</span></span></div></div></div></div>`;
  document.querySelector('#main [role="application"]')!.appendChild(row);
  return row.querySelector("[data-id]") as HTMLElement;
}
const result = (verdict: CheckResult["verdict"], extra: Partial<CheckResult> = {}): CheckResult => ({
  verdict, confidence: 0.9, category: verdict === "safe" ? "none" : "fake_prize", redFlags: [], advice: "Don't reply.",
  language: "en", source: "on-device", latencyMs: 900, signals: [], stage: 1, ...extra,
});

beforeEach(() => {
  document.documentElement.innerHTML = FIXTURE.replace(/^[\s\S]*?<html[^>]*>/i, "").replace(/<\/html>\s*$/i, "");
});

describe("QA2-P1-01: instant stage 0 in the page", () => {
  it("quickScam: a clear scam right away; ordinary chat waits for the check", () => {
    expect(quickScam(S02)?.verdict).toBe("scam");
    expect(quickScam(S02)?.source).toBe("rules");
    expect(quickScam(N04)).toBeNull();
  });

  function make(gate: Promise<void>, verdictFor: (t: string) => CheckResult["verdict"]) {
    const check = vi.fn(async (_id: string, text: string): Promise<CheckResponse> => {
      if (text.includes("BISP") || text.includes("forms")) await gate;
      return { ok: true, result: result(verdictFor(text)) };
    });
    const opened: string[] = [];
    const c = new WhatsAppController({
      doc: document, check, explain: vi.fn(), feedback: vi.fn(async () => ({ ok: true as const })), askBeforeCloud: () => false,
      debounceMs: 1, checkingDelayMs: 0, openUrl: (h) => opened.push(h),
    });
    return { c, check, opened };
  }

  it("a scam message loses its link and shows the quick card before the check answers; safe answer undoes it", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { c } = make(gate, () => "safe");
    c.start();
    await settle();
    const msg = addRow(S02, "bisp-inaam.site/claim");
    await settle();
    const a = msg.querySelector("a")!;
    expect(a.hasAttribute("data-ss-disabled")).toBe(true); // before the model answered
    const host = msg.nextElementSibling as HTMLElement;
    const shadow = c._entry(host.getAttribute("data-ss-for")!)!.card!._shadow;
    expect(shadow.textContent).toContain("Quick check, still checking on this laptop");
    expect(shadow.querySelector('[data-action="report"]')).toBeNull();
    release();
    await settle();
    expect(a.hasAttribute("data-ss-disabled")).toBe(true); // safe, but the link rules rate it high risk (QA3-P1-01)
    expect(msg.nextElementSibling?.tagName.toLowerCase()).not.toBe("scamshield-card");
    c.stop();
  });

  it("links in a message that is still waiting ask first; Esc keeps you in the chat", async () => {
    const gate = new Promise<void>(() => undefined); // never answers
    const { c, opened } = make(gate, () => "suspicious");
    c.start();
    await settle();
    const msg = addRow("Form for the class trip: g00gle.com/forms please fill today", "g00gle.com/forms");
    await settle();
    const a = msg.querySelector("a")!;
    expect(a.hasAttribute("data-ss-disabled")).toBe(false); // not a stage-0 scam
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    a.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    const guard = document.querySelector("scamshield-link-guard")!;
    expect(guard.shadowRoot!.textContent).toContain("ScamShield is still checking this message");
    guard.shadowRoot!.querySelector("dialog")!.dispatchEvent(new Event("cancel", { cancelable: true }));
    await settle();
    expect(opened).toEqual([]);
    c.stop();
  });
});

describe("QA2-P1-02: Gemini Nano timeout", () => {
  it("answers with the rules result, offers the masked cloud check, never sends on its own", async () => {
    const cloud = vi.fn();
    const adapters: ModelAdapters = {
      isOnDeviceAvailable: async () => true,
      runOnDevice: () => new Promise(() => undefined), // stuck
      runHybrid: async () => { cloud(); throw new Error("never"); },
      runCloud: async () => { cloud(); throw new Error("never"); },
    };
    const h = createOffscreenHandler({ adapters, modelStatus: async () => "available", cloudStatus: async () => ({ auth: true, appCheck: true }), onDeviceTimeoutMs: 5 });
    const res = await h.handle({ target: "offscreen", type: "offscreen:check", id: "m", text: S02, site: "whatsapp" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res).toMatchObject({ timedOut: true, askFirst: true });
    expect(res.result.source).toBe("rules");
    expect(res.result.verdict).toBe("scam");
    expect((res as { cloudPreview?: string }).cloudPreview).toBeDefined();
    expect(await h.handle({ target: "offscreen", type: "offscreen:explain", id: "m" })).toEqual({ ok: false, error: "ask_first" });
    expect(cloud).not.toHaveBeenCalled();
  });

  it("the card says so honestly", () => {
    const v: CardView = { kind: "verdict", result: result("scam", { source: "rules" }), linksOff: true, expanded: false, opinion: { status: "idle" }, askBeforeCloud: true, cloudEnabled: true, timedOut: true };
    expect(cardMarkup(v)).toContain("Gemini Nano is busy on this laptop, so this is a quick check only.");
    expect(cardMarkup(v)).toContain("Quick check");
  });
});

describe("QA2-P1-03: focus stays in the card", () => {
  it("after \"Why is this a scam?\" focus moves to the new section heading, and survives re-renders", () => {
    const card = new WarningCard(document, "x", () => undefined);
    document.body.appendChild(card.host);
    const base: CardView = { kind: "verdict", result: result("scam", { redFlags: [{ quote: "6-digit code", reason: "Asks for your code." }] }), linksOff: false, expanded: false, opinion: { status: "idle" }, askBeforeCloud: true, cloudEnabled: true };
    card.render({ ...base, expanded: true }, "more");
    expect(card._shadow.activeElement?.id).toBe("ss-more-h");
    card.render({ ...base, expanded: true, opinion: { status: "loading" } }, "opinion");
    expect(card._shadow.activeElement?.id).toBe("ss-opinion");
    card.render({ ...base, expanded: true, opinion: { status: "error", code: "busy" } });
    expect(card._shadow.activeElement?.id).toBe("ss-opinion"); // kept across the re-render
    card.host.remove();
  });
});

describe("QA2-P1-04: ask before using the cloud", () => {
  it("automatic is the default; always / never are stored as true / false", () => {
    expect(settingsFrom(undefined).askBeforeCloud).toBeNull();
    expect(settingsFrom({ askBeforeCloud: true }).askBeforeCloud).toBe(true);
    expect(settingsFrom({ askBeforeCloud: false }).askBeforeCloud).toBe(false);
  });

  it("always: even with Nano available, \"Why…\" asks first and nothing escalates in the background", async () => {
    const cloud = vi.fn(async () => ({ text: "{}" }));
    const adapters: ModelAdapters = {
      isOnDeviceAvailable: async () => true,
      runOnDevice: async () => ({ text: JSON.stringify({ verdict: "suspicious", confidence: 0.3, category: "fake_prize", redFlags: [], advice: "x", names: [], language: "en" }) }),
      runHybrid: async () => { throw new Error("never"); },
      runCloud: cloud,
    };
    const h = createOffscreenHandler({ adapters, modelStatus: async () => "available", cloudStatus: async () => ({ auth: true, appCheck: true }) });
    const res = await h.handle({ target: "offscreen", type: "offscreen:check", id: "m", text: S02, site: "whatsapp", settings: { askBeforeCloud: true } });
    expect(res).toMatchObject({ askFirst: true });
    expect(await h.handle({ target: "offscreen", type: "offscreen:explain", id: "m", settings: { askBeforeCloud: true } })).toEqual({ ok: false, error: "ask_first" });
    expect(cloud).not.toHaveBeenCalled();
  });
});

describe("QA2-P1-06: practice pages", () => {
  it("only the ScamShield site's /try/ pages (and the dev server) count as practice", () => {
    const loc = (href: string) => new URL(href) as unknown as Location;
    expect(isPracticePage(loc("https://scamshield-drgth.web.app/try/chat.html"))).toBe(true);
    expect(isPracticePage(loc("http://localhost:5173/try/email.html"))).toBe(true);
    expect(isPracticePage(loc("https://web.whatsapp.com/"))).toBe(false);
    expect(isPracticePage(loc("https://scamshield-drgth.web.app/check"))).toBe(false);
  });

  it("the practice flag passes the guard, and practice checks never send family alerts", async () => {
    expect(parseRequest({ type: "check", id: "a", text: "x", site: "whatsapp", practice: true })).toMatchObject({ practice: true });
    expect(parseRequest({ type: "check", id: "a", text: "x", site: "whatsapp", practice: "yes" })).not.toHaveProperty("practice");
    const data: Record<string, unknown> = { family: { familyId: "f", familyName: "Khan family", deviceLabel: "Ammi’s laptop", joinedAt: 0, alertsEnabled: true } };
    const local: KV = { get: async (k) => (k in data ? { [k]: data[k] } : {}), set: async (i) => void Object.assign(data, i) };
    const sent: string[] = [];
    const deps: HandlerDeps = {
      toOffscreen: (async (r: OffscreenRequest) => {
        sent.push(r.type);
        return r.type === "offscreen:check" ? { ok: true, result: result("scam"), alert: { category: "fake_prize" } } : { ok: true };
      }) as HandlerDeps["toOffscreen"],
      closeOffscreen: async () => undefined, stats: new StatsStore(local), sites: async () => ({ whatsapp: true, gmail: true }),
      settings: async () => ({}), downloadProgress: async () => undefined, local,
    };
    await handleRequest({ type: "check", id: "p", text: S02, site: "whatsapp", practice: true }, deps);
    await settle();
    expect(sent).not.toContain("offscreen:family-send");
  });
});

describe("QA2 P2s", () => {
  const v = (more: Partial<Extract<CardView, { kind: "verdict" }>> = {}): CardView => ({ kind: "verdict", result: result("scam"), linksOff: true, expanded: true, opinion: { status: "idle" }, askBeforeCloud: false, cloudEnabled: true, ...more });

  it("P2-03: \"Report it\" is a plain list; Gmail says how to report phishing instead of a number", () => {
    expect(cardMarkup(v())).toContain('<ul class="report-list"><li dir="auto">Report the number to PTA.</li></ul>');
    const email = cardMarkup({ ...v(), variant: "email" });
    expect(email).toContain("Report it as phishing in Gmail");
    expect(email).not.toContain("Report the number to PTA");
  });

  it("P2-04: Nano's advice is hidden once a second opinion is shown", () => {
    expect(cardMarkup(v())).toContain("What the check on this laptop said");
    const op = { verdict: "scam" as const, confidence: 0.9, category: "fake_prize" as const, stage: 2 as const, title: "Fake prize.", explanation: "", steps: ["Don't reply."], reportTo: [], maskedPayload: "x", latencyMs: 1 };
    expect(cardMarkup(v({ opinion: { status: "ready", opinion: op } }))).not.toContain("What the check on this laptop said");
  });

  it("P2-06: \"the links\" when several were turned off", () => {
    expect(cardMarkup(v({ linkCount: 1 }))).toContain("We’ve turned off the link.");
    expect(cardMarkup(v({ linkCount: 3 }))).toContain("We’ve turned off the links.");
  });

  it("P2-07: offline copy promises nothing", () => {
    expect(cardMarkup(v({ opinion: { status: "error", code: "offline" } }))).toContain("More detail needs the internet.");
  });

  it("P2-15: Undo takes the \"not a scam\" count back", async () => {
    const data: Record<string, unknown> = {};
    const local: KV = { get: async (k) => (k in data ? { [k]: structuredClone(data[k]) } : {}), set: async (i) => void Object.assign(data, structuredClone(i)) };
    const deps: HandlerDeps = {
      toOffscreen: (async () => ({ ok: true })) as HandlerDeps["toOffscreen"], closeOffscreen: async () => undefined, stats: new StatsStore(local),
      sites: async () => ({ whatsapp: true, gmail: true }), settings: async () => ({}), downloadProgress: async () => undefined, local,
    };
    await handleRequest({ type: "feedback", id: "m", notScam: true }, deps);
    await handleRequest({ type: "feedback", id: "m", notScam: false }, deps);
    expect((data[STATS_KEY] as { markedNotScam: number }).markedNotScam).toBe(0);
  });
});
