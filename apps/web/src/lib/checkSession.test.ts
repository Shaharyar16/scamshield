import { beforeEach, describe, expect, it } from "vitest";
import type { CheckOptions, ModelAdapters } from "@scamshield/core";
import {
  __resetForTests,
  configureCheckSession,
  deriveView,
  getSession,
  resetSession,
  showQuickCheck,
  startCheck,
  startOpinion,
  stopWaiting,
} from "./checkSession";
import { buildCheckOptions, canAskCloud, fallbackReason, notCheckedYet, rulesExtraSignals, type CheckContext } from "./checkOptions";
import { clearCheckLog, getCheckLog } from "./checkLog";
import { DEFAULT_CONFIG } from "./config";
import { DEFAULT_SETTINGS as SHIPPED_SETTINGS } from "./settings";
// These tests cover the cloud paths, so they start from "don't ask first" (the shipped default asks first).
const DEFAULT_SETTINGS = { ...SHIPPED_SETTINGS, askBeforeCloud: false };
import { formatSwapFooter, placeholderLabel, signalLabels } from "./verdictLabels";

const S03 =
  "Dear customer, your mobile wallet account will be BLOCKED in 2 hours due to incomplete biometric verification. Update now: wallet-verify-pk.top/update and enter your 4-digit PIN to keep your account active.";
const S04 =
  "Ammi, it's me Bilal. My phone fell in water, this is my new number 0321 0000917. I'm at the hospital, please send Rs 35,000 to 0110 0000 4455 urgently. Don't call, I can't talk right now.";
const S04_PII = ["Bilal", "0321 0000917", "0110 0000 4455"];
const DINNER = "Salam beta, dinner is at Khala's house tonight at 8. Please pick up the sweets from the bakery on your way.";

const verdictJson = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    verdict: "scam",
    confidence: 0.92,
    category: "account_blocked",
    redFlags: [{ quote: "BLOCKED in 2 hours", reason: "Rushes you." }],
    advice: "Don't open the link or share your PIN.",
    names: [],
    language: "en",
    ...over,
  });
const opinionJson = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    verdict: "scam",
    confidence: 0.95,
    category: "family_emergency",
    title: "This is a family emergency scam.",
    explanation: "Someone pretends to be [PERSON_1].",
    steps: ["Call [PERSON_1] on his old number."],
    reportTo: ["Report the number to PTA"],
    ...over,
  });

interface Spy {
  onDevice: string[];
  hybrid: string[];
  cloud: string[];
}

function mockAdapters(o: {
  available: boolean;
  device?: () => Promise<string>;
  hybrid?: () => Promise<string>;
  cloud?: () => Promise<string>;
}): { adapters: ModelAdapters; spy: Spy } {
  const spy: Spy = { onDevice: [], hybrid: [], cloud: [] };
  return {
    spy,
    adapters: {
      isOnDeviceAvailable: async () => o.available,
      runOnDevice: async (p) => {
        spy.onDevice.push(p);
        return { text: await (o.device ?? (async () => verdictJson()))() };
      },
      runHybrid: async (p) => {
        spy.hybrid.push(p);
        return { text: await (o.hybrid ?? (async () => verdictJson()))(), ranOnDevice: false };
      },
      runCloud: async (p) => {
        spy.cloud.push(p);
        return { text: await (o.cloud ?? (async () => opinionJson()))() };
      },
    },
  };
}

function setup(adapters: ModelAdapters, ctx: Partial<{ askBeforeCloud: boolean; online: boolean; status: CheckContext["modelStatus"]; cloudEnabled: boolean }> = {}) {
  configureCheckSession({
    loadAdapters: async () => adapters,
    getOptions: () =>
      buildCheckOptions(
        { ...DEFAULT_CONFIG, cloudEscalationEnabled: ctx.cloudEnabled ?? true },
        { ...DEFAULT_SETTINGS, askBeforeCloud: ctx.askBeforeCloud ?? false },
        ctx.status ?? "available",
        ctx.online ?? true,
      ),
  });
}

const deferred = () => {
  let resolve!: (v: string) => void;
  const promise = new Promise<string>((r) => (resolve = r));
  return { promise, resolve };
};

beforeEach(() => {
  __resetForTests();
  clearCheckLog();
});

