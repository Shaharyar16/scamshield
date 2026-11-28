// Stage-0 accuracy and PII masking recall over all fixtures.
// Run: pnpm --filter @scamshield/core accuracy
//  or: node --experimental-strip-types --no-warnings scripts/accuracy.ts
import { fixtures } from "../test/harness.ts";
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
console.log(`Right direction: ${e.directionCorrect}/${e.total} = ${pct(e.directionCorrect / e.total)} (target >= 85%)`);
if (e.misses.length) console.log(`Wrong direction: ${e.misses.map((m) => `${m.id} (${m.label} -> ${m.predicted})`).join(", ")}`);

const m = evaluateMasking(fixtures);
console.log("");
console.log(`PII masking recall without the model (local detector only): ${m.masked}/${m.items} = ${pct(m.masked / m.items)}`);
if (m.leaked.length) console.log(`Leaked: ${m.leaked.map((l) => `${l.id}:${l.pii}`).join(", ")}`);
if (e.directionCorrect / e.total < 0.85 || m.leaked.length) process.exitCode = 1;
