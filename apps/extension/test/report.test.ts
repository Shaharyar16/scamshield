// Report flow from the extension (report-flow.md): offscreen draft + Firestore fields, SW gates and duplicate
// guard, card copy, and the controller flow. Fakes only: the real write is verified manually (see spec Status).
// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { REPORT_DOC_KEYS, type CheckResult, type ModelAdapters, type ReportFields } from "@scamshield/core";
import { handleRequest, REPORTED_KEY, RC_KEY, allowed, type HandlerDeps } from "../src/background/handler.ts";
import { cardMarkup, reportPanel, WarningCard, type CardView, type ReportState } from "../src/content/card.ts";
import { runReportAction } from "../src/content/reportFlow.ts";
import type { OffscreenRequest, ReportPreview, ReportPreviewResponse, ReportSubmitResponse } from "../src/lib/messages.ts";
import { SETTINGS_KEY, StatsStore, type KV } from "../src/lib/stats.ts";
import { createOffscreenHandler, reportHash } from "../src/offscreen/handler.ts";
import type { ReportWriter } from "../src/offscreen/reports.ts";

const S04 = "Ammi, it's me Bilal. My phone fell in water, this is my new number 0321 0000917. I'm at the hospital, please send Rs 35,000 to 0110 0000 4455 urgently. Don't call, I can't talk right now.";
const PII = ["Bilal", "0321 0000917", "0110 0000 4455"];
const SAFE = "ok see you at 5";

const nanoSays = (names: string[]): ModelAdapters => ({
  isOnDeviceAvailable: async () => true,
  runOnDevice: async () => ({ text: JSON.stringify({ verdict: "scam", confidence: 0.95, category: "family_emergency", redFlags: [], advice: "Call him on his old number.", names, language: "en" }) }),
  runHybrid: async () => { throw new Error("never"); },
  runCloud: async () => { throw new Error("never"); },
});

function offscreen(writes: ReportFields[], opts: { online?: () => boolean; write?: ReportWriter["write"] } = {}) {
  const reports: ReportWriter = { write: opts.write ?? (async (f) => { writes.push(f); return { ok: true }; }) };
  return createOffscreenHandler({
    adapters: nanoSays(["Bilal"]), modelStatus: async () => "available", cloudStatus: async () => ({ auth: true, appCheck: true }),
    reports, online: opts.online ?? (() => true), config: () => ({ cloudEscalationEnabled: false }),
  });
}

const squash = (s: string) => s.replace(/[\s-]/g, "").toLowerCase();