describe("check session", () => {
  it("answers ordinary chat instantly with no model call", async () => {
    const { adapters, spy } = mockAdapters({ available: true });
    setup(adapters);
    await startCheck(DINNER);
    const v = deriveView(getSession());
    expect(v).toMatchObject({ kind: "result", result: { source: "rules", verdict: "safe", reason: "ordinary" } });
    expect(spy.onDevice.length + spy.hybrid.length + spy.cloud.length).toBe(0);
  });

  it("shows the quick look first, then the on-device verdict", async () => {
    const gate = deferred();
    const { adapters, spy } = mockAdapters({ available: true, device: () => gate.promise });
    setup(adapters);
    const run = startCheck(S03);
    await new Promise((r) => setTimeout(r, 0));
    const pending = deriveView(getSession());
    expect(pending.kind).toBe("pending");
    if (pending.kind === "pending") {
      expect(pending.quick?.source).toBe("rules");
      expect(pending.quick?.verdict).not.toBe("safe");
      expect(pending.stage).toBe("on-device");
    }
    gate.resolve(verdictJson());
    await run;
    expect(deriveView(getSession())).toMatchObject({ kind: "result", result: { source: "on-device", verdict: "scam" } });
    expect(spy.onDevice).toHaveLength(1);
    expect(spy.hybrid).toHaveLength(0);
    const log = getCheckLog()[0];
    expect(log.calls).toEqual([expect.objectContaining({ mode: "ONLY_ON_DEVICE", inferenceSource: "on_device", ok: true })]);
    expect(log.maskedPayload).toBeUndefined();
  });

  it("masks before the cloud when Nano is unavailable, and logs only masked text", async () => {
    const { adapters, spy } = mockAdapters({ available: false, hybrid: async () => verdictJson({ category: "family_emergency", redFlags: [] }) });
    setup(adapters, { status: "unavailable" });
    await startCheck(S04);
    const s = getSession()!;
    expect(s.output?.result.source).toBe("cloud");
    expect(spy.onDevice).toHaveLength(0);
    for (const pii of S04_PII) {
      expect(spy.hybrid[0]).not.toContain(pii);
      expect(s.output?.result.sentToCloud).not.toContain(pii);
      expect(JSON.stringify(getCheckLog())).not.toContain(pii);
    }
    expect(getCheckLog()[0].calls[0]).toMatchObject({ mode: "PREFER_ON_DEVICE", inferenceSource: "in_cloud" });
    expect(getCheckLog()[0].maskedPayload).toBe(s.output?.result.sentToCloud);
  });

  it("asks first: no cloud call until the user confirms", async () => {
    const { adapters, spy } = mockAdapters({ available: false });
    setup(adapters, { status: "unavailable", askBeforeCloud: true });
    await startCheck(S04);
    const s = getSession()!;
    expect(spy.hybrid).toHaveLength(0);
    expect(fallbackReason(s.output!.result, s.context)).toBe("ask");
    expect(canAskCloud("ask", s.context)).toBe(true);
    await startCheck(S04, { userConfirmed: true });
    expect(spy.hybrid).toHaveLength(1);
    expect(getSession()?.output?.result.source).toBe("cloud");
  });

  it("explains offline and switched-off cloud fallbacks", async () => {
    const { adapters, spy } = mockAdapters({ available: false });
    setup(adapters, { status: "unavailable", online: false });
    await startCheck(S03);
    let s = getSession()!;
    expect(fallbackReason(s.output!.result, s.context)).toBe("offline");
    expect(canAskCloud("offline", s.context)).toBe(false);
    setup(adapters, { status: "unavailable", cloudEnabled: false });
    await startCheck(S03);
    s = getSession()!;
    expect(fallbackReason(s.output!.result, s.context)).toBe("cloud_disabled");
    setup(adapters, { status: "downloading" });
    expect(spy.hybrid).toHaveLength(0);
  });

  it("stop waiting keeps the quick look and ignores the late model answer", async () => {
    const gate = deferred();
    const { adapters } = mockAdapters({ available: true, device: () => gate.promise });
    setup(adapters);
    const run = startCheck(S03);
    await new Promise((r) => setTimeout(r, 0));
    stopWaiting();
    expect(deriveView(getSession())).toMatchObject({ kind: "result", quickOnly: true, result: { source: "rules" } });
    gate.resolve(verdictJson({ verdict: "safe" }));
    await run;
    expect(deriveView(getSession())).toMatchObject({ kind: "result", quickOnly: true, result: { source: "rules" } });
  });

  it("reports which stage failed and can fall back to the quick check", async () => {
    const { adapters } = mockAdapters({ available: true, device: async () => { throw new Error("boom"); } });
    setup(adapters, { askBeforeCloud: true });
    await startCheck(S03);
    expect(deriveView(getSession())).toEqual({ kind: "model-error", failedStage: "on-device" });
    showQuickCheck();
    expect(deriveView(getSession())).toMatchObject({ kind: "result", quickOnly: true });

    const cloudFail = mockAdapters({ available: false, hybrid: async () => { throw new Error("network"); } });
    setup(cloudFail.adapters, { status: "unavailable" });
    await startCheck(S03);
    expect(deriveView(getSession())).toEqual({ kind: "model-error", failedStage: "cloud" });
  });

  it("escalates low confidence automatically, once, and swaps names back locally", async () => {
    const gate = deferred();
    const { adapters, spy } = mockAdapters({
      available: true,
      device: async () => verdictJson({ verdict: "suspicious", confidence: 0.4, category: "family_emergency", redFlags: [], names: ["Bilal"] }),
      cloud: () => gate.promise,
    });
    setup(adapters);
    await startCheck(S04);
    expect(getSession()?.opinionState).toBe("loading");
    expect(getSession()?.opinionAuto).toBe(true);
    const again = startOpinion(); // e.g. opening /check/explain while it runs
    gate.resolve(opinionJson());
    await again;
    expect(spy.cloud).toHaveLength(1);
    const s = getSession()!;
    expect(s.opinionState).toBe("ready");
    expect(s.opinion?.steps[0]).toBe("Call Bilal on his old number.");
    expect(s.output?.result.stage).toBe(2);
    for (const pii of S04_PII) expect(spy.cloud[0]).not.toContain(pii);
    expect(JSON.stringify(getCheckLog())).not.toContain("Bilal");
  });

  it("maps cloud failures to plain states and ignores answers for an old check", async () => {
    const busy = mockAdapters({ available: true, cloud: async () => { throw new Error("[429] Resource exhausted"); } });
    setup(busy.adapters);
    await startCheck(S03);
    await startOpinion();
    expect(getSession()?.opinionError).toBe("busy");

    const gate = deferred();
    const slow = mockAdapters({ available: true, cloud: () => gate.promise });
    setup(slow.adapters);
    await startCheck(S03);
    const p = startOpinion();
    resetSession();
    gate.resolve(opinionJson());
    await p;
    expect(getSession()).toBeNull();
  });

  it("refuses a second opinion when the cloud is switched off or needs confirmation", async () => {
    const off = mockAdapters({ available: true });
    setup(off.adapters, { cloudEnabled: false });
    await startCheck(S03);
    await startOpinion();
    expect(getSession()?.opinionError).toBe("disabled");
    expect(off.spy.cloud).toHaveLength(0);

    const ask = mockAdapters({ available: true });
    setup(ask.adapters, { askBeforeCloud: true });
    await startCheck(S03);
    await startOpinion();
    expect(getSession()?.opinionError).toBe("needs_confirmation");
    await startOpinion({ userConfirmed: true });
    expect(getSession()?.opinionState).toBe("ready");
    expect(ask.spy.cloud).toHaveLength(1);
  });
});

