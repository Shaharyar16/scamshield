// @vitest-environment jsdom
// whatsapp-warning.md 2a: chat-list row markers. Built without a probe of the real chat-list DOM, so these
// fixtures are PLAUSIBLE variants (#pane-side grid/row, #side list/listitem, data-testid cells, Urdu aria-label,
// numeric badge next to an icon), plus rows that must never be checked (no badge, my own last message, the open
// chat) and one page that matches nothing (no-op + "not recognised"). Every name and number is invented.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModelAdapters, Verdict } from "@scamshield/core";
import { ChatListWatcher, RowMarker, rulesVerdict, withSenderSignal, type ListDiag } from "../src/content/chatList.ts";
import { chatRows, findChatList, isRawNumber, previewElement, rowInfo, unreadOf } from "../src/content/chatListSelectors.ts";
import { LIST_DIAG_KEY, listDiagLine, listDiagStored } from "../src/background/alerts.ts";
import { allowed, handleRequest, type HandlerDeps } from "../src/background/handler.ts";
import { createOffscreenHandler } from "../src/offscreen/handler.ts";
import { parseRequest, type PreviewCheckResponse } from "../src/lib/messages.ts";
import { StatsStore, type KV } from "../src/lib/stats.ts";

const SCAM = "Aap ka parcel customs par ruka hua hai. Rs 1,450 fee 2 ghante mein jama karein warna parcel wapas chala jayega. Pay here: parcel-delivery-pk.top/pay";
const ORDINARY = "lights off at 12 tonight";
const NUMBER = "+92 300 0000736";

/** One chat row's inner markup (WhatsApp-like: title line with time, preview line with icons and badge). */
function cell(o: { title: string; preview: string; time?: string; badge?: string | null; badgeLabel?: string | null; tick?: boolean; selected?: boolean; you?: boolean }) {
  const badge = o.badge === null ? "" : o.badgeLabel === null
    ? `<span data-icon="pinned"></span><span>${o.badge ?? "1"}</span>`
    : `<span aria-label="${o.badgeLabel ?? `${o.badge ?? "1"} unread message`}">${o.badge ?? "1"}</span>`;
  return `<div role="gridcell"><div class="av"></div><div>
    <div><span dir="auto" title="${o.title}">${o.title}</span><div>${o.time ?? "10:42"}</div></div>
    <div><div>${o.tick ? '<span data-icon="msg-dblcheck" aria-label=" Read "></span>' : ""}${o.you ? '<span dir="auto">You: </span>' : ""}<span dir="ltr" title="${o.preview}">${o.preview}</span></div><div>${badge}</div></div>
  </div></div>`;
}

type RowSpec = Parameters<typeof cell>[0];
const VARIANTS: Record<string, (rows: RowSpec[]) => string> = {
  /** Current-looking: #pane-side > grid[aria-label] > role=row. */
  paneGrid: (rows) => `<div id="app"><div id="side"><div id="pane-side"><div role="grid" aria-label="Chat list">${rows.map((r) => `<div role="row" aria-selected="${r.selected ? "true" : "false"}">${cell(r)}</div>`).join("")}</div></div></div><div id="main"></div></div>`,
  /** No #pane-side: #side > role=list > role=listitem. */
  sideList: (rows) => `<div id="app"><div id="side"><div role="list" aria-label="Chat list">${rows.map((r) => `<div role="listitem"${r.selected ? ' aria-selected="true"' : ""}>${cell(r)}</div>`).join("")}</div></div></div>`,
  /** Older: listbox / option. */
  listbox: (rows) => `<div id="side"><div role="listbox" aria-label="Chats">${rows.map((r) => `<div role="option">${cell(r)}</div>`).join("")}</div></div>`,
  /** Test-id only, no roles at all on the rows. */
  testid: (rows) => `<div><div data-testid="chat-list">${rows.map((r) => `<div data-testid="cell-frame-container">${cell(r).replace('role="gridcell"', "")}</div>`).join("")}</div></div>`,
};