describe("offscreen report draft and write", () => {
  it("s04: masked preview with no PII; one write with exactly the rule keys; duplicate writes nothing", async () => {
    const writes: ReportFields[] = [];
    const h = offscreen(writes);
    await h.handle({ target: "offscreen", type: "offscreen:check", id: "whatsapp:1", text: S04, site: "whatsapp" });
    const p = await h.handle({ target: "offscreen", type: "offscreen:report-preview", id: "whatsapp:1" });
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    for (const v of PII) expect(squash(p.maskedText)).not.toContain(squash(v));
    expect(p).toMatchObject({ hasLongNumber: false, category: "family_emergency", language: "en", site: "whatsapp" });
    expect(Object.keys(p).sort()).toEqual(["category", "hasLongNumber", "language", "maskedText", "ok", "site", "truncated"]); // no names, no map

    const sent = await h.handle({ target: "offscreen", type: "offscreen:report-submit", id: "whatsapp:1", reported: [] });
    expect(sent).toMatchObject({ ok: true, already: false });
    expect(writes).toHaveLength(1);
    expect(writes[0]).toEqual({ category: "family_emergency", maskedText: p.maskedText, site: "whatsapp", language: "en" });
    // The writer adds exactly uid + createdAt: together they are the six keys the rules allow.
    expect([...Object.keys(writes[0]!), "uid", "createdAt"].sort()).toEqual([...REPORT_DOC_KEYS].sort());

    const hash = sent.ok ? (sent as { hash: string }).hash : "";
    expect(hash).toBe(await reportHash(p.maskedText));
    const again = await h.handle({ target: "offscreen", type: "offscreen:report-submit", id: "whatsapp:1", reported: [hash] });
    expect(again).toMatchObject({ ok: true, already: true });
    expect(writes).toHaveLength(1);
  });

  it("'Anything else to hide?' masks the word in the preview right away", async () => {
    const h = offscreen([]);
    await h.handle({ target: "offscreen", type: "offscreen:check", id: "m", text: S04, site: "gmail" });
    const p = await h.handle({ target: "offscreen", type: "offscreen:report-preview", id: "m", word: "Ammi" });
    expect(p.ok && p.maskedText).not.toContain("Ammi");
    expect(p.ok && p.maskedText).toMatch(/\[PERSON_\d\]/);
    expect(p.ok && p.site).toBe("gmail");
    // Remembered for the next preview and for submit.
    const again = await h.handle({ target: "offscreen", type: "offscreen:report-preview", id: "m" });
    expect(again.ok && again.maskedText).not.toContain("Ammi");
  });

  it("offline writes nothing; unknown or safe messages can't be reported", async () => {
    const writes: ReportFields[] = [];
    const h = offscreen(writes);
    const off = offscreen(writes, { online: () => false });
    await off.handle({ target: "offscreen", type: "offscreen:check", id: "y", text: S04, site: "whatsapp" });
    expect(await off.handle({ target: "offscreen", type: "offscreen:report-submit", id: "y", reported: [] })).toEqual({ ok: false, error: "offline" });
    expect(await h.handle({ target: "offscreen", type: "offscreen:report-preview", id: "nope" })).toEqual({ ok: false, error: "unknown_message" });
    await h.handle({ target: "offscreen", type: "offscreen:check", id: "s", text: SAFE, site: "whatsapp" });
    expect(await h.handle({ target: "offscreen", type: "offscreen:report-preview", id: "s" })).toEqual({ ok: false, error: "unknown_message" });
    expect(writes).toHaveLength(0);
  });

  it("writer errors come back as their codes and are not remembered as shared", async () => {
    const h = offscreen([], { write: async () => ({ ok: false, error: "permission-denied" }) });
    await h.handle({ target: "offscreen", type: "offscreen:check", id: "z", text: S04, site: "whatsapp" });
    expect(await h.handle({ target: "offscreen", type: "offscreen:report-submit", id: "z", reported: [] })).toEqual({ ok: false, error: "permission-denied" });
  });
});

function memKV(init: Record<string, unknown> = {}): KV & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = structuredClone(init);
  return { data, get: async (k) => (k in data ? { [k]: structuredClone(data[k]) } : {}), set: async (items) => void Object.assign(data, structuredClone(items)) };
}

function sw(local: ReturnType<typeof memKV>, off: (r: OffscreenRequest) => unknown): HandlerDeps {
  return {
    toOffscreen: (async (r: OffscreenRequest) => off(r)) as HandlerDeps["toOffscreen"],
    closeOffscreen: async () => undefined, stats: new StatsStore(memKV()),
    sites: async () => ({ whatsapp: true, gmail: true }), settings: async () => ({}), downloadProgress: async () => undefined, local,
  };
}

describe("service worker report routes", () => {
  it("content scripts may preview, hide and submit", () => {
    for (const t of ["report:preview", "report:hide", "report:submit"] as const) expect(allowed(t, "content")).toBe(true);
  });

  it("sharing off or community off: nothing reaches the offscreen document", async () => {
    const off = vi.fn();
    const a = sw(memKV({ [SETTINGS_KEY]: { shareReports: false } }), off);
    expect(await handleRequest({ type: "report:preview", id: "m" }, a)).toEqual({ ok: false, error: "sharing_off" });
    const b = sw(memKV({ [RC_KEY]: { values: { communityEnabled: false } } }), off);
    expect(await handleRequest({ type: "report:submit", id: "m" }, b)).toEqual({ ok: false, error: "community_off" });
    expect(off).not.toHaveBeenCalled();
  });

  it("remembers the hash after a write and passes it on next time (max 200)", async () => {
    const local = memKV({ [REPORTED_KEY]: Array.from({ length: 200 }, (_, i) => `h${i}`) });
    const seen: string[][] = [];
    const deps = sw(local, (r) => {
      if (r.type !== "offscreen:report-submit") throw new Error(r.type);
      seen.push(r.reported);
      return r.reported.includes("abc") ? { ok: true, already: true, hash: "abc" } : { ok: true, already: false, hash: "abc" };
    });
    expect(await handleRequest({ type: "report:submit", id: "m" }, deps)).toEqual({ ok: true, already: false });
    expect(await handleRequest({ type: "report:submit", id: "m" }, deps)).toEqual({ ok: true, already: true });
    const stored = local.data[REPORTED_KEY] as string[];
    expect(stored).toHaveLength(200);
    expect(stored.at(-1)).toBe("abc");
    expect(seen[1]).toContain("abc");
  });
});

