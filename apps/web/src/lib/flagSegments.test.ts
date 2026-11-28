import { describe, expect, it } from "vitest";
import { numberFlags, segmentMessage } from "./flagSegments";
import { confidenceLabel, formatLatency, stampFor } from "./verdictLabels";

const msg =
  "Dear customer, your mobile wallet account will be BLOCKED in 2 hours due to incomplete biometric verification. " +
  "Update now: wallet-verify-pk.top/update and enter your 4-digit PIN to keep your account active.";

const flag = (quote: string, reason = "r") => ({ quote, reason });

describe("numberFlags", () => {
  it("numbers flags by order of appearance, not list order", () => {
    const out = numberFlags(msg, [flag("enter your 4-digit PIN"), flag("blocked in 2 hours"), flag("wallet-verify-pk.top/update")]);
    expect(out.map((f) => [f.flag.quote, f.n])).toEqual([
      ["blocked in 2 hours", 1],
      ["wallet-verify-pk.top/update", 2],
      ["enter your 4-digit PIN", 3],
    ]);
  });

  it("matches case-insensitively and keeps the original casing in the segment", () => {
    const segs = segmentMessage(msg, numberFlags(msg, [flag("blocked in 2 hours")]));
    expect(segs.find((s) => s.kind === "flag")?.text).toBe("BLOCKED in 2 hours");
  });

  it("puts quotes that are not in the text last, without an underline", () => {
    const out = numberFlags(msg, [flag("Sent from an ordinary number"), flag("PIN")]);
    expect(out[0]).toMatchObject({ n: 1, flag: { quote: "PIN" } });
    expect(out[1]).toMatchObject({ n: 2, start: -1 });
    expect(segmentMessage(msg, out).filter((s) => s.kind === "flag")).toHaveLength(1);
  });

  it("gives a repeated quote its next occurrence and drops it when there is none", () => {
    const text = "pay now, pay now";
    const out = numberFlags(text, [flag("pay now"), flag("pay now"), flag("pay now")]);
    expect(out.map((f) => f.start)).toEqual([0, 9, -1]);
  });

  it("never nests or overlaps marks", () => {
    const out = numberFlags(msg, [flag("account will be BLOCKED"), flag("BLOCKED in 2 hours"), flag("wallet account")]);
    const segs = segmentMessage(msg, out);
    expect(segs.map((s) => s.text).join("")).toBe(msg);
    const marked = out.filter((f) => f.start >= 0);
    for (const a of marked) for (const b of marked) if (a !== b) expect(a.end <= b.start || b.end <= a.start).toBe(true);
  });

  it("ignores empty quotes and handles an empty message", () => {
    expect(numberFlags("", [flag("x"), flag("  ")]).every((f) => f.start === -1)).toBe(true);
    expect(segmentMessage("", [])).toEqual([]);
  });
});

describe("labels", () => {
  it("maps verdicts to stamps", () => {
    expect(stampFor("scam", 0.9)).toEqual({ tone: "red", big: "Scam", small: "Very likely" });
    expect(stampFor("scam", 0.7).small).toBe("Likely");
    expect(stampFor("suspicious", 0.5).tone).toBe("amber");
    expect(stampFor("safe", 0.9).big).toBe("Looks safe");
  });
  it("labels confidence and latency", () => {
    expect(confidenceLabel(0.92)).toBe("Very sure");
    expect(confidenceLabel(0.6)).toBe("Fairly sure");
    expect(confidenceLabel(0.3)).toBe("Not sure");
    expect(formatLatency(412)).toBe("0.4 s");
    expect(formatLatency(3)).toBe("under 0.1 s");
  });
});