function load(html: string) {
  document.body.innerHTML = html;
}

const settle = async (w?: ChatListWatcher) => {
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 2));
    if (w) await w.idle;
  }
};

function watcher(verdictFor: (text: string) => Verdict = (t) => (t === SCAM ? "scam" : "safe"), extra: Partial<ConstructorParameters<typeof ChatListWatcher>[0]> = {}) {
  const check = vi.fn(async (text: string): Promise<PreviewCheckResponse> => ({ ok: true, verdict: verdictFor(text), source: "on-device" }));
  const onAlert = vi.fn();
  const diags: ListDiag[] = [];
  const w = new ChatListWatcher({ doc: document, check, onAlert, onDiag: (d) => diags.push(d), debounceMs: 1, graceMs: 50, ...extra });
  return { w, check, onAlert, diags };
}
const markers = () => Array.from(document.querySelectorAll("scamshield-row-marker")) as HTMLElement[];

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
  document.documentElement.removeAttribute("dir");
});

describe("chat-list selectors (DOM variants)", () => {
  for (const [name, make] of Object.entries(VARIANTS)) {
    it(`${name}: finds the list, its rows, the unread badge, the sender and the preview`, () => {
      load(make([{ title: NUMBER, preview: SCAM }, { title: "Ammi", preview: "Khana kha liya?", badge: null }]));
      const found = findChatList(document)!;
      expect(found, name).not.toBeNull();
      expect(found.rows).toHaveLength(2);
      const [a, b] = found.rows.map(rowInfo);
      expect(a).toMatchObject({ unread: true, unreadCount: 1, sender: NUMBER, senderIsNumber: true, preview: SCAM, checkable: true, outgoing: false });
      expect(b).toMatchObject({ unread: false, sender: "Ammi", senderIsNumber: false, checkable: false, preview: "" });
    });
  }

  it("rows inside the open chat (#main) are never chat-list rows", () => {
    load(`<div id="main"><div role="application"><div role="row" data-id="x"></div></div></div>`);
    expect(findChatList(document)).toBeNull();
  });

  it("an Urdu aria-label counts as unread, with its count (Urdu digits too)", () => {
    load(VARIANTS.paneGrid([{ title: "Bilal", preview: SCAM, badge: "۲", badgeLabel: "۲ نہ پڑھے گئے پیغامات" }]));
    expect(unreadOf(findChatList(document)!.rows[0])).toEqual({ unread: true, count: 2 });
    load(VARIANTS.paneGrid([{ title: "Bilal", preview: SCAM, badge: "3", badgeLabel: "3 ان پڑھ پیغامات" }]));
    expect(unreadOf(findChatList(document)!.rows[0])).toEqual({ unread: true, count: 3 });
  });

  it("fallback: a bare numeric badge next to a [data-icon] counts as unread", () => {
    load(VARIANTS.testid([{ title: "Bilal", preview: SCAM, badge: "4", badgeLabel: null }]));
    const row = findChatList(document)!.rows[0];
    expect(unreadOf(row)).toEqual({ unread: true, count: 4 });
    expect(rowInfo(row).checkable).toBe(true);
  });

  it("the time, the title and the badge are never taken as the preview", () => {
    load(VARIANTS.paneGrid([{ title: "Hostel 4B", preview: `Zain: ${ORDINARY}`, time: "Yesterday" }]));
    const row = findChatList(document)!.rows[0];
    expect(previewElement(row)?.getAttribute("title")).toBe(`Zain: ${ORDINARY}`);
  });

  it("my own last message is never checked: ticks, a 'You:' prefix, an 'آپ:' prefix", () => {
    load(VARIANTS.paneGrid([
      { title: "Sana", preview: SCAM, tick: true },
      { title: "Sana", preview: SCAM, you: true },
      { title: "Sana", preview: `آپ: ${SCAM}` },
      { title: "Sana", preview: `Draft: ${SCAM}` },
    ]));
    const infos = findChatList(document)!.rows.map(rowInfo);
    expect(infos.map((i) => i.outgoing)).toEqual([true, true, true, true]);
    expect(infos.every((i) => !i.checkable && i.preview === "")).toBe(true);
  });

  it("the open (selected) chat is left to the open-chat check", () => {
    load(VARIANTS.paneGrid([{ title: NUMBER, preview: SCAM, selected: true }]));
    expect(rowInfo(findChatList(document)!.rows[0])).toMatchObject({ selected: true, checkable: false });
  });

  it("raw phone numbers vs saved contacts", () => {
    expect(isRawNumber("+92 300 0000736")).toBe(true);
    expect(isRawNumber("0311 0000482")).toBe(true);
    expect(isRawNumber("(0300) 000-0736")).toBe(true);
    expect(isRawNumber("+۹۲ ۳۰۰ ۰۰۰۰۷۳۶")).toBe(true);
    expect(isRawNumber("Ammi")).toBe(false);
    expect(isRawNumber("Bilal 2")).toBe(false);
    expect(isRawNumber("12345")).toBe(false);
  });

  it("nested row matches: only the outermost row is kept", () => {
    load(`<div id="pane-side"><div role="grid" aria-label="Chat list"><div role="row"><div role="row">${cell({ title: "A", preview: SCAM })}</div></div></div></div>`);
    expect(chatRows(document.getElementById("pane-side")!)).toHaveLength(1);
  });
});

