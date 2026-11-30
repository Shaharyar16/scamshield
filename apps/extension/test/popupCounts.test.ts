// Popup P2 fixes: the WhatsApp diagnostic lines only while a WhatsApp tab is open, and honest daily counts
// (each message once; chat-list previews never counted).

import { describe, expect, it } from "vitest";
import type { CheckResult } from "@scamshield/core";
import { handleRequest, type HandlerDeps } from "../src/background/handler.ts";
import { clearDiagForTab, DIAG_KEY, isWaTabUrl, LIST_DIAG_KEY, listDiagStored, siteDiagFrom, waTabOpen } from "../src/background/alerts.ts";
import type { OffscreenRequest } from "../src/lib/messages.ts";
import { countCheck, countLate, emptyStats, StatsStore, STATS_KEY, type DailyStats, type KV } from "../src/lib/stats.ts";

const TEXT = "Your wallet account is blocked. Send the code to 0311 0000482 now.";

function memKV(): KV & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = {};
  return {
    data,
    get: async (k) => (k in data ? { [k]: structuredClone(data[k]) } : {}),
    set: async (items) => void Object.assign(data, structuredClone(items)),
  };
}

/** chrome.storage.session-like: get takes a list of keys. */
function memSession() {
  const data: Record<string, unknown> = {};
  return {
    data,
    get: async (k: string | string[]) => Object.fromEntries((Array.isArray(k) ? k : [k]).filter((x) => x in data).map((x) => [x, data[x]])),
    set: async (items: Record<string, unknown>) => void Object.assign(data, items),
  };
}

const result = (verdict: CheckResult["verdict"], source: CheckResult["source"]): CheckResult => ({
  verdict, source, confidence: 0.9, category: verdict === "safe" ? "none" : "fake_prize", redFlags: [], advice: "x",
  language: "en", latencyMs: 1, signals: [], stage: 1,
});

function deps(answer: (m: OffscreenRequest) => unknown) {
  const kv = memKV();
  const session = memSession();
  const d = {
    toOffscreen: async (m: OffscreenRequest) => answer(m),
    closeOffscreen: async () => undefined,
    stats: new StatsStore(kv, () => "2026-11-30"),
    sites: async () => ({ whatsapp: true, gmail: true }),
    settings: async () => ({}),
    downloadProgress: async () => undefined,
    local: memKV(),
    session: { get: (k: string) => session.get(k), set: session.set },
    now: () => 1_000,
  } as unknown as HandlerDeps;
  const stats = () => kv.data[STATS_KEY] as DailyStats;
  return { d, stats, session };
}

describe("popup counts: each message once a day", () => {
  it("a repeat check of the same message (reload, chat reopened) does not count again", async () => {
    const { d, stats } = deps(() => ({ ok: true, result: result("scam", "on-device") }));
    await handleRequest({ type: "check", id: "a1", text: TEXT, site: "whatsapp" }, d);
    await handleRequest({ type: "check", id: "a1", text: TEXT, site: "whatsapp" }, d);
    await handleRequest({ type: "check", id: "b2", text: TEXT, site: "whatsapp" }, d);
    const s = stats();
    expect([s.checkedToday, s.scamsToday, s.onDevice, s.rules, s.cloud]).toEqual([2, 2, 2, 0, 0]);
    expect(s.rules + s.onDevice + s.cloud).toBe(s.checkedToday);
    expect(s.counted).toEqual(["a1", "b2"]);
  });

  it("chat-list previews are never counted; opening that chat counts the message once", async () => {
    const { d, stats } = deps((m) =>
      m.type === "offscreen:preview-check" ? { ok: true, verdict: "scam", source: "on-device" } : { ok: true, result: result("scam", "on-device") },
    );
    await handleRequest({ type: "preview-check", text: TEXT, site: "whatsapp" }, d);
    await handleRequest({ type: "preview-check", text: TEXT, site: "whatsapp" }, d);
    expect(stats()).toBeUndefined();
    await handleRequest({ type: "check", id: "a1", text: TEXT, site: "whatsapp" }, d);
    expect([stats().checkedToday, stats().scamsToday]).toEqual([1, 1]);
  });

  it("a late Gemini Nano answer moves only a message that was counted as waiting for it", async () => {
    let s = emptyStats("d");
    s = countCheck(s, "a1", result("scam", "rules"), { timedOut: true, late: true });
    s = countCheck(s, "a1", result("scam", "rules"), { timedOut: true, late: true }); // repeat: nothing
    expect([s.checkedToday, s.rules, s.busy, s.lateIds]).toEqual([1, 1, 1, ["a1"]]);
    s = countLate(s, "a1", { verdict: "scam", source: "rules" }, { verdict: "suspicious", source: "on-device" });
    expect([s.checkedToday, s.rules, s.onDevice, s.busy, s.scamsToday, s.suspiciousToday, s.lateIds]).toEqual([1, 0, 1, 0, 0, 1, []]);
    // A second late answer (or one for a message never counted as waiting) changes nothing.
    expect(countLate(s, "a1", { verdict: "suspicious", source: "on-device" }, { verdict: "scam", source: "on-device" })).toBe(s);
    expect(countLate(s, "zz", { verdict: "scam", source: "rules" }, { verdict: "scam", source: "on-device" })).toBe(s);
  });

  it("keeps the counted list bounded and holds ids only", () => {
    let s = emptyStats("d");
    for (let i = 0; i < 1100; i++) s = countCheck(s, `id${i}`, result("safe", "rules"));
    expect(s.checkedToday).toBe(1100);
    expect(s.counted).toHaveLength(1000);
    expect(JSON.stringify(s)).not.toContain("0311");
  });
});

