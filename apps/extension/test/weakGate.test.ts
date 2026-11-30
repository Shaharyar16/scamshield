// Real WhatsApp false alarm (2026-11-30): "Sir ka abhi reply aya come at 2" got a "Check first" card. Belt and braces
// in the content script: no card without a real risk signal, whatever the check answered.
import { describe, expect, it } from "vitest";
import type { CheckResult } from "@scamshield/core";
import { gateVerdict, hasRealRisk } from "../src/content/quickLook.ts";

const base: CheckResult = {
  verdict: "suspicious", confidence: 0.95, category: "other", redFlags: [{ quote: "abhi", reason: "Rushes you." }], advice: "x",
  source: "on-device", latencyMs: 10, stage: 1, language: "roman_urdu", signals: ["urgency"],
} as CheckResult;

describe("weak signs never get a card", () => {
  it("the reported message: a model 'Check first' becomes safe, nothing underlined", () => {
    const t = "Sir ka abhi reply aya come at 2";
    expect(hasRealRisk(t)).toBe(false);
    const g = gateVerdict(base, t);
    expect(g.verdict).toBe("safe");
    expect(g.redFlags).toEqual([]);
  });

  it("ordinary group chat with urgency / OTP / bank words stays safe", () => {
    for (const t of ["jaldi aao", "abhi call karo", "OTP aya?", "meeting now", "urgent: assignment due today", "bank band hai aaj", "ابھی آ رہا ہوں"]) {
      expect(gateVerdict({ ...base, verdict: "scam" }, t).verdict, t).toBe("safe");
    }
  });

  it("a real risk sign keeps the card", () => {
    for (const t of ["ammi foran 6000 bhej dein", "you have won 25 thousand from BISP. Whatsapp us at 0300 0000123", "jo code aya hai wo bata do"]) {
      expect(gateVerdict(base, t).verdict, t).toBe("suspicious");
    }
    expect(gateVerdict(base, "jaldi aao", ["jaldi aao"]).verdict, "a Remote Config keyword counts").toBe("suspicious");
  });
});
