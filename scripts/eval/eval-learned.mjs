// Evaluates the learned first check against the rules and applies the ship gate (task 9.2b).
//
//   node scripts/eval/eval-learned.mjs
//
// Held-out sets (never trained on): all 120 fixtures, the whole red-team set, the UCI test split and the PK test
// templates. "Flagged" = any verdict other than "safe" (scam or "Check first"). Positive label = scam / spam /
// suspicious. Rules = stage0Verdict (the quick look alone). Blend = rules, except a rules "safe" becomes
// "suspicious" when the learned score >= the model threshold (blendLearned). The blend can never make "scam".
//
// Ship gate (both must hold):
//   1. the blend's F1 on all held-out sets together is higher than the rules';
//   2. ZERO extra false alarms on fixtures + red team: no safe message there may go from "safe" to "scam" (impossible
//      by construction) OR to "Check first" because of the learned score.
// Writes: model.json "ships", docs/eval/learned-eval.json, packages/core/test/golden/learned.json (Kotlin parity).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { learnedScoreWith, learnedTokens, learnedCounts, blendLearned } from "../../packages/core/src/learned.ts";
import { stage0Verdict, analyzeHeuristics } from "../../packages/core/src/heuristics.ts";
import { loadAll, root } from "./learned-data.mjs";

const modelPath = join(root, "packages", "core", "src", "learned", "model.json");
const model = JSON.parse(readFileSync(modelPath, "utf8"));
const T = model.threshold;
const { uci, pk, fixtures, redteam } = loadAll();

const slices = {
  fixtures,
  redteam,
  "uci-test": uci.filter((m) => m.split === "test"),
  "pk-test": pk.filter((m) => m.split === "test"),
};

const rows = {};
for (const [name, ms] of Object.entries(slices)) {
  rows[name] = ms.map((m) => {
    const s = learnedScoreWith(model, m.text).score;
    const rules = stage0Verdict(m.text);
    const sig = analyzeHeuristics(m.text).signals;
    // Exploratory only (chosen AFTER seeing the first results, so not a clean held-out number and not used by the
    // gate): no lift when stage 0 recognised a genuine notice (safety_notice / reassurance).
    const guarded = sig.includes("safety_notice") || sig.includes("reassurance") ? rules : blendLearned(rules, s, true, T).verdict;
    return { m, s, rules, blend: blendLearned(rules, s, true, T).verdict, guarded, learned: s >= T ? "suspicious" : "safe" };
  });
}

function metrics(rs, key) {
  let tp = 0, fp = 0, fn = 0, tn = 0, safeToScam = 0, safeToCheck = 0;
  for (const r of rs) {
    const v = r[key];
    const flagged = v !== "safe";
    if (r.m.y && flagged) tp++; else if (r.m.y) fn++; else if (flagged) fp++; else tn++;
    if (!r.m.y && v === "scam") safeToScam++;
    if (!r.m.y && v === "suspicious") safeToCheck++;
  }
  const precision = tp + fp ? tp / (tp + fp) : 1;
  const recall = tp + fn ? tp / (tp + fn) : 1;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return { n: rs.length, pos: tp + fn, neg: fp + tn, tp, fp, fn, tn, precision, recall, f1, safeToScam, safeToCheck };
}

const pct = (x) => `${(100 * x).toFixed(1)}%`;
const report = { threshold: T, version: model.version, slices: {} };
const all = Object.values(rows).flat();
for (const [name, rs] of [...Object.entries(rows), ["ALL held-out", all]]) {
  report.slices[name] = { rules: metrics(rs, "rules"), blend: metrics(rs, "blend"), learnedOnly: metrics(rs, "learned"), guardedBlendExploratory: metrics(rs, "guarded") };
}

console.log(`threshold ${T}  model ${model.version}`);
console.log("| set | n (pos/neg) | rules P / R / F1 | blend P / R / F1 | learned-only P / R / F1 | safe->scam rules/blend | safe->check first rules/blend |");
console.log("|---|---|---|---|---|---|---|");
for (const [name, s] of Object.entries(report.slices)) {
  const f = (x) => `${pct(x.precision)} / ${pct(x.recall)} / ${pct(x.f1)}`;
  console.log(`| ${name} | ${s.rules.n} (${s.rules.pos}/${s.rules.neg}) | ${f(s.rules)} | ${f(s.blend)} | ${f(s.learnedOnly)} | ${s.rules.safeToScam} / ${s.blend.safeToScam} | ${s.rules.safeToCheck} / ${s.blend.safeToCheck} |`);
}

console.log("\nExploratory guarded blend (post hoc, not used by the gate): set | P / R / F1 | safe->check first");
for (const [name, x] of Object.entries(report.slices)) console.log(`| ${name} | ${pct(x.guardedBlendExploratory.precision)} / ${pct(x.guardedBlendExploratory.recall)} / ${pct(x.guardedBlendExploratory.f1)} | ${x.guardedBlendExploratory.safeToCheck} |`);

