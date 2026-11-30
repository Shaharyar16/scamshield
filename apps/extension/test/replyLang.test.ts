// QA8B-P2-09: the cloud second opinion is asked to answer in the UI language (masked text either way).
import { describe, expect, it } from "vitest";
import type { ModelAdapters } from "@scamshield/core";
import { createOffscreenHandler } from "../src/offscreen/handler.ts";

const SCAM = "Mubarak ho! Aap ka BISP inaam 25,000 nikla hai. Fee 500 bhej kar claim karein: http://bisp-inaam.site";
const base = { modelStatus: async () => "available" as const, cloudStatus: async () => ({ auth: true, appCheck: true }), online: () => true };

function adapters(prompts: string[]): ModelAdapters {
  return {
    isOnDeviceAvailable: async () => true,
    runOnDevice: async () => ({ text: JSON.stringify({ verdict: "scam", confidence: 0.9, category: "fake_prize", redFlags: [], advice: "Don’t pay.", names: [], language: "en" }) }),
    runHybrid: async () => { throw new Error("never"); },
    runCloud: async (prompt: string) => {
      prompts.push(prompt);
      return { text: JSON.stringify({ verdict: "scam", confidence: 0.9, category: "fake_prize", title: "t", explanation: "e", steps: ["s"], reportTo: ["r"] }) };
    },
  };
}

describe("second opinion language", () => {
  for (const [uiLang, needle] of [["ur", "simple everyday Urdu"], ["en", "in plain English"]] as const) {
    it(`asks for ${uiLang}`, async () => {
      const prompts: string[] = [];
      const h = createOffscreenHandler({ adapters: adapters(prompts), ...base });
      const settings = { askBeforeCloud: false, uiLang };
      await h.handle({ target: "offscreen", type: "offscreen:check", id: "m", text: SCAM, site: "whatsapp", settings });
      await h.handle({ target: "offscreen", type: "offscreen:explain", id: "m", userAsked: true, settings });
      expect(prompts.length).toBeGreaterThan(0);
      expect(prompts.at(-1)).toContain(needle);
    });
  }
});
