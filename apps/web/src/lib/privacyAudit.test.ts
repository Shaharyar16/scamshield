// Privacy audit (2026-11-29): a word the user chose to hide ("Hide it" in the cloud confirm dialog) is kept
// out of the cloud prompt, but it still reaches the check log (localStorage), the local history preview and the
// family alert snippet (Firestore), because those are masked with `output.names`, which never holds the hidden
// words. These tests FAIL until the hidden words are passed everywhere the message is masked.
import { beforeEach, describe, expect, it } from "vitest";
import { buildFamilyAlert, maskText, residualNameRisk, type CheckOutput, type ModelAdapters } from "@scamshield/core";
import { configureCheckSession, getSession, resetSession, startCheck } from "./checkSession";
import { buildCheckOptions } from "./checkOptions";
import { clearCheckLog, getCheckLog } from "./checkLog";
import { DEFAULT_CONFIG } from "./config";
import { DEFAULT_SETTINGS } from "./settings";
import { toHistoryRecord } from "./history";

// "Zorawar" is a name the local detector misses; residualNameRisk offers it under "These words might be names".
const MSG = "Your account will be blocked, so Zorawar says send Rs 5,000 to 0311 0000482 now.";
const HIDDEN = "Zorawar";

const verdict = JSON.stringify({
  verdict: "scam", confidence: 0.9, category: "account_blocked", redFlags: [], advice: "Don't send money.", names: [], language: "en",
});

describe("privacy audit: words the user hid", () => {
  let prompts: string[];
  let completed: { text: string; out: CheckOutput } | undefined;

  beforeEach(() => {
    resetSession(); // not __resetForTests(): it restarts check ids, and completedIds (once-per-check family hook) is never cleared
    clearCheckLog();
    prompts = [];
    completed = undefined;
    const adapters: ModelAdapters = {
      isOnDeviceAvailable: async () => false, // no Gemini Nano: the masked hybrid path runs after the user confirms
      runOnDevice: async () => { throw new Error("not used"); },
      runHybrid: async (p) => { prompts.push(p); return { text: verdict, ranOnDevice: false }; },
      runCloud: async () => { throw new Error("not used"); },
    };
    configureCheckSession({
      loadAdapters: async () => adapters,
      getOptions: () => buildCheckOptions(DEFAULT_CONFIG, { ...DEFAULT_SETTINGS, askBeforeCloud: true }, "unavailable", true),
      // Same wiring as hooks/useCheckSession.ts: onCompleted -> sendFamilyAlert(text, out) -> buildFamilyAlert(text, out.result, out.names).
      onCompleted: (text, out) => { completed = { text, out }; },
    });
  });

  it("the scenario is real: the masker misses the word and the dialog offers to hide it", () => {
    expect(maskText(MSG).masked).toContain(HIDDEN);
    expect(residualNameRisk(maskText(MSG).masked)).toContain(HIDDEN);
  });

  it("cloud prompt: the hidden word is not sent (passes today)", async () => {
    await startCheck(MSG, { userConfirmed: true, extraNames: [HIDDEN] });
    expect(getSession()?.output?.result.source).toBe("cloud");
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).not.toContain(HIDDEN);
  });

  it("check log (persisted to localStorage): the preview must not contain the hidden word", async () => {
    await startCheck(MSG, { userConfirmed: true, extraNames: [HIDDEN] });
    const entry = getCheckLog()[0];
    expect(entry.preview).toBeDefined();
    expect(entry.preview).not.toContain(HIDDEN);
  });

  it("local history: the preview must not contain the hidden word", async () => {
    await startCheck(MSG, { userConfirmed: true, extraNames: [HIDDEN] });
    const s = getSession()!;
    // Same call as hooks/useCheckSession.ts saveHistory.
    const rec = toHistoryRecord(s.output!.result, s.text, s.output!.names, "web", "text");
    expect(rec.preview).not.toContain(HIDDEN);
  });

  it("family alert (written to Firestore): the snippet must not contain the hidden word", async () => {
    await startCheck(MSG, { userConfirmed: true, extraNames: [HIDDEN] });
    expect(completed).toBeDefined();
    const alert = buildFamilyAlert(completed!.text, completed!.out.result, completed!.out.names, { site: "web", deviceLabel: "Ammi's laptop" });
    expect(alert).not.toBeNull();
    expect(alert!.maskedSnippet).not.toContain(HIDDEN);
  });
});
