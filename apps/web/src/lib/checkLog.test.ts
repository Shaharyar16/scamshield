// The Under the hood log lives in localStorage (all tabs of this browser). It must never hold raw message text.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckLogEntry } from "./checkLog";

class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  clear() {
    this.m.clear();
  }
  getItem(k: string) {
    return this.m.has(k) ? (this.m.get(k) as string) : null;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
}

const KEY = "scamshield.checklog.v1";
// Invented values (0000 blocks).
const RAW_PHONE = "0321 0000917";
const RAW_ACCOUNT = "0110 0000 4455";
const RAW_EMAIL = "bilal.0000@mailbox.example";
const RAW = `Ammi, it's me Bilal. New number ${RAW_PHONE}. Send Rs 35,000 to ${RAW_ACCOUNT} or mail ${RAW_EMAIL}`;

let storage: MemoryStorage;

async function freshLog() {
  vi.resetModules();
  return import("./checkLog");
}

const base = {
  kind: "check" as const,
  stage: 1 as const,
  source: "on-device" as const,
  verdict: "scam" as const,
  category: "family_emergency" as const,
  confidence: 0.9,
  latencyMs: 1200,
  calls: [],
};

beforeEach(() => {
  storage = new MemoryStorage();
  vi.stubGlobal("localStorage", storage);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("check log storage (QA5: shared across tabs)", () => {
  it("persists entries in localStorage, so a new tab sees them", async () => {
    const a = await freshLog();
    a.logCheck({ ...base, preview: "Ammi, it's me [PERSON_1]." });
    expect(storage.getItem(KEY)).toContain("[PERSON_1]");
    const b = await freshLog(); // a "new tab": fresh module, same storage
    expect(b.getCheckLog()).toHaveLength(1);
    expect(b.getCheckLog()[0].preview).toBe("Ammi, it's me [PERSON_1].");
  });

  it("keeps at most 50 entries and the newest first", async () => {
    const log = await freshLog();
    for (let i = 0; i < 60; i++) log.logCheck({ ...base, at: 1_000 + i, preview: `check ${i}` });
    const all = log.getCheckLog();
    expect(all).toHaveLength(50);
    expect(all[0].preview).toBe("check 59");
    expect((JSON.parse(storage.getItem(KEY) as string) as unknown[]).length).toBe(50);
  });

  it("does not overwrite a check another tab saved in the meantime", async () => {
    const tab1 = await freshLog();
    tab1.logCheck({ ...base, at: 1, preview: "first tab" });
    const tab2 = await freshLog();
    tab2.logCheck({ ...base, at: 2, preview: "second tab" });
    tab1.logCheck({ ...base, at: 3, preview: "first tab again" });
    expect(tab1.getCheckLog().map((e) => e.preview)).toEqual(["first tab again", "second tab", "first tab"]);
  });

  it("Clear log removes it from storage", async () => {
    const log = await freshLog();
    log.logCheck({ ...base, preview: "x" });
    log.clearCheckLog();
    expect(storage.getItem(KEY)).toBeNull();
    expect((await freshLog()).getCheckLog()).toHaveLength(0);
  });
});

describe("check log privacy: nothing raw is ever stored", () => {
  it("re-masks a preview that still holds numbers or an email, and caps it at 80 characters", async () => {
    const log = await freshLog();
    const e = log.logCheck({ ...base, preview: RAW });
    const stored = storage.getItem(KEY) as string;
    for (const v of [RAW_PHONE, RAW_ACCOUNT, RAW_EMAIL, "03210000917"]) expect(stored).not.toContain(v);
    expect((e.preview ?? "").length).toBeLessThanOrEqual(80);
  });

  it("hides names passed in (recognised or hidden by the user) that a preview still holds, and never stores them (privacy audit L2)", async () => {
    const log = await freshLog();
    const e = log.logCheck({ ...base, preview: "Zorawar says ZORAWAR will call [PERSON_1] at [link: zorawar.top/…]" }, ["Zorawar"]);
    expect(e.preview).toBe("[PERSON_91] says [PERSON_91] will call [PERSON_1] at [link: zorawar.top/…]");
    const stored = storage.getItem(KEY) as string;
    expect(stored.replace("zorawar.top", "")).not.toMatch(/zorawar/i);
    expect(stored).not.toContain('"names"');
  });

  it("drops unknown fields, such as a raw `text`", async () => {
    const log = await freshLog();
    log.logCheck({ ...base, preview: "[PHONE_1]", text: RAW } as unknown as Omit<CheckLogEntry, "id" | "at">);
    const stored = storage.getItem(KEY) as string;
    expect(stored).not.toContain("Bilal");
    expect(stored).not.toContain(RAW_PHONE);
    expect(stored).not.toContain('"text"');
  });

  it("never keeps an on-device prompt, and drops a cloud prompt or payload that doesn't look masked", async () => {
    const log = await freshLog();
    log.logCheck({
      ...base,
      maskedPayload: RAW,
      calls: [
        { stage: "on-device", adapter: "runOnDevice", mode: "ONLY_ON_DEVICE", inferenceSource: "on_device", ms: 900, ok: true, prompt: RAW },
        { stage: "second-opinion", adapter: "runCloud", mode: "ONLY_IN_CLOUD", inferenceSource: "in_cloud", ms: 900, ok: true, bytesSent: 10, prompt: RAW },
        { stage: "cloud-verdict", adapter: "runHybrid", mode: "PREFER_ON_DEVICE", inferenceSource: "in_cloud", ms: 900, ok: true, bytesSent: 10, prompt: "Send Rs 35,000 to [ACCOUNT_1]" },
      ],
    });
    const stored = storage.getItem(KEY) as string;
    for (const v of [RAW_PHONE, RAW_ACCOUNT, RAW_EMAIL]) expect(stored).not.toContain(v);
    const [entry] = (await freshLog()).getCheckLog();
    expect(entry.maskedPayload).toBeUndefined();
    expect(entry.calls[0].prompt).toBeUndefined();
    expect(entry.calls[1].prompt).toBeUndefined();
    expect(entry.calls[2].prompt).toBe("Send Rs 35,000 to [ACCOUNT_1]");
  });

  it("cleans entries written by an older build when it loads them", async () => {
    storage.setItem(KEY, JSON.stringify([{ ...base, id: "old", at: 5, preview: RAW, text: RAW, maskedPayload: RAW }]));
    const log = await freshLog();
    const [entry] = log.getCheckLog();
    expect(JSON.stringify(entry)).not.toContain(RAW_PHONE);
    expect("text" in entry).toBe(false);
    // The stored copy is rewritten clean as well.
    expect(storage.getItem(KEY)).not.toContain(RAW_PHONE);
    expect(storage.getItem(KEY)).not.toContain("Bilal");
  });
});