describe("options and labels", () => {
  it("treats offline and 'no cloud while downloading' like ask-first", () => {
    const opts = (o: Parameters<typeof buildCheckOptions>): CheckOptions => buildCheckOptions(...o).opts;
    expect(opts([DEFAULT_CONFIG, DEFAULT_SETTINGS, "available", false]).askBeforeCloud).toBe(true);
    expect(opts([DEFAULT_CONFIG, { ...DEFAULT_SETTINGS, cloudWhileDownloading: false }, "downloading", true]).askBeforeCloud).toBe(true);
    expect(opts([DEFAULT_CONFIG, DEFAULT_SETTINGS, "downloading", true]).askBeforeCloud).toBe(false);
  });

  it("formats placeholders and the swap footer", () => {
    expect(placeholderLabel("[ACCOUNT_2]")).toBe("Account 2");
    expect(placeholderLabel("[PERSON_1]")).toBe("Person 1");
    expect(formatSwapFooter({ PERSON: 1, PHONE: 1, ACCOUNT: 1 })).toBe(
      "1 name, 1 phone number and 1 account number were swapped back in on your laptop. Gemini only ever saw placeholders.",
    );
    expect(formatSwapFooter({ PHONE: 2 })).toBe("2 phone numbers were swapped back in on your laptop. Gemini only ever saw placeholders.");
    expect(formatSwapFooter({ PERSON: 1 })).toBe("1 name was swapped back in on your laptop. Gemini only ever saw placeholders.");
    expect(formatSwapFooter({})).toBeNull();
    expect(signalLabels(["urgency", "safety_notice", "urgency", "keyword:inaam"])).toEqual([
      "Rushes you to act quickly.",
      "Uses the phrase “inaam”.",
    ]);
  });
});

