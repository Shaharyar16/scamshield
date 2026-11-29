import { describe, expect, it, vi } from "vitest";
import { CloudQuotaExhausted, isQuotaError, safeModelName, withQuotaFallback } from "./cloudFallback";

const quota = (daily = false) =>
  Object.assign(new Error(`[429 ] RESOURCE_EXHAUSTED: Quota exceeded for metric generate_content_free_tier_requests${daily ? ", limit: 20 per day" : ""}`), {
    status: 429,
  });

/** Fake cloud model: answers per model name, records what each one received. */
function fakeModels(behaviour: Record<string, "ok" | "quota" | "daily" | "boom">) {
  const calls: Array<[string, string]> = [];
  const run = (prompt: string) =>
    vi.fn(async (model: string) => {
      calls.push([model, prompt]);
      const b = behaviour[model];
      if (b === "quota") throw quota();
      if (b === "daily") throw quota(true);
      if (b === "boom") throw new Error("network down");
      return `answer from ${model}`;
    });
  return { calls, run };
}

const MASKED = "Masked: send Rs 35,000 to [ACCOUNT_1] now, it's [PERSON_1].";

describe("cloud quota fallback", () => {
  it("uses the primary model when it answers", async () => {
    const f = fakeModels({ deep: "ok", fast: "ok" });
    const r = await withQuotaFallback("deep", "fast", f.run(MASKED));
    expect(r).toEqual({ value: "answer from deep", model: "deep", fellBack: false });
    expect(f.calls).toHaveLength(1);
  });

  it("retries once with the fast model on a 429, with the same masked prompt", async () => {
    const f = fakeModels({ deep: "daily", fast: "ok" });
    const r = await withQuotaFallback("deep", "fast", f.run(MASKED));
    expect(r).toMatchObject({ model: "fast", fellBack: true });
    expect(f.calls).toEqual([
      ["deep", MASKED],
      ["fast", MASKED],
    ]);
  });

  it("throws CloudQuotaExhausted (daily) when both are out of quota; the session sees a 429", async () => {
    const f = fakeModels({ deep: "daily", fast: "quota" });
    const err = await withQuotaFallback("deep", "fast", f.run(MASKED)).catch((e) => e);
    expect(err).toBeInstanceOf(CloudQuotaExhausted);
    expect(err.daily).toBe(true);
    expect(isQuotaError(err)).toBe(true);
    expect(f.calls).toHaveLength(2);
  });

  it("does not retry other errors or the same model", async () => {
    const f = fakeModels({ deep: "boom", fast: "ok" });
    await expect(withQuotaFallback("deep", "fast", f.run(MASKED))).rejects.toThrow("network down");
    expect(f.calls).toHaveLength(1);
    const g = fakeModels({ lite: "quota" });
    await expect(withQuotaFallback("lite", "lite", g.run(MASKED))).rejects.toBeInstanceOf(CloudQuotaExhausted);
    expect(g.calls).toHaveLength(1);
  });

  it("only accepts Gemini model ids from Remote Config", () => {
    expect(safeModelName("gemini-3.5-flash", "x")).toBe("gemini-3.5-flash");
    expect(safeModelName(" gpt-4 ", "gemini-3.5-flash-lite")).toBe("gemini-3.5-flash-lite");
    expect(safeModelName("", "gemini-3.5-flash-lite")).toBe("gemini-3.5-flash-lite");
  });
});
