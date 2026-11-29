import { describe, expect, it } from "vitest";
import { PrivacyViolation, checkMessage, maskText, verdictSchema, type ModelAdapters } from "@scamshield/core";
import { trackAdapters, type CallRecord } from "./trackedAdapters";

const S03 =
  "Dear customer, your mobile wallet account will be BLOCKED in 2 hours due to incomplete biometric verification. Update now: wallet-verify-pk.top/update and enter your 4-digit PIN to keep your account active.";
const S04 =
  "Ammi, it's me Bilal. My phone fell in water, this is my new number 0321 0000917. I'm at the hospital, please send Rs 35,000 to 0110 0000 4455 urgently. Don't call, I can't talk right now.";

const verdict = JSON.stringify({ verdict: "scam", confidence: 0.9, category: "other", redFlags: [], advice: "x", names: [], language: "en" });

function mocks(available: boolean, ranOnDevice = false) {
  const seen: string[] = [];
  const adapters: ModelAdapters = {
    isOnDeviceAvailable: async () => available,
    runOnDevice: async (p) => (seen.push(p), { text: verdict }),
    runHybrid: async (p) => (seen.push(p), { text: verdict, ranOnDevice }),
    runCloud: async (p) => (seen.push(p), { text: verdict }),
  };
  return { adapters, seen };
}

describe("trackAdapters", () => {
  it("records ONLY_ON_DEVICE with no prompt and 0 bytes", async () => {
    const calls: CallRecord[] = [];
    const { adapters } = mocks(true);
    await checkMessage(S03, trackAdapters(adapters, { onCall: (c) => calls.push(c), guard: { text: S03 } }));
    expect(calls).toEqual([expect.objectContaining({ adapter: "runOnDevice", mode: "ONLY_ON_DEVICE", inferenceSource: "on_device", bytesSent: 0 })]);
    expect(calls[0].prompt).toBeUndefined();
  });

  it("uses the SDK-reported source for PREFER_ON_DEVICE and stores the prompt only when it went to the cloud", async () => {
    const local: CallRecord[] = [];
    await checkMessage(S04, trackAdapters(mocks(false, true).adapters, { onCall: (c) => local.push(c), guard: { text: S04 } }));
    expect(local[0]).toMatchObject({ mode: "PREFER_ON_DEVICE", inferenceSource: "on_device", bytesSent: 0 });
    expect(local[0].prompt).toBeUndefined();

    const cloud: CallRecord[] = [];
    await checkMessage(S04, trackAdapters(mocks(false, false).adapters, { onCall: (c) => cloud.push(c), guard: { text: S04 }, cloudModels: { hybrid: "m" } }));
    expect(cloud[0]).toMatchObject({ mode: "PREFER_ON_DEVICE", inferenceSource: "in_cloud", model: "m" });
    expect(cloud[0].bytesSent).toBeGreaterThan(0);
    expect(cloud[0].prompt).toContain("[PERSON_1]");
    for (const pii of ["Bilal", "0321 0000917", "0110 0000 4455"]) expect(cloud[0].prompt).not.toContain(pii);
  });

  it("tripwire: refuses a cloud-bound prompt with unmasked data before the real call", async () => {
    const { adapters, seen } = mocks(false);
    const calls: CallRecord[] = [];
    const t = trackAdapters(adapters, { onCall: (c) => calls.push(c), guard: { text: S04, names: ["Bilal"] } });
    await expect(t.runCloud(`Explain: ${S04}`, verdictSchema)).rejects.toBeInstanceOf(PrivacyViolation);
    await expect(t.runHybrid(`Check: ${S04}`, verdictSchema)).rejects.toBeInstanceOf(PrivacyViolation);
    expect(seen).toHaveLength(0);
    expect(calls.every((c) => !c.ok && c.bytesSent === 0)).toBe(true);
    // masked text passes
    await expect(t.runCloud(maskText(S04, ["Bilal"]).masked, verdictSchema)).resolves.toBeTruthy();
  });
});

describe("words the user hides (QA1-P0-01)", () => {
  it("never reach a cloud prompt, even if core doesn't mask them", async () => {
    const text = "Contact Jibran Malik if needed. Send Rs 5,000 now or your account is blocked.";
    const { adapters, seen } = mocks(false);
    const tracked = trackAdapters(adapters, { guard: { text, names: ["Jibran", "Malik"] }, hidden: ["Jibran", "Malik"] });
    await checkMessage(text, tracked, { escalationThreshold: 0.6 });
    expect(seen.length).toBeGreaterThan(0);
    for (const p of seen) {
      expect(p).not.toMatch(/Jibran|Malik/i);
    }
  });

  it("hideWords replaces whole words only, any case", async () => {
    const { hideWords } = await import("./trackedAdapters");
    expect(hideWords("Ask Shamim, not Shamima. shamim!", ["Shamim"])).toBe("Ask [PERSON_91], not Shamima. [PERSON_91]!");
    expect(hideWords("no change", [])).toBe("no change");
  });
});

describe("trackAdapters: streamed on-device calls (Phase 8)", () => {
  it("passes runOnDeviceStream through only when the real adapter has one, and records it like runOnDevice (no prompt, 0 bytes)", async () => {
    const { adapters } = mocks(true);
    expect(trackAdapters(adapters).runOnDeviceStream).toBeUndefined();
    const chunks: string[] = [];
    const streaming: ModelAdapters = { ...adapters, runOnDeviceStream: async (_p, _s, onText) => { onText(verdict.slice(0, 20)); onText(verdict); return { text: verdict }; } };
    const calls: CallRecord[] = [];
    const t = trackAdapters(streaming, { onCall: (c) => calls.push(c) });
    expect(await t.runOnDeviceStream!("raw message", verdictSchema, (s) => chunks.push(s))).toEqual({ text: verdict });
    expect(chunks).toEqual([verdict.slice(0, 20), verdict]);
    expect(calls).toEqual([expect.objectContaining({ adapter: "runOnDevice", mode: "ONLY_ON_DEVICE", inferenceSource: "on_device", bytesSent: 0, ok: true })]);
    expect(calls[0].prompt).toBeUndefined();
  });
});
