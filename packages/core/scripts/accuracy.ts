// Stage-0 accuracy and PII masking recall over all fixtures.
// Run: pnpm --filter @scamshield/core accuracy
//  or: node --experimental-strip-types --no-warnings scripts/accuracy.ts
import { fixtures, redteam } from "../test/harness.ts";
import { stage0Verdict } from "../src/heuristics.ts";
import { evaluateStage0, evaluateMasking, LABELS, pct } from "../test/eval.ts";

const e = evaluateStage0(fixtures);
const counts = (key: "label" | "lang" | "category", filter = (_: (typeof fixtures)[number]) => true) => {
  const c: Record<string, number> = {};
  for (const f of fixtures.filter(filter)) { const k = String(f[key] ?? "?"); c[k] = (c[k] ?? 0) + 1; }
  return Object.entries(c).map(([k, v]) => `${k} ${v}`).join(", ");
};

console.log(`Fixtures: ${fixtures.length} (${counts("label")})`);
console.log(`Languages: ${counts("lang")}`);
console.log(`Scam/suspicious categories: ${counts("category", (f) => f.label !== "safe")}`);
console.log("");
console.log("Stage 0 (rules only) confusion matrix — rows: actual, columns: predicted");
const pad = (s: string | number, n = 12) => String(s).padEnd(n);
console.log(pad("") + LABELS.map((l) => pad(l)).join(""));
for (const a of LABELS) console.log(pad(a) + LABELS.map((p) => pad(e.matrix[a][p])).join(""));
console.log("");
for (const c of LABELS) console.log(`${pad(c)} precision ${pct(e.perClass[c].precision)}  recall ${pct(e.perClass[c].recall)}`);
console.log(`not-safe     precision ${pct(e.flagged.precision)}  recall ${pct(e.flagged.recall)}`);
console.log(`Exact label: ${e.exact}/${e.total} = ${pct(e.exact / e.total)}`);
console.log(`Right direction: ${e.directionCorrect}/${e.total} = ${pct(e.directionCorrect / e.total)} (target >= 90%)`);
if (e.misses.length) console.log(`Wrong direction: ${e.misses.map((m) => `${m.id} (${m.label} -> ${m.predicted})`).join(", ")}`);

const m = evaluateMasking(fixtures);
console.log("");
console.log(`PII masking recall without the model (local detector only): ${m.masked}/${m.items} = ${pct(m.masked / m.items)}`);
if (m.leaked.length) console.log(`Leaked: ${m.leaked.map((l) => `${l.id}:${l.pii}`).join(", ")}`);

// Red team (RT1): test/fixtures/redteam.json, scams typed the way people type + tricky safe messages.
// Gates: every scam at least "Check first" from the rules alone, no safe message a "scam".
const r = evaluateStage0(redteam);
const rm = evaluateMasking(redteam);
const tricky = redteam.filter((f) => f.label === "safe" && stage0Verdict(f.text) === "suspicious");
console.log("");
console.log(`Red team: ${redteam.length} (${redteam.filter((f) => f.label === "scam").length} scam, ${redteam.filter((f) => f.label === "safe").length} safe)`);
console.log(pad("") + LABELS.map((l) => pad(l)).join(""));
for (const a of ["scam", "safe"] as const) console.log(pad(a) + LABELS.map((p) => pad(r.matrix[a][p])).join(""));
console.log(`Red-team scams at least "Check first": ${r.matrix.scam.scam + r.matrix.scam.suspicious}/${r.matrix.scam.scam + r.matrix.scam.suspicious + r.matrix.scam.safe}; called "Scam": ${r.matrix.scam.scam}`);
console.log(`Red-team safes called "Scam": ${r.matrix.safe.scam}; "Check first": ${tricky.length}${tricky.length ? ` (${tricky.map((f) => f.id).join(", ")})` : ""}`);
if (r.misses.length) console.log(`Wrong direction: ${r.misses.map((x) => `${x.id} (${x.label} -> ${x.predicted})`).join(", ")}`);
console.log(`Red-team PII masking: ${rm.masked}/${rm.items}`);

if (e.directionCorrect / e.total < 0.9 || m.leaked.length || r.matrix.scam.safe || r.matrix.safe.scam || rm.leaked.length) process.exitCode = 1;
