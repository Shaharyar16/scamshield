// @vitest-environment jsdom
// P0 (2026-11-29): WhatsApp Web dropped the "false_/true_" data-id prefix, so the extension checked nothing.
// Incoming detection now: (a) legacy prefix, (b) tail-in / tail-out icon, (c) inherit from the previous message,
// (d) geometry (RTL-aware). Plus: what to check when a chat opens (unread divider / last 10 minutes), the
// background notification decision, and the popup's diagnostic line.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckResult } from "@scamshield/core";
import { WhatsAppController, type WaDiag } from "../src/content/whatsappController.ts";
import {
  classify, extractIncoming, findPanel, findUnreadDivider, initialPicks, isIncoming, isUnreadDividerText, messageElements, sentAt,
} from "../src/content/whatsappSelectors.ts";
import { alertId, alertText, diagLine, handleBgAlert, parseAlertId, shouldNotify, DIAG_KEY } from "../src/background/alerts.ts";
import { handleRequest, type HandlerDeps } from "../src/background/handler.ts";
import { parseRequest, type CheckResponse } from "../src/lib/messages.ts";
import { settingsFrom, SETTINGS_KEY, StatsStore, type KV } from "../src/lib/stats.ts";

import FIXTURE from "./fixtures/whatsapp-mock.html?raw";

const S02 = "Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai. Inaam lene ke liye apna CNIC number aur abhi bheja gaya 6-digit code reply karein. Aaj 6 baje tak. bisp-inaam.site/claim";
const S12 = "Aap ka Easypaisa account band ho jayega. Apni verification ke liye 4-digit PIN aur CNIC number is number par bhejein: 0345 0000611";
const FIRST = "Assalam o alaikum";
const EID = "Can you call me when you're free? Need to discuss the plan for Eid.";
/** Long after the fixture chat's 10:41-10:42 messages: nothing old is re-checked on open. */
const LATER = () => new Date(2026, 10, 29, 18, 0).getTime();

const SCRIPT = /<script>([\s\S]*?)<\/script>/.exec(FIXTURE)![1];
type MockWin = Window & { addIncoming(t: string): string; addOutgoing(t: string): string; switchChat(): void; openChatWithUnread(keys?: string[]): void; addUnreadDivider(n?: number): void };
const w = () => window as unknown as MockWin;

/** Loads the mock chat and runs its own script (the NEW format unless ?dom=legacy), like a browser would. */
function loadMock(query = "") {
  history.replaceState(null, "", `/whatsapp-mock.html${query}`);
  document.documentElement.innerHTML = FIXTURE.replace(/^[\s\S]*?<html[^>]*>/i, "").replace(/<\/html>\s*$/i, "");
  document.documentElement.removeAttribute("dir");
  new Function(SCRIPT)();
}

const result = (verdict: CheckResult["verdict"]): CheckResult => ({
  verdict, confidence: 0.9, category: verdict === "safe" ? "none" : "fake_prize",
  redFlags: verdict === "safe" ? [] : [{ quote: "6-digit code", reason: "Nobody real asks for your login code." }],
  advice: "Don't reply.", language: "en", source: "on-device", latencyMs: 900, signals: [], stage: 1,
});
const settle = async () => {
  for (let i = 0; i < 40; i++) await new Promise((r) => setTimeout(r, 2));
};
function controller(now = LATER, extra: Partial<ConstructorParameters<typeof WhatsAppController>[0]> = {}) {
  const check = vi.fn(async (_id: string, text: string): Promise<CheckResponse> => ({ ok: true, result: result(/BISP|Easypaisa|PIN/.test(text) ? "scam" : "safe") }));
  const c = new WhatsAppController({ doc: document, check, explain: vi.fn(), feedback: vi.fn(async () => ({ ok: true as const })), askBeforeCloud: () => true, debounceMs: 1, checkingDelayMs: 0, now, ...extra });
  return { c, check };
}
const cardAfter = (msg: Element | null | undefined) => msg?.nextElementSibling?.tagName.toLowerCase() === "scamshield-card";
const byText = (needle: string) => messageElements(document).find((m) => m.textContent?.includes(needle)) as HTMLElement;

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.removeAttribute("dir");
});