describe("unknown_sender signal", () => {
  it("never marks a safe preview, lifts suspicious one notch to scam, leaves scam as scam", () => {
    expect(withSenderSignal("safe", true)).toBe("safe");
    expect(withSenderSignal("suspicious", true)).toBe("scam");
    expect(withSenderSignal("scam", true)).toBe("scam");
    expect(withSenderSignal("suspicious", false)).toBe("suspicious");
  });
});

describe("ChatListWatcher", () => {
  it("marks an unread scam preview from an unknown number; leaves read, safe and outgoing rows alone", async () => {
    load(VARIANTS.paneGrid([
      { title: NUMBER, preview: SCAM },
      { title: "Hostel 4B", preview: `Zain: ${ORDINARY}`, badge: "2" },
      { title: "Ammi", preview: SCAM, badge: null },
      { title: "Sana", preview: SCAM, tick: true },
    ]));
    const { w, check, onAlert, diags } = watcher();
    w.start();
    await settle(w);
    // Only the two unread, incoming rows were checked; the no-badge and outgoing rows never were.
    expect(check.mock.calls.map((c) => c[0]).sort()).toEqual([SCAM, `Zain: ${ORDINARY}`].sort());
    const m = markers();
    expect(m).toHaveLength(1);
    expect(m[0].closest('[role="row"]')?.textContent).toContain(NUMBER);
    // Inside the row, just before the preview text, in the preview's own line.
    expect(m[0].nextElementSibling?.getAttribute("title")).toBe(SCAM);
    expect(m[0].getAttribute("aria-label")).toBe("ScamShield: Looks like a scam — open to see why. Checked from the preview.");
    expect(m[0].getAttribute("role")).toBe("img");
    expect(m[0].getAttribute("data-verdict")).toBe("scam");
    expect(m[0].textContent).toBe(""); // closed shadow root: nothing added to the row's own text
    expect(onAlert).toHaveBeenCalledTimes(1);
    expect(onAlert).toHaveBeenCalledWith("scam");
    expect(diags.at(-1)).toEqual({ found: true, rows: 4, marked: 1 });
    w.stop();
    expect(markers()).toHaveLength(0);
  });

  it("the marker never takes clicks: pointer-events:none, and clicks reach the row", async () => {
    load(VARIANTS.paneGrid([{ title: NUMBER, preview: SCAM }]));
    const { w } = watcher();
    w.start();
    await settle(w);
    const marker = new RowMarker(document);
    marker.render("scam", "en");
    // QA9 P1-4: a short visible label; the full sentence stays in aria-label / title.
    expect(marker._text()).toContain("Looks like a scam");
    expect(marker._text()).not.toContain("open to see why");
    expect(marker._text()).not.toContain("Checked from the preview.");
    expect(marker._text()).toContain("Scam");
    expect(marker.host.getAttribute("title")).toBe("ScamShield: Looks like a scam — open to see why. Checked from the preview.");
    const amber = new RowMarker(document);
    amber.render("suspicious", "ur");
    expect(amber._text()).toContain("پہلے تصدیق کریں");
    expect(amber._text()).not.toContain("وجہ جاننے");
    const host = markers()[0];
    const row = host.closest('[role="row"]') as HTMLElement;
    const clicked = vi.fn();
    row.addEventListener("click", clicked);
    host.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(clicked).toHaveBeenCalledTimes(1);
    w.stop();
  });

  it("fit: the label is never cut; a preview too narrow to read is covered instead of shown as a stray glyph", () => {
    const line = document.createElement("div");
    line.style.display = "flex";
    const preview = document.createElement("span");
    preview.textContent = "Mubarak ho! Aap ka number BISP qurandazi mein";
    line.append(preview);
    document.body.replaceChildren(line);
    const m = new RowMarker(document);
    m.render("scam", "en");
    line.insertBefore(m.host, preview);
    const rect = (w: number) => ({ width: w, height: 18, x: 0, y: 0, top: 0, left: 0, right: w, bottom: 18, toJSON: () => ({}) }) as DOMRect;
    m.host.getBoundingClientRect = () => rect(150);
    line.getBoundingClientRect = () => rect(400);
    m.fit(preview);
    expect(m.host.style.maxWidth).toBe("394px"); // room for both; the preview keeps the rest
    expect(m.host.style.minWidth).toBe("");
    line.getBoundingClientRect = () => rect(200);
    m.fit(preview);
    expect(m.host.style.minWidth).toBe("194px"); // 44px left would show one letter: the marker takes it all
    expect(m.host.style.maxWidth).toBe("194px");
    line.getBoundingClientRect = () => rect(400);
    m.fit(preview);
    expect(m.host.style.minWidth).toBe("");
  });

  it("marker CSS: pointer-events:none, logical (RTL-safe) spacing, no absolute overlay", async () => {
    const src = (await import("../src/content/chatList.ts?raw")).default as string;
    const css = /const MARKER_CSS = `([\s\S]*?)`;/.exec(src)![1];
    expect(css).toMatch(/:host\{[^}]*pointer-events:none/);
    expect(css).toContain("margin-inline-end");
    expect(css).not.toMatch(/margin-(left|right)|position:\s*(absolute|fixed)/);
  });

  it("a suspicious preview: 'Check first' from a saved contact, lifted to scam from a raw number", async () => {
    load(VARIANTS.sideList([{ title: "Bilal", preview: "Can you send me 5000 today, I will explain later" }, { title: "0311 0000482", preview: "Can you send me 5000 today, I will explain later" }]));
    const { w } = watcher(() => "suspicious");
    w.start();
    await settle(w);
    const m = markers();
    expect(m.map((x) => x.getAttribute("data-verdict"))).toEqual(["suspicious", "scam"]);
    expect(m[0].getAttribute("aria-label")).toContain("Check before you reply — open to see why");
    w.stop();
  });

  it("Urdu: Urdu strings, dir=rtl, the Urdu stamp", async () => {
    load(VARIANTS.paneGrid([{ title: NUMBER, preview: SCAM, badgeLabel: "1 نہ پڑھا گیا پیغام" }]));
    const { w } = watcher();
    w.setLang("ur");
    w.start();
    await settle(w);
    const host = markers()[0];
    expect(host.getAttribute("dir")).toBe("rtl");
    expect(host.getAttribute("lang")).toBe("ur");
    expect(host.getAttribute("aria-label")).toContain("فراڈ لگتا ہے");
    w.setLang("en");
    expect(host.getAttribute("dir")).toBe("ltr");
    w.stop();
  });

  it("the same preview is checked once (one-way hash), even after a re-render; a new preview is checked again", async () => {
    load(VARIANTS.paneGrid([{ title: NUMBER, preview: SCAM }]));
    const { w, check, onAlert } = watcher();
    w.start();
    await settle(w);
    // WhatsApp re-renders the whole list: same chat, same preview.
    load(VARIANTS.paneGrid([{ title: NUMBER, preview: SCAM, badge: "1" }]));
    await settle(w);
    expect(check).toHaveBeenCalledTimes(1);
    expect(markers()).toHaveLength(1); // put back without a second check
    expect(onAlert).toHaveBeenCalledTimes(1);
    // A new message arrives in that chat: the preview changes and turns ordinary.
    const preview = previewElement(findChatList(document)!.rows[0])!;
    preview.setAttribute("title", "ok see you at 5");
    preview.textContent = "ok see you at 5";
    await settle(w);
    expect(check).toHaveBeenCalledTimes(2);
    expect(markers()).toHaveLength(0);
    w.stop();
  });

  it("the marker goes once the row has no unread badge (the chat was opened)", async () => {
    load(VARIANTS.paneGrid([{ title: NUMBER, preview: SCAM }]));
    const { w, diags } = watcher();
    w.start();
    await settle(w);
    expect(markers()).toHaveLength(1);
    document.querySelector('[aria-label="1 unread message"]')!.remove();
    await settle(w);
    expect(markers()).toHaveLength(0);
    expect(diags.at(-1)).toEqual({ found: true, rows: 1, marked: 0 });
    w.stop();
  });

  it("the open chat's row is never marked", async () => {
    load(VARIANTS.paneGrid([{ title: NUMBER, preview: SCAM, selected: true }]));
    const { w, check } = watcher();
    w.start();
    await settle(w);
    expect(check).not.toHaveBeenCalled();
    expect(markers()).toHaveLength(0);
    w.stop();
  });

  it("the service worker failing: in-page rules still mark a clear scam; a site switched off marks nothing", async () => {
    load(VARIANTS.paneGrid([{ title: NUMBER, preview: SCAM }]));
    expect(rulesVerdict(SCAM)).toBe("scam");
    const failing = new ChatListWatcher({ doc: document, check: async () => { throw new Error("Extension context invalidated"); }, debounceMs: 1 });
    failing.start();
    await settle(failing);
    expect(markers()).toHaveLength(1);
    failing.stop();
    const off = new ChatListWatcher({ doc: document, check: async () => ({ ok: false, error: "site_disabled" }), debounceMs: 1 });
    off.start();
    await settle(off);
    expect(markers()).toHaveLength(0);
    off.stop();
  });

  it("NO MATCH: a page with no recognisable list does nothing, says 'not recognised' and warns once", async () => {
    const html = `<div id="app"><div id="side"><div class="x1"><div class="x2"><span>Ammi</span><span>${SCAM}</span><span>2</span></div></div></div><div id="main"></div></div>`;
    load(html);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { w, check, diags } = watcher();
    w.start();
    await settle(w);
    document.querySelector(".x2")!.appendChild(document.createElement("i")); // more mutations
    await settle(w);
    expect(check).not.toHaveBeenCalled();
    expect(document.body.innerHTML).toBe(html.replace("<span>2</span></div>", "<span>2</span><i></i></div>"));
    expect(diags).toEqual([{ found: false, rows: 0, marked: 0 }]);
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("chat list not recognised"))).toHaveLength(1);
    w.stop();
  });

  it("before WhatsApp has loaded (login screen), nothing is reported until the grace time", async () => {
    load(`<div id="app"><div class="landing">Scan the code</div></div>`);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let now = 1000;
    const { w, diags } = watcher(undefined, { now: () => now, graceMs: 10_000 });
    w.start();
    await settle(w);
    expect(diags).toEqual([]);
    now += 10_001;
    document.querySelector(".landing")!.textContent = "still loading";
    await settle(w);
    expect(diags).toEqual([{ found: false, rows: 0, marked: 0 }]);
    w.stop();
  });

  it("a crash inside the watcher is caught: the page and other observers keep working", async () => {
    load(VARIANTS.paneGrid([{ title: NUMBER, preview: SCAM }]));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const w = new ChatListWatcher({ doc: document, check: async () => ({ ok: true, verdict: "scam", source: "rules" }), onDiag: () => { throw new Error("boom"); }, debounceMs: 1 });
    // Break a DOM API the watcher uses mid-flight.
    const spy = vi.spyOn(crypto.subtle, "digest").mockRejectedValueOnce(new Error("no crypto"));
    w.start();
    await settle(w);
    expect(spy).toHaveBeenCalled();
    await expect(w.flush()).resolves.toBeUndefined();
    w.stop();
  });
});