describe("popup diagnostic lines: only while a WhatsApp tab is open", () => {
  it("records the reporting tab", async () => {
    const { d, session } = deps(() => ({ ok: true }));
    await handleRequest({ type: "site-diag", site: "whatsapp", chat: true, incoming: 3, lastCheck: null }, d, { tab: { id: 7 } });
    await handleRequest({ type: "list-diag", site: "whatsapp", found: true, rows: 12, marked: 1 }, d, { tab: { id: 7 } });
    expect(siteDiagFrom(session.data[DIAG_KEY])).toEqual({ chat: true, incoming: 3, lastCheck: null, at: 1_000, tabId: 7 });
    expect(listDiagStored(session.data[LIST_DIAG_KEY])).toEqual({ found: true, rows: 12, marked: 1, at: 1_000, tabId: 7 });
  });

  it("clears the lines when that tab closes or leaves WhatsApp, not for other tabs or WhatsApp navigation", async () => {
    const s = memSession();
    const fill = () => Object.assign(s.data, {
      [DIAG_KEY]: { chat: true, incoming: 3, lastCheck: null, at: 1, tabId: 7 },
      [LIST_DIAG_KEY]: { found: true, rows: 12, marked: 0, at: 1, tabId: 7 },
    });
    fill();
    expect(await clearDiagForTab(s, 8)).toBe(false); // another tab closed
    expect(await clearDiagForTab(s, 7, "https://web.whatsapp.com/#chat")).toBe(false); // still WhatsApp
    expect(siteDiagFrom(s.data[DIAG_KEY])).not.toBeNull();
    expect(await clearDiagForTab(s, 7)).toBe(true); // closed
    expect(siteDiagFrom(s.data[DIAG_KEY])).toBeNull();
    expect(listDiagStored(s.data[LIST_DIAG_KEY])).toBeNull();
    fill();
    expect(await clearDiagForTab(s, 7, "https://example.com/")).toBe(true); // navigated away
    expect(siteDiagFrom(s.data[DIAG_KEY])).toBeNull();
  });

  it("an open WhatsApp tab is checked by URL, not by the query filter alone", async () => {
    expect(isWaTabUrl("https://web.whatsapp.com/")).toBe(true);
    expect(isWaTabUrl("https://scamshield-drgth.web.app/try/chat.html?x=1")).toBe(true);
    expect(isWaTabUrl("https://mail.google.com/mail/u/0/")).toBe(false);
    expect(isWaTabUrl(undefined)).toBe(false);
    let asked: unknown;
    expect(await waTabOpen(async (q) => ((asked = q), [{ url: "https://web.whatsapp.com/" }]))).toBe(true);
    expect(asked).toEqual({ url: ["https://web.whatsapp.com/*", "https://scamshield-drgth.web.app/try/chat.html*"] });
    // Chrome ignores the filter for URLs we can't see and hides their url: those don't count.
    expect(await waTabOpen(async () => [{}, { url: undefined }])).toBe(false);
    expect(await waTabOpen(async () => [])).toBe(false);
    expect(await waTabOpen(async () => { throw new Error("no"); })).toBe(false);
  });
});
