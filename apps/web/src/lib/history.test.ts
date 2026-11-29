import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CheckResult, ScamCategory, Source, Verdict } from "@scamshield/core";
import fixtures from "../../../../packages/core/test/fixtures/messages.json";
import {
  MAX_RECORDS,
  __setHistoryStoreForTests,
  deleteAll,
  deleteOne,
  filterChecks,
  listChecks,
  memoryStore,
  saveCheck,
  toHistoryRecord,
  updateCheck,
  type HistoryRecord,
  type Site,
} from "./history";

interface Fixture {
  id: string;
  label: Verdict;
  category: ScamCategory;
  lang: string;
  text: string;
  pii?: string[];
}
const FX = fixtures as Fixture[];
const fx = (id: string) => {
  const f = FX.find((x) => x.id === id);
  if (!f) throw new Error(`fixture ${id} missing`);
  return f;
};
const norm = (s: string) => s.replace(/[\s-]/g, "").toLowerCase();

/** A mocked stage-1 result whose flags quote the PII and whose reasons/advice mention it. */
function resultFor(f: Fixture, source: Source = "on-device"): CheckResult {
  const pii = f.pii ?? [];
  return {
    verdict: f.label,
    confidence: 0.9,
    category: f.category,
    redFlags: [
      ...pii.map((p) => ({ quote: p, reason: `Asks you to deal with ${p} right away` })),
      { quote: f.text.slice(0, 12), reason: "Pushes you to act fast" },
    ],
    advice: pii.length ? `Don't send anything to ${pii.join(" or ")}. Call them on a number you trust.` : "Delete it.",
    language: "en",
    source,
    latencyMs: 1234.4,
    signals: [],
    stage: 1,
  };
}

beforeEach(() => __setHistoryStoreForTests(memoryStore()));
afterEach(() => __setHistoryStoreForTests(null));

describe("toHistoryRecord privacy", () => {
  for (const id of ["s04", "s05", "s12", "s13", "s15", "n06", "n08"]) {
    it(`stores no PII for ${id}`, async () => {
      const f = fx(id);
      const names = (f.pii ?? []).filter((p) => /^[A-Za-z]+$/.test(p));
      const rec = toHistoryRecord(resultFor(f), f.text, names, "web", "text", { secondOpinion: { title: `${names[0] ?? "This"} is not who they say` } });
      await saveCheck(rec);
      const [saved] = await listChecks();
      const json = norm(JSON.stringify(saved));
      for (const p of f.pii ?? []) expect(json, `${id} leaks ${p}`).not.toContain(norm(p));
      // Quotes are raw substrings and must never be stored.
      expect(JSON.stringify(saved)).not.toContain('"quote"');
    });
  }

  it("never stores image data or text for screenshots", () => {
    const rec = toHistoryRecord(resultFor(fx("s04")), "anything at all 0321 0000917", ["Bilal"], "web", "screenshot");
    expect(rec.preview).toBe("Payment screenshot");
  });

  it("re-masks an unmasked preview passed straight to saveCheck", async () => {
    const base = toHistoryRecord(resultFor(fx("s01")), fx("s01").text, [], "web");
    await saveCheck({ ...base, preview: "Send it to 0321 0000917 or test@example.com" });
    const [saved] = await listChecks();
    expect(norm(saved.preview)).not.toContain("03210000917");
    expect(saved.preview).not.toContain("test@example.com");
  });
});

describe("preview cut", () => {
  it("never cuts inside a placeholder", () => {
    const text = "word ".repeat(39) + "0321 0000917 " + "word ".repeat(80);
    expect(text.length).toBeGreaterThan(590);
    const rec = toHistoryRecord(resultFor(fx("s01")), text, [], "web");
    expect(rec.preview).not.toMatch(/\[[A-Z_0-9]*…?$/);
    expect(rec.preview).not.toContain("[PHO…");
    expect(rec.preview.length).toBeLessThanOrEqual(201);
    expect(rec.preview).not.toContain("0000917");
  });
});

describe("filters and search", () => {
  const seed: Array<[string, Source, Site]> = [
    ["s01", "on-device", "whatsapp"],
    ["s03", "cloud", "web"],
    ["n01", "rules", "web"],
    ["u02", "on-device", "gmail"],
    ["s06", "on-device", "web"],
    ["n04", "rules", "whatsapp"],
  ];
  let rows: HistoryRecord[] = [];
  beforeEach(async () => {
    let t = 1_700_000_000_000;
    for (const [id, source, site] of seed) {
      const f = fx(id);
      await saveCheck({ ...toHistoryRecord(resultFor(f, source), f.text, [], site), createdAt: t++ });
    }
    rows = await listChecks();
    expect(rows).toHaveLength(6);
  });

  it("narrows by verdict, source and site", () => {
    expect(filterChecks(rows, { verdict: "scam" })).toHaveLength(3);
    expect(filterChecks(rows, { source: "rules" })).toHaveLength(2);
    const both = filterChecks(rows, { site: "whatsapp", verdict: "safe" });
    expect(both).toHaveLength(1);
    expect(both[0].preview).toContain("quiz");
  });

  it("files a screenshot under Check first, the stamp it showed", () => {
    const shot = { ...rows[0], kind: "screenshot" as const, verdict: "scam" as const };
    expect(filterChecks([shot], { verdict: "scam" })).toHaveLength(0);
    expect(filterChecks([shot], { verdict: "suspicious" })).toHaveLength(1);
  });

  it("lists newest first", () => {
    expect(rows[0].preview).toContain("quiz");
    expect(rows[5].preview).toContain("BISP");
  });

  it("searches preview, category label and reasons case-insensitively", async () => {
    expect(filterChecks(rows, { q: "bisp" })).toHaveLength(1);
    expect(filterChecks(rows, { q: "COURIER" }).map((r) => r.category)).toEqual(["courier_fee"]);
    expect(filterChecks(rows, { q: "pushes you" }).length).toBeGreaterThan(0);
    const f = fx("s04");
    await saveCheck(toHistoryRecord(resultFor(f), f.text, ["Bilal"], "web"));
    expect(await listChecks({ q: "Bilal" })).toHaveLength(0);
  });
});

describe("update and delete", () => {
  it("updates, deletes one and deletes all", async () => {
    const f = fx("s01");
    const a = await saveCheck(toHistoryRecord(resultFor(f), f.text, [], "web"));
    const b = await saveCheck(toHistoryRecord(resultFor(f), f.text, [], "whatsapp"));
    await updateCheck(a, { secondOpinionTitle: "A fake prize draw", stage: 2 });
    expect((await listChecks()).find((r) => r.id === a)?.secondOpinionTitle).toBe("A fake prize draw");
    await deleteOne(b);
    expect((await listChecks()).map((r) => r.id)).toEqual([a]);
    await deleteAll();
    expect(await listChecks()).toHaveLength(0);
  });
});

describe("retention", () => {
  it("keeps the newest 1000", async () => {
    const base = toHistoryRecord(resultFor(fx("n01")), fx("n01").text, [], "web");
    for (let i = 0; i <= MAX_RECORDS; i++) await saveCheck({ ...base, id: `r${i}`, createdAt: 1000 + i });
    const rows = await listChecks();
    expect(rows).toHaveLength(MAX_RECORDS);
    expect(rows.some((r) => r.id === "r0")).toBe(false);
    expect(rows[0].id).toBe(`r${MAX_RECORDS}`);
  });
});