describe("LEGACY DOM (false_/true_ data-id prefix)", () => {
  beforeEach(() => loadMock("?dom=legacy"));

  it("keeps the prefix, has no tail icons, and sorts by the prefix", () => {
    expect(document.documentElement.getAttribute("data-mock-dom")).toBe("legacy");
    expect(document.querySelectorAll("#main [data-icon]").length).toBe(0);
    const sides = classify(messageElements(findPanel(document)!), findPanel(document));
    expect(sides.map((c) => [c.side, c.rule])).toEqual([["in", "legacy"], ["out", "legacy"], ["in", "legacy"], ["in", "legacy"]]);
    expect(extractIncoming(findPanel(document)!).map((m) => m.text)).toEqual([FIRST, EID]);
  });

  it("a new scam gets a card; an outgoing message is never checked", async () => {
    const { c, check } = controller();
    c.start();
    await settle();
    expect(check).not.toHaveBeenCalled(); // the chat's own messages are from 10:41, hours ago
    w().addOutgoing("Ok, I'll check and get back to you.");
    w().addIncoming("s02");
    await settle();
    expect(check.mock.calls.map((x) => x[1])).toEqual([S02]);
    expect(cardAfter(byText("BISP"))).toBe(true);
    c.stop();
  });
});

describe("NEW DOM (bare data-id, tail-in / tail-out on the first bubble of a group)", () => {
  beforeEach(() => loadMock());

  it("the mock renders the new format by default: bare ids, tails on group firsts only, no ticks", () => {
    expect(document.documentElement.getAttribute("data-mock-dom")).toBe("new");
    const msgs = messageElements(findPanel(document)!);
    for (const m of msgs) expect(m.getAttribute("data-id")!.split("_").length).toBe(1);
    expect(msgs.map((m) => m.querySelector("[data-icon]")?.getAttribute("data-icon") ?? null)).toEqual(["tail-in", "tail-out", "tail-in", null]);
  });

  it("sorts by tail, and follow-on bubbles inherit the side of the previous tailed message", () => {
    w().addIncoming("n02"); // follow-on of the incoming group (after the photo): no tail
    w().addOutgoing("Theek hai");
    w().addOutgoing("Kal baat karte hain"); // follow-on outgoing
    w().addIncoming("s12"); // new incoming group: tail-in
    const panel = findPanel(document)!;
    const sides = classify(messageElements(panel), panel);
    expect(sides.map((c) => `${c.side}:${c.rule}`)).toEqual([
      "in:tail", "out:tail", "in:tail", "in:inherit", "in:inherit", "out:tail", "out:inherit", "in:tail",
    ]);
    expect(extractIncoming(panel).map((m) => m.text)).toEqual([FIRST, EID, "Khana kha liya?", S12]);
    expect(isIncoming(byText("Kal baat"))).toBe(false);
    expect(isIncoming(byText("Khana kha"))).toBe(true);
  });

  it("a scam arriving as a follow-on bubble (no tail) gets a card; outgoing is not checked; counter and diagnostics move", async () => {
    const diags: WaDiag[] = [];
    const alerts: string[] = [];
    const { c, check } = controller(LATER, { onDiag: (d) => diags.push(d), onAlert: (v) => alerts.push(v) });
    c.start();
    await settle();
    expect(check).not.toHaveBeenCalled();
    expect(c.diag()).toMatchObject({ chat: true, incoming: 2, lastCheck: null });

    w().addIncoming("s02"); // follows the incoming photo: no tail icon
    expect(byText("BISP").querySelector("[data-icon]")).toBeNull();
    w().addOutgoing("Kaun?");
    await settle();
    expect(check.mock.calls.map((x) => x[1])).toEqual([S02]);
    expect(cardAfter(byText("BISP"))).toBe(true);
    expect(cardAfter(byText("Kaun?"))).toBe(false);
    expect(alerts).toEqual(["scam"]);

    w().addIncoming("n02"); // after an outgoing bubble: tail-in, safe -> checked, no card, no alert
    await settle();
    expect(check).toHaveBeenCalledTimes(2);
    expect(alerts).toEqual(["scam"]);
    expect(c.diag()).toEqual({ chat: true, incoming: 4, lastCheck: LATER() });
    expect(diags.at(-1)).toEqual({ chat: true, incoming: 4, lastCheck: LATER() });
    // Diagnostics are counts and a time only.
    expect(JSON.stringify(diags)).not.toMatch(/BISP|Khana|3EB0|0000482/);

    // Re-opening the same chat (a new panel, same messages) checks nothing again.
    w().switchChat();
    await settle();
    expect(check).toHaveBeenCalledTimes(2);
    c.stop();
  });

  it("opening a chat with WhatsApp's unread divider checks only the unread incoming messages (even if older than 10 minutes)", async () => {
    const { c, check } = controller(() => Date.now());
    c.start();
    await settle();
    check.mockClear();
    w().openChatWithUnread(["s02", "s12"]);
    await settle();
    expect(check.mock.calls.map((x) => x[1]).sort()).toEqual([S02, S12].sort());
    expect(check.mock.calls.map((x) => x[1])).not.toContain("Salam, kal milte hain.");
    expect(cardAfter(byText("BISP"))).toBe(true);
    expect(cardAfter(byText("Easypaisa"))).toBe(true);
    c.stop();
  });
});