const result = (verdict: CheckResult["verdict"] = "scam"): CheckResult => ({
  verdict, confidence: 0.95, category: "family_emergency", redFlags: [], advice: "Call him on his old number.", language: "en", source: "on-device", latencyMs: 800, signals: [], stage: 1,
});
const preview = (over: Partial<ReportPreview> = {}): ReportPreview => ({
  maskedText: "[PERSON_1] here, send Rs 35,000 to [ACCOUNT_1]. See [link: bisp-inaam.site/…]", truncated: false, hasLongNumber: false,
  category: "family_emergency", language: "roman_urdu", site: "whatsapp", ...over,
});

describe("report panel copy", () => {
  it("preview: title, caption, chips with screen-reader labels, rows, hide field, privacy line, buttons", () => {
    const html = reportPanel({ status: "preview", preview: preview(), online: true });
    for (const t of ["Check what will be shared", "This is all that will be shared", "Blue boxes hide names, numbers and accounts. Links keep only the website name.",
      "Kind of scam:", "Family emergency", "Where you got it:", "WhatsApp", "Language:", "Roman Urdu", "Anything else to hide?", "Type a name or word", "Hide it",
      "Your name, number and account are never included. Nobody can see who reported it.", "Share this report", "Don’t share"]) expect(html).toContain(t);
    expect(html).toContain('aria-label="Person 1, hidden name"');
    expect(html).toContain(">Link: bisp-inaam.site<");
    expect(html).not.toMatch(/Share this report<\/button>[^]*disabled/);
  });

  it("long number, offline, sending, errors, truncated, success, already shared, sharing off, refused", () => {
    const long = reportPanel({ status: "preview", preview: preview({ hasLongNumber: true }), online: true });
    expect(long).toContain("This still has a long number in it. Type it into “Anything else to hide?” first.");
    expect(long).toMatch(/data-action="report-send" disabled/);
    const off = reportPanel({ status: "preview", preview: preview(), online: false });
    expect(off).toContain("You’re offline. Connect to the internet to share this report.");
    expect(off).toMatch(/data-action="report-send" disabled/);
    expect(reportPanel({ status: "preview", preview: preview(), online: true, sending: true })).toContain('aria-busy="true">Sharing…');
    expect(reportPanel({ status: "preview", preview: preview(), online: true, error: "permission-denied" })).toContain("may still contain private details");
    expect(reportPanel({ status: "preview", preview: preview(), online: true, error: "unauthenticated" })).toContain("We couldn’t connect to ScamShield right now. Try again in a minute.");
    expect(reportPanel({ status: "preview", preview: preview({ truncated: true }), online: true })).toContain("Long messages are shortened to the first part.");
    expect(reportPanel({ status: "done", already: false })).toContain("Thank you. Your report is shared.");
    expect(reportPanel({ status: "done", already: false })).toContain("It will appear on Scams this week with the details hidden.");
    expect(reportPanel({ status: "done", already: true })).toContain("You’ve already shared this one. Thank you.");
    expect(reportPanel({ status: "off" })).toContain("Sharing reports is turned off.");
    expect(reportPanel({ status: "refused" })).toContain("Nothing has been shared.");
  });

  it("community off hides every report button", () => {
    const v: CardView = { kind: "verdict", result: result(), linksOff: false, expanded: true, opinion: { status: "idle" }, askBeforeCloud: false, cloudEnabled: true, reportable: false };
    const html = cardMarkup(v);
    expect(html).not.toContain('data-action="report"');
    expect(html).toContain("Report the number to PTA."); // advice stays
    expect(cardMarkup({ ...v, reportable: true })).toContain("Share a masked copy with ScamShield");
  });
});

