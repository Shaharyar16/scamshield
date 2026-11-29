import { describe, expect, it } from "vitest";
import { isMostlyArabicScript, messageTextProps } from "./textDirection";

const URDU = "آپ کا موبائل والیٹ اکاؤنٹ دو گھنٹے میں بند ہو جائے گا۔ ابھی wallet-verify-pk.top پر جا کر اپنا 4 ہندسوں کا PIN درج کریں۔";

describe("message direction (QA6-P1-05)", () => {
  it("marks Urdu script as ur, with a link and PIN inside", () => {
    expect(isMostlyArabicScript(URDU)).toBe(true);
    expect(messageTextProps(URDU)).toEqual({ dir: "auto", lang: "ur" });
  });

  it("keeps English and Roman Urdu as they are, with dir=auto", () => {
    expect(messageTextProps("Your parcel is held at customs.")).toEqual({ dir: "auto" });
    expect(isMostlyArabicScript("Ammi mera phone kharab ho gaya, ye naya number hai")).toBe(false);
    expect(isMostlyArabicScript("0311 0000482")).toBe(false);
    expect(isMostlyArabicScript("")).toBe(false);
  });
});