describe("geometry fallback (no prefix, no tail before the first bubble)", () => {
  /** A chat whose first rendered bubbles are follow-ons: no tails anywhere, so only the layout can tell. */
  function geometryChat(rtl: boolean) {
    document.documentElement.innerHTML = `<body><div id="main"><div role="application">
      <div role="row"><div data-id="AAA1"><div data-pre-plain-text="[10:41, 29/11/2026] +92 311 0000482: "><span dir="ltr">Left bubble</span></div></div></div>
      <div role="row"><div data-id="AAA2"><div data-pre-plain-text="[10:41, 29/11/2026] You: "><span dir="ltr">Right bubble</span></div></div></div>
    </div></div></body>`;
    if (rtl) document.documentElement.setAttribute("dir", "rtl");
    const rect = (left: number, right: number) => ({ left, right, width: right - left, top: 0, bottom: 20, height: 20, x: left, y: 0, toJSON: () => ({}) }) as DOMRect;
    const panel = document.getElementById("main")!;
    vi.spyOn(panel, "getBoundingClientRect").mockReturnValue(rect(0, 1000));
    const [a, b] = Array.from(document.querySelectorAll("[data-pre-plain-text]"));
    vi.spyOn(a, "getBoundingClientRect").mockReturnValue(rect(40, 420));
    vi.spyOn(b, "getBoundingClientRect").mockReturnValue(rect(600, 960));
    return panel;
  }

  it("LTR: left of the panel's centre = incoming", () => {
    const panel = geometryChat(false);
    const sides = classify(messageElements(panel), panel);
    expect(sides.map((c) => `${c.side}:${c.rule}`)).toEqual(["in:geometry", "out:geometry"]); // geometry is not a "tail": each untailed bubble is measured
  });

  it("RTL WhatsApp (dir=rtl): right of the centre = incoming, mirrored", () => {
    const panel = geometryChat(true);
    const first = classify(messageElements(panel).slice(1), panel);
    expect(first.map((c) => `${c.side}:${c.rule}`)).toEqual(["in:geometry"]);
    const both = classify(messageElements(panel), panel);
    expect(both[0]).toMatchObject({ side: "out", rule: "geometry" });
  });

  it("no layout and no clues: nothing is checked, and ONE warning with counts only", async () => {
    document.documentElement.innerHTML = `<body><div id="main"><div role="application">
      <div role="row"><div data-id="BBB1"><div data-pre-plain-text="[10:41, 29/11/2026] +92 311 0000482: "><span dir="ltr">Secret words here</span></div></div></div>
    </div></div></body>`;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { c, check } = controller(() => new Date(2026, 10, 29, 10, 43).getTime());
    c.start();
    await settle();
    document.querySelector('[role="application"]')!.insertAdjacentHTML("beforeend", `<div role="row"><div data-id="BBB2"><div data-pre-plain-text="[10:43, 29/11/2026] x: "><span dir="ltr">More secret words</span></div></div></div>`);
    await settle();
    expect(check).not.toHaveBeenCalled();
    const ours = warn.mock.calls.filter((x) => String(x[0]).includes("none could be sorted"));
    expect(ours.length).toBe(1);
    expect(String(ours[0][0])).toContain("1 messages in the open chat (1 with text)");
    expect(String(ours[0][0])).not.toMatch(/Secret|0000482|BBB/);
    c.stop();
  });
});

