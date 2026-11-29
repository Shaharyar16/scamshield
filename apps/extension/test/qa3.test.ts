// QA round 3 fixes: Nano budget starts when the model call starts, late answers upgrade the card (P0-01),
// high-risk links stay off and stage-0 underlines stay on "suspicious" (P1-01), honest popup counts (P2-10).
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckResult, ModelAdapters } from "@scamshield/core";
import { handleRequest, type HandlerDeps } from "../src/background/handler.ts";
import { highRiskLinks, isHighRiskLink, withQuickFlags } from "../src/content/verdictLinks.ts";
import { WhatsAppController } from "../src/content/whatsappController.ts";
import type { CheckLateResponse, CheckResponse, OffscreenRequest } from "../src/lib/messages.ts";
import { addBusy, addResult, emptyStats, lateUpgrade, StatsStore, STATS_KEY, type KV } from "../src/lib/stats.ts";
import { createOffscreenHandler } from "../src/offscreen/handler.ts";
import { splitWidths } from "../src/popup/state.ts";
import FIXTURE from "./fixtures/whatsapp-mock.html?raw";

const S02 = "Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai. Inaam lene ke liye apna CNIC number aur abhi bheja gaya 6-digit code reply karein. Aaj 6 baje tak. bisp-inaam.site/claim";
const S05 = "Dear customer, your wallet account will be blocked today. Verify now at wallet-verify-pk.top/update or call 0311 0000482.";
const settle = async (n = 30) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 2));
};
const nano = (verdict: string, extra: Record<string, unknown> = {}) => ({
  text: JSON.stringify({ verdict, confidence: 0.9, category: "fake_prize", redFlags: [], advice: "Don't reply.", names: [], language: "en", ...extra }),
});
const status = { modelStatus: async () => "available" as const, cloudStatus: async () => ({ auth: true, appCheck: true }) };

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe("QA3-P0-01: Gemini Nano budget and late answers (offscreen)", () => {
  it("a late on-device answer is kept and upgrades the result; nothing goes to the cloud", async () => {
    const cloud = vi.fn();
    const answer = deferred<{ text: string }>();
    const adapters: ModelAdapters = {
      isOnDeviceAvailable: async () => true,
      runOnDevice: () => answer.promise,
      runHybrid: async () => { cloud(); throw new Error("never"); },
      runCloud: async () => { cloud(); throw new Error("never"); },
    };
    const h = createOffscreenHandler({ adapters, ...status, onDeviceTimeoutMs: 5 });
    const res = await h.handle({ target: "offscreen", type: "offscreen:check", id: "m1", text: S02, site: "whatsapp" });
    expect(res).toMatchObject({ ok: true, timedOut: true, late: true });
    if (!res.ok) return;
    expect(res.result.source).toBe("rules");
    const late = h.handle({ target: "offscreen", type: "offscreen:check-late", id: "m1" });
    answer.resolve(nano("suspicious", { redFlags: [{ quote: "6-digit code", reason: "Asks for your code." }] }));
    const up = await late;
    expect(up.ok).toBe(true);
    if (!up.ok) return;
    expect(up.result.source).toBe("on-device");
    expect(up.replaced).toEqual({ verdict: "scam", source: "rules" });
    expect(cloud).not.toHaveBeenCalled();
    // Asked again: nothing left to wait for.
    expect(await h.handle({ target: "offscreen", type: "offscreen:check-late", id: "m1" })).toEqual({ ok: false, error: "none" });
  });

  it("one model call at a time: the next check's budget starts when it gets the model, link reads wait their turn", async () => {
    const first = deferred<{ text: string }>();
    const starts: string[] = [];
    let link = 0;
    const adapters: ModelAdapters = {
      isOnDeviceAvailable: async () => true,
      runOnDevice: (p) => {
        if (!p.includes("qurandazi") && !p.includes("wallet-verify-pk")) {
          link++;
          return Promise.resolve({ text: JSON.stringify({ risk: "high", reason: "x" }) });
        }
        starts.push(p.includes("qurandazi") ? "prize" : "wallet");
        return p.includes("qurandazi") ? first.promise : Promise.resolve(nano("scam"));
      },
      runHybrid: async () => { throw new Error("never"); },
      runCloud: async () => { throw new Error("never"); },
    };
    const h = createOffscreenHandler({ adapters, ...status, onDeviceTimeoutMs: 20 });
    const a = h.handle({ target: "offscreen", type: "offscreen:check", id: "a", text: S02, site: "whatsapp" });
    await settle(2);
    const b = h.handle({ target: "offscreen", type: "offscreen:check", id: "b", text: S05, site: "whatsapp" });
    expect(await h.handle({ target: "offscreen", type: "offscreen:link-model", domain: "bisp-inaam.site", reasons: [] })).toEqual({ ok: false, error: "unavailable" });
    expect(link).toBe(0);
    const ra = await a;
    expect(ra).toMatchObject({ ok: true, timedOut: true, late: true });
    await settle(20); // far past b's 20 ms budget, but b hasn't started: Nano is still busy with a
    expect(starts).toEqual(["prize"]);
    first.resolve(nano("scam"));
    const rb = await b;
    expect(starts).toEqual(["prize", "wallet"]);
    expect(rb.ok && rb.result.source).toBe("on-device"); // b got its full budget
    expect(rb).not.toHaveProperty("timedOut");
  });

  it("a late answer that never comes gives up after the cap and frees the model", async () => {
    let calls = 0;
    const adapters: ModelAdapters = {
      isOnDeviceAvailable: async () => true,
      runOnDevice: () => (calls++ === 0 ? new Promise(() => undefined) : Promise.resolve(nano("scam"))),
      runHybrid: async () => { throw new Error("never"); },
      runCloud: async () => { throw new Error("never"); },
    };
    const h = createOffscreenHandler({ adapters, ...status, onDeviceTimeoutMs: 5, lateAnswerMs: 10 });
    await h.handle({ target: "offscreen", type: "offscreen:check", id: "x", text: S02, site: "whatsapp" });
    expect(await h.handle({ target: "offscreen", type: "offscreen:check-late", id: "x" })).toEqual({ ok: false, error: "none" });
    const next = await h.handle({ target: "offscreen", type: "offscreen:check", id: "y", text: S05, site: "whatsapp" });
    expect(next.ok && next.result.source).toBe("on-device");
  });

  it("the service worker passes the late answer on and fixes the counts", async () => {
    const mem = new Map<string, unknown>();
    const kv: KV = { get: async (k) => (mem.has(k) ? { [k]: mem.get(k) } : {}), set: async (o) => void Object.entries(o).forEach(([k, v]) => mem.set(k, v)) };
    const stats = new StatsStore(kv, () => "2026-11-29");
    const rules: CheckResult = { verdict: "scam", confidence: 0.8, category: "fake_prize", redFlags: [], advice: "x", language: "en", source: "rules", latencyMs: 95_000, signals: [], stage: 0, reason: "model_timeout" };
    const upgraded: CheckResult = { ...rules, verdict: "suspicious", source: "on-device", stage: 1, reason: undefined };
    const toOffscreen = vi.fn(async (m: OffscreenRequest) => {
      if (m.type === "offscreen:check") return { ok: true, result: rules, timedOut: true, late: true, askFirst: true };
      if (m.type === "offscreen:check-late") return { ok: true, result: upgraded, replaced: { verdict: "scam", source: "rules" } };
      return { ok: false, error: "x" };
    });
    const deps = { toOffscreen, stats, sites: async () => ({ whatsapp: true, gmail: true }), settings: async () => ({}), local: kv } as unknown as HandlerDeps;
    const r1 = await handleRequest({ type: "check", id: "whatsapp:1", text: S02, site: "whatsapp" }, deps);
    expect(r1).toMatchObject({ ok: true, late: true, timedOut: true });
    let s = (mem.get(STATS_KEY) as ReturnType<typeof emptyStats>);
    expect([s.checkedToday, s.rules, s.onDevice, s.busy, s.scamsToday]).toEqual([1, 1, 0, 1, 1]);
    const r2 = await handleRequest({ type: "check-late", id: "whatsapp:1" }, deps);
    expect(r2).toMatchObject({ ok: true, result: { source: "on-device" } });
    s = mem.get(STATS_KEY) as ReturnType<typeof emptyStats>;
    expect([s.checkedToday, s.rules, s.onDevice, s.busy, s.scamsToday, s.suspiciousToday]).toEqual([1, 0, 1, 0, 0, 1]);
  });
});

