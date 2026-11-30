import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REPORT_DOC_KEYS } from "@scamshield/core";
import { addHiddenWord, makeDraft, mapReportError, REPORTED_KEY, submitReport, type ReportWriter } from "./reports";

const S04 =
  "Ammi, it's me Bilal. My phone fell in water, this is my new number 0321 0000917. I'm at the hospital, please send Rs 35,000 to 0110 0000 4455 right now.";
const S06 =
  "Your parcel is held at customs. Pay Rs 1,450 within 24 hours to release it or it will be returned to sender. Pay here: tcs-delivery-pk.online/pay";
const S07 = "Work from home and earn Rs 3,000 daily just by liking videos! Limited seats. Registration fee only Rs 500. Reply YES to join.";

function memStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
  };
}

function spyWriter(uid: string | null = "anon-uid") {
  const docs: Record<string, unknown>[] = [];
  const writer: ReportWriter = {
    uid: async () => uid,
    add: vi.fn(async (d: Record<string, unknown>) => {
      docs.push(d);
      return `doc${docs.length}`;
    }),
  };
  return { writer, docs };
}

const norm = (s: string) => s.replace(/[\s-]/g, "").toLowerCase();

describe("report drafts", () => {
  it("masks s04 so no private value is visible", () => {
    const d = makeDraft(S04, ["Bilal"], [], { category: "family_emergency", language: "en" })!;
    for (const pii of ["Bilal", "0321 0000917", "0110 0000 4455"]) expect(norm(d.maskedText)).not.toContain(norm(pii));
    expect(d.hasLongNumber).toBe(false);
  });

  it("hides a word the user types", () => {
    const words = addHiddenWord([], " YES ");
    const d = makeDraft(S07, [], words, { category: "fake_job", language: "en" })!;
    expect(d.maskedText).toContain("Reply [PERSON_1] to join");
    expect(addHiddenWord(words, "yes")).toEqual(["YES"]);
    expect(addHiddenWord(words, "a")).toEqual(["YES"]);
  });

  it("maps Firebase error codes", () => {
    expect(mapReportError({ code: "permission-denied" })).toBe("permission-denied");
    expect(mapReportError({ code: "unavailable" })).toBe("offline");
    expect(mapReportError({ code: "unauthenticated" })).toBe("unauthenticated");
    expect(mapReportError(new Error("x"))).toBe("error");
  });
});

describe("submitReport", () => {
  beforeEach(() => vi.stubGlobal("localStorage", memStorage()));
  afterEach(() => vi.unstubAllGlobals());

  it("writes exactly the rule keys (minus createdAt, which the writer adds) and nothing raw", async () => {
    const d = makeDraft(S04, ["Bilal"], [], { category: "family_emergency", language: "en" })!;
    const { writer, docs } = spyWriter();
    const r = await submitReport(d, "whatsapp", writer);
    expect(r).toEqual({ ok: true, id: "doc1" });
    expect(Object.keys(docs[0]).sort()).toEqual(REPORT_DOC_KEYS.filter((k) => k !== "createdAt").sort());
    expect(JSON.stringify(docs[0])).not.toContain("Bilal");
    expect(docs[0].uid).toBe("anon-uid");
  });

  it("writes s06 once; the second time is a duplicate", async () => {
    const d = makeDraft(S06, [], [], { category: "courier_fee", language: "en" })!;
    const { writer } = spyWriter();
    expect(await submitReport(d, "sms", writer)).toMatchObject({ ok: true, id: "doc1" });
    expect(await submitReport(d, "sms", writer)).toEqual({ ok: true, duplicate: true });
    expect(writer.add).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem(REPORTED_KEY)!)).toHaveLength(1);
  });

  it("refuses long numbers, offline and signed-out without writing", async () => {
    const { writer } = spyWriter();
    const bad = { maskedText: "call 0321 000 0917", category: "other" as const, language: "en" as const, hasLongNumber: true };
    expect(await submitReport(bad, "web", writer)).toEqual({ ok: false, code: "permission-denied" });
    const d = makeDraft(S06, [], [], { category: "courier_fee", language: "en" })!;
    expect(await submitReport(d, "web", writer, { online: false })).toEqual({ ok: false, code: "offline" });
    expect(await submitReport(d, "web", spyWriter(null).writer)).toEqual({ ok: false, code: "unauthenticated" });
    expect(writer.add).not.toHaveBeenCalled();
  });

  it("maps a rules rejection and does not remember it", async () => {
    const d = makeDraft(S06, [], [], { category: "courier_fee", language: "en" })!;
    const writer: ReportWriter = { uid: async () => "u", add: async () => Promise.reject({ code: "permission-denied" }) };
    expect(await submitReport(d, "web", writer)).toEqual({ ok: false, code: "permission-denied" });
    expect(localStorage.getItem(REPORTED_KEY)).toBeNull();
  });

  it("gives up when the write never comes back", async () => {
    const d = makeDraft(S06, [], [], { category: "courier_fee", language: "en" })!;
    const writer: ReportWriter = { uid: async () => "u", add: () => new Promise(() => {}) };
    expect(await submitReport(d, "web", writer, { timeoutMs: 10 })).toEqual({ ok: false, code: "offline" });
  });

  it("gives up when sign-in never comes back (ad blocker blocking Firebase)", async () => {
    const d = makeDraft(S06, [], [], { category: "courier_fee", language: "en" })!;
    const writer: ReportWriter = { uid: () => new Promise(() => {}), add: async () => "x" };
    expect(await submitReport(d, "web", writer, { timeoutMs: 10 })).toEqual({ ok: false, code: "offline" });
  });
});
