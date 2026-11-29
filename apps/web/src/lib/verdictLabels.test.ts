import { describe, expect, it } from "vitest";
import { curly } from "../components/VerdictSlip";
import { DEFAULT_NEXT_STEP, NEXT_STEP_BY_CATEGORY, SIGNAL_LABEL, headlineFor, reportLabel, signalLabels } from "./verdictLabels";

describe("one plain next step (QA3-P1-03)", () => {
  it("heads a scam with the hand-written step for its category, not the model's advice", () => {
    const r = { verdict: "scam" as const, category: "account_blocked" as const, advice: "Do not click the link; your wallet will likely be compromised.", signals: ["suspicious_domain"] };
    expect(headlineFor(r)).toBe(NEXT_STEP_BY_CATEGORY.account_blocked);
  });

  it("falls back to the generic step for an unknown category", () => {
    expect(headlineFor({ verdict: "suspicious", category: "other", advice: "Hmm." })).toBe(DEFAULT_NEXT_STEP.suspicious);
  });

  it("doesn't say 'open the link' for a details request with no link", () => {
    const r = { verdict: "suspicious" as const, category: "phishing_link" as const, advice: "x", signals: ["details_ask"] };
    expect(headlineFor(r)).toBe(DEFAULT_NEXT_STEP.suspicious);
  });

  it("keeps a safe result's own short line", () => {
    expect(headlineFor({ verdict: "safe", category: "none", advice: "Looks like a normal message." })).toBe("Looks like a normal message.");
  });

  it("labels the report button by verdict (QA3-P2-06)", () => {
    expect(reportLabel("scam")).toBe("Report this scam");
    expect(reportLabel("suspicious")).toBe("Report this message");
  });

  it("curls apostrophes inside words only", () => {
    expect(curly("Don't call, I can't talk 'now'")).toBe("Don’t call, I can’t talk 'now'");
  });

  it("never labels a low-risk link as a warning sign", () => {
    expect(signalLabels(["low_risk_link"])).toEqual([]);
    expect(signalLabels(["low_risk_link", "urgency"])).toEqual([SIGNAL_LABEL.urgency]);
  });
});