describe("history hooks", () => {
  it("saves each finished check once and records the second opinion on it", async () => {
    const saved: string[] = [];
    const updated: Array<[string, string]> = [];
    const completed: string[] = [];
    const { adapters } = mockAdapters({ available: true });
    configureCheckSession({
      loadAdapters: async () => adapters,
      getOptions: () => buildCheckOptions(DEFAULT_CONFIG, DEFAULT_SETTINGS, "available", true),
      saveHistory: async (text) => (saved.push(text), "h1"),
      updateHistory: async (id, op) => void updated.push([id, op.title]),
      onCompleted: (text, out) => void completed.push(`${out.result.verdict}:${text.length}`),
    });
    await startCheck(S04);
    await new Promise((r) => setTimeout(r, 0));
    expect(saved).toEqual([S04]);
    expect(getSession()?.historyId).toBe("h1");
    expect(completed).toHaveLength(1);
    await startOpinion();
    await new Promise((r) => setTimeout(r, 0));
    expect(updated).toEqual([["h1", "This is a family emergency scam."]]);
    expect(completed).toHaveLength(1);
  });

  it("__resetForTests also forgets which checks already ran the family hook", async () => {
    const completed: number[] = [];
    const { adapters } = mockAdapters({ available: true });
    const wire = () =>
      configureCheckSession({
        loadAdapters: async () => adapters,
        getOptions: () => buildCheckOptions(DEFAULT_CONFIG, DEFAULT_SETTINGS, "available", true),
        onCompleted: () => void completed.push(getSession()!.id),
      });
    wire();
    await startCheck(S04);
    __resetForTests();
    wire();
    await startCheck(S04); // id 1 again
    expect(completed).toEqual([1, 1]);
  });

  it("a word hidden at the second-opinion step joins the names for the log and the history update (privacy audit M1)", async () => {
    const MSG = "Your account will be blocked, so Zorawar says send Rs 5,000 to 0311 0000482 now.";
    const names: string[][] = [];
    const { adapters } = mockAdapters({ available: true });
    configureCheckSession({
      loadAdapters: async () => adapters,
      getOptions: () => buildCheckOptions(DEFAULT_CONFIG, DEFAULT_SETTINGS, "available", true),
      saveHistory: async () => "h1",
      updateHistory: async (_id, _op, n) => void names.push([...n]),
    });
    await startCheck(MSG);
    await new Promise((r) => setTimeout(r, 0));
    await startOpinion({ userConfirmed: true, extraNames: ["Zorawar"] });
    await new Promise((r) => setTimeout(r, 0));
    expect(getSession()?.output?.names).toContain("Zorawar");
    expect(names[0]).toContain("Zorawar");
    const opinionEntry = getCheckLog().find((e) => e.kind === "second-opinion");
    expect(opinionEntry?.preview).toBeDefined();
    expect(opinionEntry?.preview).not.toContain("Zorawar");
  });
});