describe("QA3: WhatsApp card upgrades late, high-risk links stay off", () => {
  beforeEach(() => {
    document.documentElement.innerHTML = FIXTURE.replace(/^[\s\S]*?<html[^>]*>/i, "").replace(/<\/html>\s*$/i, "");
  });
  let seq = 0;
  function addRow(html: string): HTMLElement {
    const row = document.createElement("div");
    row.setAttribute("role", "row");
    row.innerHTML = `<div tabindex="-1" data-id="false_923110000482@c.us_3EB0QA3${seq++}"><div class="bubble"><div class="copyable-text" data-pre-plain-text="[10:42, 29/11/2026] +92 311 0000482: "><div><span dir="ltr"><span>${html}</span></span></div></div></div></div>`;
    document.querySelector('#main [role="application"]')!.appendChild(row);
    return row.querySelector("[data-id]") as HTMLElement;
  }
  const rulesScam = (): CheckResult => ({
    verdict: "scam", confidence: 0.8, category: "fake_prize", redFlags: [{ quote: "6-digit code", reason: "Asks for your code." }], advice: "Don't reply.",
    language: "en", source: "rules", latencyMs: 95_000, signals: [], stage: 0, reason: "model_timeout",
  });

  it("keeps the card pending, then shows the on-device verdict; the high-risk link stays off, a plain one comes back", async () => {
    const late = deferred<CheckLateResponse>();
    const check = vi.fn(async (): Promise<CheckResponse> => ({ ok: true, result: rulesScam(), timedOut: true, late: true }));
    const c = new WhatsAppController({
      doc: document, check, checkLate: () => late.promise, explain: vi.fn(), feedback: vi.fn(async () => ({ ok: true as const })), askBeforeCloud: () => false,
      debounceMs: 1, checkingDelayMs: 0,
    });
    c.start();
    await settle();
    const text = S02.replace("bisp-inaam.site/claim", `<a href="http://bisp-inaam.site/claim">bisp-inaam.site/claim</a> Rules: <a href="https://www.wikipedia.org/">www.wikipedia.org</a>`);
    const msg = addRow(text);
    await settle();
    const [bad, plain] = Array.from(msg.querySelectorAll("a"));
    expect(bad!.hasAttribute("data-ss-disabled")).toBe(true);
    expect(plain!.hasAttribute("data-ss-disabled")).toBe(true); // quick scam look: every link off (audit H1)
    const host = msg.nextElementSibling as HTMLElement;
    const entry = c._entry(host.getAttribute("data-ss-for")!)!;
    expect(entry.card!._shadow.textContent).toContain("Quick check, still checking on this laptop");
    expect(entry.card!._shadow.textContent).not.toContain("Gemini Nano is busy");
    late.resolve({
      ok: true,
      result: { verdict: "suspicious", confidence: 0.7, category: "fake_prize", redFlags: [{ quote: "Rs 50,000", reason: "A prize you never entered." }], advice: "Check first.", language: "en", source: "on-device", latencyMs: 120_000, signals: [], stage: 1 },
    });
    await settle();
    expect(entry.result?.source).toBe("on-device");
    expect(entry.card!._shadow.textContent).toContain("Checked on this laptop");
    expect(entry.card!._shadow.textContent).not.toContain("still checking");
    expect(bad!.hasAttribute("data-ss-disabled")).toBe(true); // high risk: never re-enabled (QA3-P1-01)
    expect(plain!.hasAttribute("data-ss-disabled")).toBe(false);
    // Suspicious keeps the stage-0 underline next to the model's own.
    const quotes = entry.result?.redFlags.map((f) => f.quote) ?? [];
    expect(quotes[0]).toBe("Rs 50,000");
    expect(quotes).toContain("6-digit code");
    c.stop();
  });

  it("no late answer: the card says Nano was busy (quick check only)", async () => {
    const check = vi.fn(async (): Promise<CheckResponse> => ({ ok: true, result: rulesScam(), timedOut: true, late: true }));
    const c = new WhatsAppController({
      doc: document, check, checkLate: async () => ({ ok: false, error: "none" }), explain: vi.fn(), feedback: vi.fn(async () => ({ ok: true as const })), askBeforeCloud: () => false,
      debounceMs: 1, checkingDelayMs: 0,
    });
    c.start();
    await settle();
    const msg = addRow(S02);
    await settle();
    const entry = c._entry((msg.nextElementSibling as HTMLElement).getAttribute("data-ss-for")!)!;
    expect(entry.card!._shadow.textContent).toContain("Gemini Nano is busy on this laptop, so this is a quick check only.");
    c.stop();
  });

  it("link rules and flag merge helpers", () => {
    const a = (href: string) => Object.assign(document.createElement("a"), { href, textContent: href });
    expect(isHighRiskLink(a("http://bisp-inaam.site/claim"))).toBe(true);
    expect(highRiskLinks([a("https://www.wikipedia.org/")])).toEqual([]);
    const quick = rulesScam();
    const fin: CheckResult = { ...quick, verdict: "suspicious", source: "on-device", redFlags: [{ quote: "the 6-digit code", reason: "x" }] };
    expect(withQuickFlags(fin, quick).redFlags).toHaveLength(1); // overlapping quote: not doubled
    expect(withQuickFlags({ ...fin, verdict: "scam" }, quick)).toEqual({ ...fin, verdict: "scam" });
  });
});

describe("QA3-P2-10: honest popup counts", () => {
  it("quick checks and Nano timeouts are not 'checked on this laptop'; a late answer moves the message over", () => {
    let s = emptyStats("d");
    s = addResult(s, { verdict: "safe", source: "rules" });
    s = addBusy(addResult(s, { verdict: "scam", source: "rules" }));
    s = addResult(s, { verdict: "scam", source: "on-device" });
    s = addResult(s, { verdict: "suspicious", source: "cloud" });
    expect(splitWidths(s)).toEqual([25, 50, 25]);
    expect(s.busy).toBe(1);
    s = lateUpgrade(s, { verdict: "scam", source: "rules" }, { verdict: "scam", source: "on-device" });
    expect([s.checkedToday, s.rules, s.onDevice, s.busy, s.scamsToday]).toEqual([4, 1, 2, 0, 2]);
  });
});
