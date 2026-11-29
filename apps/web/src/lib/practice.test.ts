import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { seededRng, type ModelAdapters } from "@scamshield/core";
import { PRACTICE_KEY, createRound, readPracticeStats, recordRound } from "./practice";

const SCAM_JSON = JSON.stringify({
  sender: "+92 311 0000482",
  text: "Mubarak ho! You won Rs 50,000 in a lucky draw. Send your CNIC and the code we sent to claim it today.",
  redFlags: [
    { quote: "You won Rs 50,000", reason: "You never entered a draw." },
    { quote: "Send your CNIC and the code", reason: "Nobody real asks for your code." },
  ],
  whySafe: [],
  tip: "Delete it and don't reply.",
});
const SAFE_JSON = JSON.stringify({
  sender: "Ammi",
  text: "Beta, dinner is at 8 tonight. Please bring bread on your way home.",
  redFlags: [],
  whySafe: ["A family member with an ordinary request. No money, codes or links."],
  tip: "Normal messages are fine.",
});

/** Adapters whose cloud paths explode: practice must never touch them. */
function models(runOnDevice: ModelAdapters["runOnDevice"], available = true): ModelAdapters & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    isOnDeviceAvailable: async () => available,
    runOnDevice: async (p, s) => {
      calls.push("device");
      return runOnDevice(p, s);
    },
    runHybrid: async () => {
      throw new Error("runHybrid must not be called");
    },
    runCloud: async () => {
      throw new Error("runCloud must not be called");
    },
  };
}

const answerFor = async (p: string) => ({ text: p.includes("a SCAM message") ? SCAM_JSON : SAFE_JSON });

describe("createRound", () => {
  it("fills a full round from the practice set when Nano isn't ready, without any model call", async () => {
    const m = models(async () => {
      throw new Error("no");
    }, false);
    const round = createRound(m, { rng: seededRng(7), onDevice: false });
    const items = [];
    for (let i = 0; i < 10; i++) items.push(await round.get(i));
    expect(items).toHaveLength(10);
    expect(new Set(items.map((x) => x.id)).size).toBe(10);
    expect(items.every((x) => x.origin === "bank")).toBe(true);
    const scams = items.filter((x) => x.kind === "scam");
    expect(scams.length).toBeGreaterThanOrEqual(5);
    expect(scams.length).toBeLessThanOrEqual(7);
    expect(new Set(scams.map((x) => x.category)).size).toBeGreaterThanOrEqual(5);
    expect(m.calls).toHaveLength(0);
  });

  it("uses Gemini Nano on this laptop when available, and only runOnDevice", async () => {
    const m = models(answerFor);
    const round = createRound(m, { rng: seededRng(3) });
    for (let i = 0; i < 10; i++) {
      round.prefetch(i + 1);
      const item = await round.get(i);
      expect(item.origin).toBe("on-device");
      expect(item.kind).toBe(round.slots[i].kind);
    }
    expect(m.calls.length).toBeGreaterThanOrEqual(10);
  });

  it("falls back to the practice set after the wait cap when Nano is slow", async () => {
    const m = models(() => new Promise(() => {}));
    const round = createRound(m, { rng: seededRng(1), waitCapMs: 20 });
    const item = await round.get(0);
    expect(item.origin).toBe("bank");
    expect(round.isReady(0)).toBe(true);
    // Asking again returns the same item (a late model answer can't swap it).
    expect((await round.get(0)).id).toBe(item.id);
  });

  it("falls back when the model returns unusable output", async () => {
    const m = models(async () => ({ text: "not json" }));
    const round = createRound(m, { rng: seededRng(2) });
    expect((await round.get(0)).origin).toBe("bank");
  });

  it("prefetch makes the next message ready before it's asked for", async () => {
    const m = models(answerFor);
    const round = createRound(m, { rng: seededRng(4) });
    round.prefetch(0);
    round.prefetch(1);
    await round.get(0);
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(round.isReady(1)).toBe(true);
  });
});

describe("practice stats", () => {
  const store = new Map<string, string>();
  const fake = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  let prev: PropertyDescriptor | undefined;
  beforeEach(() => {
    store.clear();
    prev = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { value: fake, configurable: true });
  });
  afterEach(() => {
    if (prev) Object.defineProperty(globalThis, "localStorage", prev);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  });

  it("keeps the best score and stores only three numbers", () => {
    expect(readPracticeStats()).toBeNull();
    recordRound(6, 1000);
    recordRound(4, 2000);
    const s = readPracticeStats();
    expect(s).toEqual({ bestScore: 6, roundsPlayed: 2, lastPlayedAt: 2000 });
    expect(Object.keys(JSON.parse(store.get(PRACTICE_KEY)!)).sort()).toEqual(["bestScore", "lastPlayedAt", "roundsPlayed"]);
    recordRound(9, 3000);
    expect(readPracticeStats()?.bestScore).toBe(9);
  });
});