describe("QA round 2: one row per check, no green for unread messages", () => {
  const SOFA = "Hello, I wanted to ask about the plot papers you mentioned last week at the office.";

  it("a confirmed cloud re-check of the same message replaces its quick-look history row", async () => {
    const saved: Array<[string, string | undefined]> = [];
    const { adapters } = mockAdapters({ available: false });
    configureCheckSession({
      loadAdapters: async () => adapters,
      getOptions: () => buildCheckOptions(DEFAULT_CONFIG, { ...DEFAULT_SETTINGS, askBeforeCloud: true }, "unavailable", true),
      saveHistory: async (text, _out, replaceId) => (saved.push([text, replaceId]), replaceId ?? "h1"),
    });
    await startCheck(S04);
    await new Promise((r) => setTimeout(r, 0));
    expect(getSession()?.output?.result.source).toBe("rules");
    await startCheck(S04, { userConfirmed: true, approvedMasked: "masked" });
    await new Promise((r) => setTimeout(r, 0));
    expect(getSession()?.output?.result.source).toBe("cloud");
    expect(getSession()?.approvedMasked).toBe("masked");
    expect(saved).toEqual([
      [S04, undefined],
      [S04, "h1"],
    ]);
  });

  it("doesn't save a rules-only 'safe' that no model read", async () => {
    const saved: string[] = [];
    const { adapters } = mockAdapters({ available: false });
    configureCheckSession({
      loadAdapters: async () => adapters,
      getOptions: () => buildCheckOptions(DEFAULT_CONFIG, { ...DEFAULT_SETTINGS, askBeforeCloud: true }, "unavailable", true),
      saveHistory: async (text) => (saved.push(text), "h1"),
    });
    await startCheck(SOFA);
    await new Promise((r) => setTimeout(r, 0));
    const r = getSession()?.output?.result;
    expect(r).toMatchObject({ source: "rules", verdict: "safe", reason: "cloud_not_allowed" });
    expect(notCheckedYet(r!)).toBe(true);
    expect(saved).toEqual([]);
    // Ordinary chat keeps its green "Looks safe" and is saved.
    await startCheck(DINNER);
    await new Promise((r) => setTimeout(r, 0));
    expect(notCheckedYet(getSession()!.output!.result)).toBe(false);
    expect(saved).toEqual([DINNER]);
  });

  it("numbers the rules' quoted warning signs and lists only unquoted ones separately", async () => {
    const { adapters } = mockAdapters({ available: false });
    setup(adapters, { askBeforeCloud: true, status: "unavailable" });
    await startCheck(S03);
    const r = getSession()!.output!.result;
    expect(r.source).toBe("rules");
    expect(r.redFlags.length).toBeGreaterThan(0);
    for (const f of r.redFlags) expect(S03.toLowerCase()).toContain(f.quote.toLowerCase());
    const extra = rulesExtraSignals(r);
    for (const f of r.redFlags) expect(extra).not.toContain(f.reason);
  });
});

describe("Phase 8: Gemini Nano's verdict streams in before its details", () => {
  function streamingAdapters(gate: Promise<string>) {
    const calls = { stream: 0, single: 0, cloud: 0 };
    const full = verdictJson({ redFlags: [{ quote: "4-digit PIN", reason: "It asks for your PIN." }], advice: "Never share your PIN." });
    const adapters: ModelAdapters = {
      isOnDeviceAvailable: async () => true,
      runOnDevice: async () => { calls.single++; return { text: full }; },
      runOnDeviceStream: async (_p, _s, onText) => {
        calls.stream++;
        onText(full.slice(0, full.indexOf('"redFlags"')));
        await gate;
        onText(full);
        return { text: full };
      },
      runHybrid: async () => { calls.cloud++; throw new Error("never"); },
      runCloud: async () => { calls.cloud++; throw new Error("never"); },
    };
    return { adapters, calls };
  }

  it("shows the early verdict (same stamp), then the full result; the log says when the verdict reached the screen", async () => {
    const gate = deferred();
    const { adapters, calls } = streamingAdapters(gate.promise);
    setup(adapters);
    const run = startCheck(S03);
    for (let i = 0; i < 10 && deriveView(getSession()).kind !== "early"; i++) await new Promise((r) => setTimeout(r, 0));
    const early = deriveView(getSession());
    expect(early.kind).toBe("early");
    if (early.kind !== "early") return;
    expect(early.result).toMatchObject({ source: "on-device", verdict: "scam", category: "account_blocked", partial: true });
    gate.resolve("");
    await run;
    const done = deriveView(getSession());
    expect(done).toMatchObject({ kind: "result", result: { source: "on-device", verdict: "scam", advice: "Never share your PIN." } });
    if (done.kind === "result") expect(done.result.partial).toBeUndefined();
    expect(calls).toEqual({ stream: 1, single: 0, cloud: 0 });
    expect(getCheckLog()[0].note).toMatch(/^Verdict on screen after .* red flags and advice after /);
    expect(getCheckLog()[0].calls).toEqual([expect.objectContaining({ mode: "ONLY_ON_DEVICE", inferenceSource: "on_device", ok: true })]);
  });

  it("a reassurance-only message is answered at once, with no model call", async () => {
    const { adapters, calls } = streamingAdapters(Promise.resolve(""));
    setup(adapters);
    await startCheck("Salam, I paid you back the Rs 2,000 for the groceries yesterday, check your account when you get time.");
    expect(deriveView(getSession())).toMatchObject({ kind: "result", result: { source: "rules", verdict: "safe", reason: "ordinary" } });
    expect(calls).toEqual({ stream: 0, single: 0, cloud: 0 });
  });
});