describe("when a chat opens", () => {
  it("recognises the unread divider in English and Urdu, by text or aria-label", () => {
    for (const s of ["3 unread messages", "1 UNREAD MESSAGE", "۳ بغیر پڑھے پیغامات", "2 غیر پڑھے ہوئے پیغامات", "٣ رسائل غير مقروءة"]) expect(isUnreadDividerText(s), s).toBe(true);
    for (const s of ["Unread", "Today", "3 messages", "You have 3 unread messages in another chat and this is a long sentence that keeps going"]) expect(isUnreadDividerText(s), s).toBe(false);
    document.body.innerHTML = `<div id="main"><div role="application">
      <div role="row"><div data-id="X1"><div data-pre-plain-text="[10:00, 29/11/2026] a: "><span dir="ltr">5 unread messages</span></div></div></div>
      <div role="row"><div aria-label="2 unread messages"><span></span></div></div>
      <div role="row"><div data-id="X2"><span data-icon="tail-in"></span><div data-pre-plain-text="[10:01, 29/11/2026] a: "><span dir="ltr">after</span></div></div></div>
    </div></div>`;
    const divider = findUnreadDivider(document.getElementById("main")!);
    expect(divider?.getAttribute("aria-label")).toBe("2 unread messages"); // not the message that says "5 unread messages"
  });

  it("no divider: only the last 1-3 incoming messages that are under 10 minutes old", () => {
    const now = new Date(2026, 10, 29, 14, 30).getTime();
    const row = (id: string, time: string, text: string) => `<div role="row"><div data-id="${id}"><span data-icon="tail-in"></span><div data-pre-plain-text="[${time}, 29/11/2026] +92 311 0000482: "><span dir="ltr">${text}</span></div></div></div>`;
    document.body.innerHTML = `<div id="main"><div role="application">${row("A", "13:00", "old")}${row("B", "14:00", "half an hour")}${row("C", "14:22", "eight minutes")}${row("D", "2:29 PM", "one minute")}</div></div>`;
    const panel = document.getElementById("main")!;
    const incoming = extractIncoming(panel).map((m) => m.el);
    expect(initialPicks(incoming, panel, now).map((el) => el.textContent)).toEqual(["eight minutes", "one minute"]);
    expect(initialPicks(incoming, panel, now, { recentCount: 1 }).map((el) => el.textContent)).toEqual(["one minute"]);
  });

  it("reads WhatsApp's time in its common formats", () => {
    const now = new Date(2026, 10, 29, 22, 45).getTime();
    const at = (h: number, m: number, day = 29) => new Date(2026, 10, day, h, m).getTime();
    expect(sentAt("[22:41, 29/11/2026] +92 311 0000482: ", now)).toBe(at(22, 41));
    expect(sentAt("[10:41 PM, 11/29/2026] Ali: ", now)).toBe(at(22, 41));
    expect(sentAt("[10:41 pm, 2026-11-29] Ali: ", now)).toBe(at(22, 41));
    expect(sentAt("[10:41, 29/11/2026] x: ", now)).toBe(at(22, 41)); // 12-hour without am/pm: the nearer one
    expect(sentAt("[۲۲:۴۱، ۲۹/۱۱/۲۰۲۶] x: ", now)).toBe(at(22, 41)); // Urdu digits
    expect(sentAt("[23:58, 28/11/2026] x: ", new Date(2026, 10, 29, 0, 3).getTime())).toBe(at(23, 58, 28)); // across midnight
    expect(sentAt("no time here", now)).toBeNull();
  });
});

