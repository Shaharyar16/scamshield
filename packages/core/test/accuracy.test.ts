import { evaluateStage0, evaluateMasking, pct } from "./eval.ts";
import { assert, fixtures, test } from "./harness.ts";

test("fixtures: at least 110 (20+ Roman Urdu, 20+ Urdu script), invented data only, every listed PII is in the text", () => {
  assert(fixtures.length >= 110, `only ${fixtures.length} fixtures`);
  for (const lang of ["roman_urdu", "urdu"] as const) assert(fixtures.filter((f) => f.lang === lang).length >= 20, `fewer than 20 ${lang} fixtures`);
  const ids = new Set(fixtures.map((f) => f.id));
  assert(ids.size === fixtures.length, "duplicate fixture ids");
  for (const f of fixtures) {
    for (const p of f.pii ?? []) assert(f.text.includes(p), `${f.id}: pii "${p}" not in text`);
    // Invented numbers: every run of 7+ digits (ignoring spaces/dashes) contains "0000".
    const digits = f.text.replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0)).match(/\d(?:[\s-]?\d){6,}/g) ?? [];
    for (const d of digits) assert(d.replace(/\D/g, "").includes("0000"), `${f.id}: number "${d}" lacks a 0000 block`);
    if (f.label !== "safe") assert(!!f.category && f.category !== "none", `${f.id}: scam/suspicious needs a category`);
  }
});

test("stage 0 accuracy: >= 90% of fixtures in the right direction", () => {
  const e = evaluateStage0(fixtures);
  const rate = e.directionCorrect / e.total;
  console.log(`stage 0: right direction ${e.directionCorrect}/${e.total} (${pct(rate)}), exact ${e.exact}/${e.total} (${pct(e.exact / e.total)}), not-safe precision ${pct(e.flagged.precision)} recall ${pct(e.flagged.recall)}${e.misses.length ? `; misses ${e.misses.map((m) => `${m.id}:${m.label}->${m.predicted}`).join(" ")}` : ""}`);
  assert(rate >= 0.9, `stage 0 direction accuracy ${pct(rate)} < 90%`);
  assert(e.matrix.safe.scam === 0, "no safe message may be called a scam by the rules");
});

test("masking recall without the model: 100% of fixture PII", () => {
  const m = evaluateMasking(fixtures);
  console.log(`masking (local detector only): ${m.masked}/${m.items}`);
  assert(m.leaked.length === 0, `leaked: ${m.leaked.map((l) => `${l.id}:${l.pii}`).join(", ")}`);
});
