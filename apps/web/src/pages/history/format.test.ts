import { describe, expect, it } from "vitest";
import { SOURCE_OPTIONS, SOURCE_PHRASE, historyTitle } from "./format";

describe("historyTitle (QA4-P2-08)", () => {
  it("uses the category label for known categories, whatever the verdict", () => {
    expect(historyTitle("phishing_link", ["Has a link to a website that isn't the real one."])).toBe("Link to a fake website");
    expect(historyTitle("fake_prize", [])).toBe("Fake prize message");
    expect(historyTitle("none", [])).toBe("Ordinary message");
  });

  it("names a catch-all row by its first warning sign instead of a generic title", () => {
    expect(historyTitle("other", ["Asks for a code, PIN or password."])).toBe("Asks for a code, PIN or password");
  });

  it("falls back to the category label when there is no short warning sign", () => {
    expect(historyTitle("other", [])).toBe("Warning signs found");
    expect(historyTitle("other", ["x".repeat(61)])).toBe("Warning signs found");
  });

  it("says Quick check, not Quick look", () => {
    expect(SOURCE_OPTIONS.find((o) => o.id === "rules")?.label).toBe("Quick check");
    expect(SOURCE_PHRASE.rules).toMatch(/^quick check/);
  });
});
