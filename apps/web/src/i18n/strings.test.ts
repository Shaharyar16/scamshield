import { describe, expect, it } from "vitest";
import { STRINGS } from "./strings";
import { translate } from "./translate";
import { langParamFromUrl } from "./lang";

const en = STRINGS.en as Record<string, string>;
const ur = STRINGS.ur as Record<string, string>;
const ARABIC = /[؀-ۿ]/;
/** Keys whose Urdu is the same as English on purpose (brand names, codes, dev-only pages). */
const SAME_OK = new Set(["title.components", "swap.kind.CNIC", "swap.kind.IBAN", "judges.s5Sample", "uth.kb", "uth.acRecaptcha"]);

describe("web UI strings (Phase 9.1)", () => {
  it("has every English key in Urdu, and no extra Urdu keys", () => {
    expect(Object.keys(ur).filter((k) => !(k in en))).toEqual([]);
    expect(Object.keys(en).filter((k) => !(k in ur))).toEqual([]);
  });

  it("has a non-empty Urdu text in Urdu script for every key", () => {
    const bad = Object.keys(en).filter((k) => !SAME_OK.has(k) && (!ur[k]?.trim() || !ARABIC.test(ur[k])));
    expect(bad).toEqual([]);
  });

  it("keeps the same {slots} in both languages", () => {
    const slots = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
    const bad = Object.keys(en).filter((k) => slots(en[k]) !== slots(ur[k]));
    expect(bad).toEqual([]);
  });

  it("uses no arrows or emoji in either language", () => {
    const bad = Object.entries({ ...en, ...Object.fromEntries(Object.entries(ur).map(([k, v]) => [`ur:${k}`, v])) }).filter(([, v]) =>
      /[→←⇒]|\p{Extended_Pictographic}/u.test(v),
    );
    expect(bad).toEqual([]);
  });

  it("fills slots and falls back to English", () => {
    expect(translate("en", "check.counter", { n: "3,600" })).toBe("3,600 of 4,000 characters");
    expect(translate("ur", "check.counter", { n: "3,600" })).toContain("3,600");
  });

  it("reads ?lang= from the address", () => {
    expect(langParamFromUrl("?lang=ur")).toBe("ur");
    expect(langParamFromUrl("?lang=en&x=1")).toBe("en");
    expect(langParamFromUrl("?lang=fr")).toBeUndefined();
    expect(langParamFromUrl("")).toBeUndefined();
  });
});
