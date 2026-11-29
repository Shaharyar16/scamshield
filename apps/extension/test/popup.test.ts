import { describe, expect, it } from "vitest";
import { formatCount, plural } from "../src/lib/labels.ts";
import type { StatusResponse } from "../src/lib/messages.ts";
import { addResult, emptyStats, shiftToCloud } from "../src/lib/stats.ts";
import { emptyLines, modelFooter, popupState, splitWidths, type PopupInput } from "../src/popup/state.ts";

const ok = (model: "available" | "downloadable" | "downloading" | "unavailable"): StatusResponse => ({
  ok: true, model, cloudEnabled: true, cloud: { auth: true, appCheck: true },
});
const base: PopupInput = { status: ok("available"), stats: { checkedToday: 5 }, sites: { whatsapp: true, gmail: true }, online: true, setupDismissed: false };

describe("popupState", () => {
  it.each<[string, Partial<PopupInput>, string]>([
    ["normal", {}, "normal"],
    ["empty day", { stats: { checkedToday: 0 } }, "empty"],
    ["offline", { online: false }, "offline"],
    ["downloadable", { status: ok("downloadable") }, "setup-downloadable"],
    ["downloading", { status: ok("downloading") }, "setup-downloading"],
    ["setup dismissed", { status: ok("downloading"), setupDismissed: true }, "normal"],
    ["unavailable", { status: ok("unavailable") }, "unavailable"],
    ["all sites off", { sites: { whatsapp: false, gmail: false } }, "paused"],
    ["one site on", { sites: { whatsapp: true, gmail: false } }, "normal"],
    ["error", { status: { ok: false, error: "x" } }, "error"],
    ["error wins over offline", { status: { ok: false, error: "x" }, online: false }, "error"],
    ["offline wins over setup", { status: ok("downloadable"), online: false }, "offline"],
  ])("%s", (_name, over, want) => {
    expect(popupState({ ...base, ...over })).toBe(want);
  });
});

describe("empty state (QA5)", () => {
  it("links to the practice chat in a new tab", () => {
    const html = emptyLines("https://scamshield-drgth.web.app/try/chat.html");
    expect(html).toContain('<a class="link" href="https://scamshield-drgth.web.app/try/chat.html" target="_blank" rel="noopener">Try it on the practice chat</a>');
  });
});

describe("split bar", () => {
  it("matches the design ratio and hides when empty", () => {
    expect(splitWidths({ rules: 150, onDevice: 61, cloud: 3 })).toEqual([28.5, 70.1, 1.4]);
    expect(splitWidths({ rules: 0, onDevice: 0, cloud: 0 })).toBeNull();
    expect(splitWidths({ rules: 0, onDevice: 0, cloud: 2 })).toEqual([0, 0, 100]);
    expect(splitWidths({ rules: 2, onDevice: 0, cloud: 0 })).toEqual([0, 100, 0]);
  });

  it("each message counts once: a second opinion moves it from laptop to cloud", () => {
    let s = emptyStats("d");
    s = addResult(s, { verdict: "scam", source: "on-device" });
    s = addResult(s, { verdict: "safe", source: "rules" });
    s = shiftToCloud(s, "on-device");
    expect(s.rules + s.onDevice + s.cloud).toBe(s.checkedToday);
    expect(splitWidths(s)).toEqual([0, 50, 50]);
  });
});

describe("copy", () => {
  it("plural and big numbers", () => {
    expect(plural(1, "scam caught", "scams caught")).toBe("scam caught");
    expect(plural(3, "scam caught", "scams caught")).toBe("scams caught");
    expect(plural(1, "second opinion", "second opinions")).toBe("second opinion");
    expect(formatCount(1204)).toBe("1,204");
  });

  it("model footer never invents a percentage", () => {
    expect(modelFooter("available")).toBe("Gemini Nano ready");
    expect(modelFooter("downloading")).toBe("Gemini Nano downloading");
    expect(modelFooter("downloading", 0.62)).toBe("Gemini Nano downloading, 62%");
    expect(modelFooter("unavailable")).toBe("Gemini Nano not available");
  });
});