// ---------- service worker + offscreen ----------

const memKV = (): KV & { data: Record<string, unknown> } => {
  const data: Record<string, unknown> = {};
  return { data, get: async (k) => (k in data ? { [k]: data[k] } : {}), set: async (items) => void Object.assign(data, items) };
};

describe("preview-check through the service worker and offscreen document", () => {
  it("parseRequest: preview-check and list-diag carry only what they need", () => {
    expect(parseRequest({ type: "preview-check", text: SCAM, site: "whatsapp", sender: NUMBER })).toEqual({ type: "preview-check", text: SCAM, site: "whatsapp" });
    expect(parseRequest({ type: "preview-check", text: " ", site: "whatsapp" })).toBeNull();
    expect(parseRequest({ type: "preview-check", text: SCAM, site: "gmail" })).toBeNull();
    expect(parseRequest({ type: "preview-check", text: "x".repeat(4001), site: "whatsapp" })).toBeNull();
    expect(parseRequest({ type: "list-diag", site: "whatsapp", found: true, rows: 12.7, marked: -3, text: SCAM })).toEqual({ type: "list-diag", site: "whatsapp", found: true, rows: 12, marked: 0 });
    expect(allowed("preview-check", "content")).toBe(true);
    expect(allowed("list-diag", "content")).toBe(true);
  });

  function swDeps(off: (req: { type: string; text?: string }) => unknown, sites = { whatsapp: true, gmail: true }) {
    const session = memKV();
    const local = memKV();
    const deps: HandlerDeps = {
      toOffscreen: (async (req: { type: string }) => off(req)) as HandlerDeps["toOffscreen"],
      closeOffscreen: async () => undefined, stats: new StatsStore(local), sites: async () => sites, settings: async () => ({}),
      downloadProgress: async () => undefined, local, session, now: () => 5000,
    };
    return { deps, session, local };
  }

  it("SW: passes the preview to the offscreen document, returns only verdict + source, never counts it", async () => {
    const seen: unknown[] = [];
    const { deps, local } = swDeps((req) => (seen.push(req), { ok: true, verdict: "scam", source: "on-device" }));
    const res = await handleRequest({ type: "preview-check", text: SCAM, site: "whatsapp" }, deps);
    expect(res).toEqual({ ok: true, verdict: "scam", source: "on-device" });
    expect(seen).toEqual([{ target: "offscreen", type: "offscreen:preview-check", text: SCAM }]);
    expect(local.data).toEqual({}); // no stats, nothing stored
  });

  it("SW: WhatsApp switched off = no check; a 'cloud' source is refused", async () => {
    const off = swDeps(() => ({ ok: true, verdict: "scam", source: "on-device" }), { whatsapp: false, gmail: true });
    expect(await handleRequest({ type: "preview-check", text: SCAM, site: "whatsapp" }, off.deps)).toEqual({ ok: false, error: "site_disabled" });
    const cloud = swDeps(() => ({ ok: true, verdict: "scam", source: "cloud" }));
    expect(await handleRequest({ type: "preview-check", text: SCAM, site: "whatsapp" }, cloud.deps)).toEqual({ ok: false, error: "model" });
  });

  it("SW: list-diag is stored as counts only; the popup line reads it (en + ur)", async () => {
    const { deps, session } = swDeps(() => ({}));
    await handleRequest({ type: "list-diag", site: "whatsapp", found: true, rows: 12, marked: 1 }, deps);
    const d = listDiagStored(session.data[LIST_DIAG_KEY]);
    expect(d).toEqual({ found: true, rows: 12, marked: 1, at: 5000 });
    expect(listDiagLine(d, "en")).toBe("WhatsApp Web: chat list found · 12 rows · 1 marked");
    expect(listDiagLine({ ...d!, found: false }, "en")).toBe("WhatsApp Web: chat list not recognised");
    expect(listDiagLine({ ...d!, found: false }, "ur")).toBe("WhatsApp Web: چیٹ لسٹ پہچانی نہیں گئی");
    expect(listDiagLine(d, "ur")).toContain("چیٹ لسٹ مل گئی");
    expect(listDiagLine(null, "en")).toBeNull();
  });

  const nanoVerdict = (verdict: Verdict) => JSON.stringify({ verdict, confidence: 0.9, category: verdict === "safe" ? "none" : "other", redFlags: [], advice: "x", names: [], language: "en" });
  function offscreen(nano: "available" | "unavailable" | "failing", answer: Verdict = "suspicious") {
    const calls = { onDevice: 0, hybrid: 0, cloud: 0, prompts: [] as string[] };
    const adapters: ModelAdapters = {
      isOnDeviceAvailable: async () => nano !== "unavailable",
      runOnDevice: async (p) => {
        calls.onDevice++;
        calls.prompts.push(p);
        if (nano === "failing") throw new Error("Nano crashed");
        return { text: nanoVerdict(answer) };
      },
      runHybrid: async () => (calls.hybrid++, { text: nanoVerdict("scam"), ranOnDevice: false }),
      runCloud: async () => (calls.cloud++, { text: nanoVerdict("scam") }),
    };
    const h = createOffscreenHandler({ adapters, modelStatus: async () => "available", cloudStatus: async () => ({ auth: true, appCheck: true }), config: () => ({ cloudEscalationEnabled: true, escalationThreshold: 0.99 }) });
    return { h, calls };
  }
  // Ambiguous for the rules (needs the model), not a scam on rules alone.
  const AMBIGUOUS = "Bhai urgent hai, 5000 bhej do abhi, baad mein bataunga";

  it("offscreen: NEVER the hybrid or cloud adapters, with Nano available, unavailable or failing", async () => {
    for (const nano of ["available", "unavailable", "failing"] as const) {
      const { h, calls } = offscreen(nano);
      for (const text of [SCAM, AMBIGUOUS, ORDINARY, "Aap ka account band ho jayega, PIN bhejein 0345 0000611"]) {
        const res = await h.handle({ target: "offscreen", type: "offscreen:preview-check", text });
        expect(res.ok, `${nano}: ${text}`).toBe(true);
        if (res.ok) expect(["rules", "on-device"]).toContain(res.source);
      }
      expect(calls.hybrid, nano).toBe(0);
      expect(calls.cloud, nano).toBe(0);
      expect(h._memorySize()).toBe(0); // nothing remembered for "Why is this a scam?"
    }
  });

  it("offscreen: a clear rules scam needs no Nano call; an ambiguous preview asks Nano (on-device) when it is free", async () => {
    const { h, calls } = offscreen("available", "suspicious");
    expect(await h.handle({ target: "offscreen", type: "offscreen:preview-check", text: SCAM })).toEqual({ ok: true, verdict: "scam", source: "rules" });
    expect(calls.onDevice).toBe(0);
    expect(await h.handle({ target: "offscreen", type: "offscreen:preview-check", text: ORDINARY })).toEqual({ ok: true, verdict: "safe", source: "rules" });
    expect(calls.onDevice).toBe(0);
    const amb = await h.handle({ target: "offscreen", type: "offscreen:preview-check", text: AMBIGUOUS });
    expect(calls.onDevice).toBe(1);
    expect(amb).toEqual({ ok: true, verdict: "suspicious", source: "on-device" });
    expect(calls.prompts[0]).toContain(AMBIGUOUS);
  });
});