describe("controller report flow", () => {
  function harness(deps: { preview?: ReportPreviewResponse; hide?: ReportPreviewResponse; submit?: ReportSubmitResponse; online?: boolean }) {
    let view: Extract<CardView, { kind: "verdict" }> = { kind: "verdict", result: result(), linksOff: true, expanded: false, opinion: { status: "idle" }, askBeforeCloud: false, cloudEnabled: true };
    const calls: string[] = [];
    const ctx = { id: "whatsapp:1", view: () => view, show: (v: CardView) => { if (v.kind === "verdict") view = v; } };
    const d = {
      reportPreview: async () => { calls.push("preview"); return deps.preview ?? { ok: true as const, ...preview() }; },
      reportHide: async (_id: string, w: string) => { calls.push(`hide:${w}`); return deps.hide ?? { ok: true as const, ...preview({ maskedText: "[PERSON_1] [PERSON_2]" }) }; },
      reportSubmit: async () => { calls.push("submit"); return deps.submit ?? { ok: true as const, already: false }; },
      online: () => deps.online ?? true,
    };
    const run = (a: Parameters<typeof runReportAction>[0], data?: string) => runReportAction(a, data, ctx, d);
    const report = () => view.report as ReportState;
    return { run, report, calls, view: () => view };
  }

  it("Report → preview → Hide it → Share → thank you", async () => {
    const t = harness({});
    await t.run("report");
    expect(t.report().status).toBe("preview");
    await t.run("report-hide", " Ammi ");
    expect(t.calls).toContain("hide:Ammi");
    await t.run("report-send");
    expect(t.report()).toEqual({ status: "done", already: false });
    expect(t.calls.filter((c) => c === "submit")).toHaveLength(1);
  });

  it("offline: confirm does nothing; sharing off shows its state; community off hides the button", async () => {
    const off = harness({ online: false });
    await off.run("report");
    await off.run("report-send");
    expect(off.calls).not.toContain("submit");
    expect(off.report()).toMatchObject({ status: "preview", error: "offline" });
    const s = harness({ preview: { ok: false, error: "sharing_off" } });
    await s.run("report");
    expect(s.report().status).toBe("off");
    const c = harness({ preview: { ok: false, error: "community_off" } });
    await c.run("report");
    expect(c.view().reportable).toBe(false);
  });

  it("long number from the server keeps the preview and disables sharing; Don't share closes", async () => {
    const t = harness({ submit: { ok: false, error: "has_long_number" } });
    await t.run("report");
    await t.run("report-send");
    expect(t.report()).toMatchObject({ status: "preview", preview: { hasLongNumber: true } });
    await t.run("report-send");
    expect(t.calls.filter((c) => c === "submit")).toHaveLength(1);
    await t.run("report-cancel");
    expect(t.report().status).toBe("closed");
  });

  it("the card's hide field sends the typed word, and typing doesn't reach the page", () => {
    const actions: [string, string | undefined][] = [];
    const card = new WarningCard(document, "whatsapp:1", (a, d) => actions.push([a, d]));
    document.body.append(card.host);
    card.render({ kind: "verdict", result: result(), linksOff: false, expanded: false, opinion: { status: "idle" }, askBeforeCloud: false, cloudEnabled: true, report: { status: "preview", preview: preview(), online: true } });
    const input = card._shadow.querySelector<HTMLInputElement>("#ss-hide")!;
    input.value = "Ammi";
    const pageKeys = vi.fn();
    document.addEventListener("keydown", pageKeys);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "r", bubbles: true, composed: true }));
    expect(pageKeys).not.toHaveBeenCalled();
    card._shadow.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    expect(actions).toContainEqual(["report-hide", "Ammi"]);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
    expect(actions.at(-1)).toEqual(["report-cancel", undefined]);
    document.removeEventListener("keydown", pageKeys);
    card.host.remove();
  });
});