describe("background notification (2c)", () => {
  it("decision: hidden tab -> notify, visible active tab -> no, inactive tab -> notify, switch off -> never", () => {
    expect(shouldNotify({ enabled: true, hidden: true, tabActive: true })).toBe(true);
    expect(shouldNotify({ enabled: true, hidden: false, tabActive: true })).toBe(false);
    expect(shouldNotify({ enabled: true, hidden: false, tabActive: false })).toBe(true);
    expect(shouldNotify({ enabled: false, hidden: true, tabActive: false })).toBe(false);
  });

  it("fixed, masked text only (en + ur); the id brings back the right tab", () => {
    expect(alertText("en", "scam")).toEqual({ title: "ScamShield", message: "A new WhatsApp message looks like a scam. Open WhatsApp to see why." });
    expect(alertText("en", "suspicious").message).toBe("A new WhatsApp message needs a careful look. Open WhatsApp to see why.");
    expect(alertText("ur", "scam").message).toMatch(/[؀-ۿ]/);
    expect(parseAlertId(alertId(41, 7))).toEqual({ tabId: 41, windowId: 7 });
    expect(parseAlertId("other:1:2")).toBeNull();
  });

  it("handleBgAlert: shows only for a background tab with the switch on", async () => {
    const notify = vi.fn(async () => undefined);
    const deps = (bgAlerts: boolean, uiLang: "en" | "ur" = "en") => ({ alertSettings: async () => ({ bgAlerts, uiLang }), notify });
    const tab = { id: 5, windowId: 2, active: true };
    expect(await handleBgAlert({ type: "bg-alert", site: "whatsapp", verdict: "scam", hidden: false }, tab, deps(true))).toEqual({ ok: true, shown: false });
    expect(notify).not.toHaveBeenCalled();
    expect(await handleBgAlert({ type: "bg-alert", site: "whatsapp", verdict: "scam", hidden: true }, tab, deps(true))).toEqual({ ok: true, shown: true });
    expect(notify).toHaveBeenCalledWith("scamshield-alert:5:2", alertText("en", "scam"));
    notify.mockClear();
    expect(await handleBgAlert({ type: "bg-alert", site: "whatsapp", verdict: "scam", hidden: true }, tab, deps(false))).toEqual({ ok: true, shown: false });
    expect(await handleBgAlert({ type: "bg-alert", site: "whatsapp", verdict: "suspicious", hidden: true }, undefined, deps(true))).toEqual({ ok: true, shown: false });
    expect(notify).not.toHaveBeenCalled();
    await handleBgAlert({ type: "bg-alert", site: "whatsapp", verdict: "scam", hidden: false }, { ...tab, active: false }, deps(true, "ur"));
    expect(notify).toHaveBeenCalledWith("scamshield-alert:5:2", alertText("ur", "scam"));
  });

  it("through the service-worker handler: the setting defaults to on, and the request can't carry text", async () => {
    const data: Record<string, unknown> = {};
    const kv = (): KV => ({ get: async (k) => (typeof k === "string" ? { [k]: data[k] } : {}), set: async (items) => void Object.assign(data, items) });
    const local = kv();
    const sessionData: Record<string, unknown> = {};
    const session: KV = { get: async (k) => (typeof k === "string" ? { [k]: sessionData[k] } : {}), set: async (items) => void Object.assign(sessionData, items) };
    const notify = vi.fn(async () => undefined);
    const deps = { toOffscreen: vi.fn(), closeOffscreen: vi.fn(), stats: new StatsStore(local), sites: async () => ({ whatsapp: true, gmail: true }), settings: async () => ({}), downloadProgress: async () => undefined, local, notify, session, now: () => 1234 } as unknown as HandlerDeps;
    expect(settingsFrom(undefined).bgAlerts).toBe(true);
    const req = parseRequest({ type: "bg-alert", site: "whatsapp", verdict: "scam", hidden: true, text: S02 })!;
    expect(JSON.stringify(req)).not.toContain("BISP");
    expect(await handleRequest(req, deps, { tab: { id: 9, windowId: 1, active: false } })).toEqual({ ok: true, shown: true });
    expect(JSON.stringify(notify.mock.calls)).not.toContain("BISP");
    data[SETTINGS_KEY] = { bgAlerts: false };
    expect(await handleRequest(req, deps, { tab: { id: 9, windowId: 1, active: false } })).toEqual({ ok: true, shown: false });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(parseRequest({ type: "bg-alert", site: "whatsapp", verdict: "safe", hidden: true })).toBeNull();

    const diag = parseRequest({ type: "site-diag", site: "whatsapp", chat: true, incoming: 3, lastCheck: 99, text: "x" })!;
    expect(await handleRequest(diag, deps)).toEqual({ ok: true });
    expect(sessionData[DIAG_KEY]).toEqual({ chat: true, incoming: 3, lastCheck: 99, at: 1234 });
  });

  it("switch off in the content script path: the controller still reports the verdict, the SW shows nothing", async () => {
    loadMock();
    const sent: string[] = [];
    const { c } = controller(LATER, { onAlert: (v) => sent.push(v) });
    c.start();
    await settle();
    w().addIncoming("s12");
    await settle();
    expect(sent).toEqual(["scam"]);
    const notify = vi.fn(async () => undefined);
    await handleBgAlert({ type: "bg-alert", site: "whatsapp", verdict: "scam", hidden: true }, { id: 1, windowId: 1, active: false }, { alertSettings: async () => ({ bgAlerts: false, uiLang: "en" }), notify });
    expect(notify).not.toHaveBeenCalled();
    c.stop();
  });
});

describe("popup diagnostic line", () => {
  it("chat found / no chat / not open, en + ur", () => {
    const at = new Date(2026, 10, 29, 10, 42).getTime();
    expect(diagLine({ chat: true, incoming: 4, lastCheck: at, at }, "en")).toBe("WhatsApp Web: chat found · 4 incoming seen · last check 10:42");
    expect(diagLine({ chat: true, incoming: 0, lastCheck: null, at }, "en")).toBe("WhatsApp Web: chat found · 0 incoming seen · no check yet");
    expect(diagLine({ chat: false, incoming: 0, lastCheck: null, at }, "en")).toBe("WhatsApp Web: no chat open");
    expect(diagLine(null, "en")).toBe("WhatsApp Web: not open yet");
    const ur = diagLine({ chat: true, incoming: 4, lastCheck: at, at }, "ur");
    expect(ur).toMatch(/[؀-ۿ]/);
    expect(ur).toContain("10:42");
  });
});