// Failures, for LEARNED.md.
const fr = [...rows.fixtures, ...rows.redteam];
const extraAlarms = fr.filter((r) => !r.m.y && r.rules === "safe" && r.blend !== "safe");
const caught = all.filter((r) => r.m.y && r.rules === "safe" && r.blend !== "safe");
const learnedMissFR = fr.filter((r) => r.m.y && r.s < T);
const learnedFalseFR = fr.filter((r) => !r.m.y && r.s >= T);
const show = (rs, n = 12) => rs.slice(0, n).map((r) => `  ${r.m.id} [${r.m.label}] s=${r.s.toFixed(3)} rules=${r.rules}: ${r.m.text.slice(0, 110).replace(/\n/g, " ")}`).join("\n");
console.log(`\nextra false alarms from the blend on fixtures + red team: ${extraAlarms.length}\n${show(extraAlarms)}`);
console.log(`\nscams the rules missed that the blend caught (all held-out): ${caught.length} (${caught.filter((r) => r.m.source === "uci").length} UCI, ${caught.filter((r) => r.m.source === "pk").length} PK, ${caught.filter((r) => r.m.source === "fixtures" || r.m.source === "redteam").length} fixtures/red team)\n${show(caught.filter((r) => r.m.source !== "uci"))}`);
console.log(`\nlearned-only misses on fixtures + red team (score < ${T}): ${learnedMissFR.length}\n${show(learnedMissFR)}`);
console.log(`\nlearned-only false alarms on fixtures + red team (safe, score >= ${T}): ${learnedFalseFR.length}\n${show(learnedFalseFR)}`);
const byLang = {};
for (const r of fr) { const k = `${r.m.lang}:${r.m.y ? "pos" : "neg"}`; (byLang[k] ??= { n: 0, hit: 0 }).n++; if ((r.s >= T) === !!r.m.y) byLang[k].hit++; }
console.log(`\nlearned-only correct on fixtures + red team by language: ${Object.entries(byLang).map(([k, v]) => `${k} ${v.hit}/${v.n}`).join(", ")}`);

// ---- gate ----
const A = report.slices["ALL held-out"];
const extraScam = fr.filter((r) => !r.m.y && r.rules !== "scam" && r.blend === "scam").length;
const beats = A.blend.f1 > A.rules.f1;
const ships = beats && extraScam === 0 && extraAlarms.length === 0;
report.gate = { blendF1: A.blend.f1, rulesF1: A.rules.f1, beatsRules: beats, extraSafeToScamFixturesRedteam: extraScam, extraSafeToCheckFirstFixturesRedteam: extraAlarms.length, extraAlarmIds: extraAlarms.map((r) => r.m.id), ships };
console.log(`\nGATE: blend F1 ${pct(A.blend.f1)} vs rules ${pct(A.rules.f1)} (${beats ? "beats" : "does not beat"}); extra safe->scam on fixtures+red team ${extraScam}; extra safe->check first ${extraAlarms.length} => ${ships ? "SHIPS (blend on)" : "EVALUATION ONLY (blend off)"}`);

model.ships = ships;
writeFileSync(modelPath, JSON.stringify({ version: model.version, buckets: model.buckets, bias: model.bias, threshold: model.threshold, ships, idf: model.idf, w: model.w }) + "\n");
writeFileSync(join(root, "docs", "eval", "learned-eval.json"), JSON.stringify(report, null, 1) + "\n");

// ---- Kotlin parity golden ----
const EDGE = [
  "", "   ", "OK", "ok see you at 5",
  "HELLO World ÄÖÜ İstanbul ΣΑΣ",
  "Call 0300-0000123 now!!! Rs.5,000 / ۵۰۰۰ / ٥٠٠٠",
  "آپ کا انعام ۵۰ ہزار ہے", "آپ كا انعام ي ى ك", "مُبارَک ہو، آپ جیت گئے۔", "بـــلاک", "zero​width‌join﻿bom­soft",
  "emoji 🎉🎁 prize 💰 win", "bisp-inaam.site/claim?x=1&y=2", "MixEd آپ کا Account BLOCKED ہو گیا",
  "a".repeat(2500), Array.from({ length: 450 }, (_, i) => `w${i % 7}`).join(" "),
];
const entry = (id, text) => {
  const r = learnedScoreWith(model, text);
  return { id, text, tokens: learnedTokens(text), buckets: learnedCounts(text, model.buckets).counts.size, score: Number(r.score.toFixed(6)),
    top: r.top.map((t) => ({ text: t.text, kind: t.kind, weight: Number(t.weight.toFixed(6)) })) };
};
const golden = {
  note: "Learned first check parity golden (task 9.2b). Written by scripts/eval/eval-learned.mjs from packages/core/src/learned.ts. Kotlin must produce identical tokens and buckets, and score / top weights within 1e-6.",
  modelVersion: model.version, threshold: model.threshold, ships,
  entries: [...EDGE.map((t, i) => entry(`edge-${i + 1}`, t)), ...fixtures.map((f) => entry(f.id, f.text)), ...redteam.map((f) => entry(f.id, f.text))],
};
mkdirSync(join(root, "packages", "core", "test", "golden"), { recursive: true });
writeFileSync(join(root, "packages", "core", "test", "golden", "learned.json"), JSON.stringify(golden, null, 1) + "\n");
console.log(`wrote golden (${golden.entries.length} entries), learned-eval.json, model.json ships=${ships}`);
