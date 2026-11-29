// Trains the learned first check (task 9.2b): hashed TF-IDF (word 1-2-grams + char 3-5-grams, exactly the
// features of packages/core/src/learned.ts) -> L2-regularised logistic regression, full-batch Adam, zero init.
// Deterministic: no randomness anywhere. Offline, Node only, no dependencies.
//
//   node scripts/eval/train-learned.mjs     -> packages/core/src/learned/model.json (then run eval-learned.mjs)
//
// The threshold is chosen on the validation split only (never on test, fixtures or the red-team set).
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { learnedCounts, learnedScoreWith } from "../../packages/core/src/learned.ts";
import { stage0Verdict } from "../../packages/core/src/heuristics.ts";
import { loadAll, root } from "./learned-data.mjs";

const BUCKETS = 1 << 15;
const MIN_DF = 2;
const EPOCHS = 300;
const LR = 0.05;
const LAMBDAS = [1e-5, 3e-5, 1e-4];
/** Max extra false alarms the blend may add on validation safe messages (share of all validation safe messages). */
const MAX_EXTRA_FALSE_ALARM = 0.01;

const { uci, pk, dropped } = loadAll();
const all = [...uci, ...pk];
const train = all.filter((m) => m.split === "train");
const val = all.filter((m) => m.split === "val");
console.log(`train ${train.length} (uci ${train.filter((m) => m.source === "uci").length}, pk ${train.filter((m) => m.source === "pk").length}), val ${val.length}, dropped as near-duplicates of fixtures/red team: ${dropped.length}`);

// ---- IDF on train ----
const counted = (ms) => ms.map((m) => ({ m, counts: learnedCounts(m.text, BUCKETS).counts }));
const tr = counted(train);
const df = new Float64Array(BUCKETS);
for (const { counts } of tr) for (const b of counts.keys()) df[b]++;
const idf = new Float64Array(BUCKETS);
for (let b = 0; b < BUCKETS; b++) if (df[b] >= MIN_DF) idf[b] = Math.log((1 + tr.length) / (1 + df[b])) + 1;
// Quantise now so training sees exactly the runtime features.
const idfQ = Array.from(idf, (v) => Math.round(v * 1000));

function rows(items) {
  return items.map(({ m, counts }) => {
    const keys = [...counts.keys()].filter((b) => idfQ[b] > 0).sort((a, b) => a - b);
    const xs = keys.map((b) => (1 + Math.log(counts.get(b))) * (idfQ[b] / 1000));
    const norm = Math.sqrt(xs.reduce((s, x) => s + x * x, 0)) || 1;
    return { keys, xs: xs.map((x) => x / norm), y: m.y, m };
  });
}
const R = rows(tr);

// Sample weights: each (source, label) group has the same total weight, so the small invented set counts as much
// as the much larger UCI set, and spam as much as ham.
const groups = new Map();
for (const r of R) { const k = `${r.m.source}:${r.y}`; groups.set(k, (groups.get(k) ?? 0) + 1); }
const sw = R.map((r) => R.length / (groups.size * groups.get(`${r.m.source}:${r.y}`)));

function fit(lambda) {
  const w = new Float64Array(BUCKETS);
  let bias = 0;
  const m1 = new Float64Array(BUCKETS), m2 = new Float64Array(BUCKETS);
  let mb1 = 0, mb2 = 0;
  const b1 = 0.9, b2 = 0.999, eps = 1e-8;
  const g = new Float64Array(BUCKETS);
  for (let t = 1; t <= EPOCHS; t++) {
    g.fill(0);
    let gb = 0;
    for (let i = 0; i < R.length; i++) {
      const r = R[i];
      let z = bias;
      for (let j = 0; j < r.keys.length; j++) z += w[r.keys[j]] * r.xs[j];
      const p = 1 / (1 + Math.exp(-z));
      const d = (p - r.y) * sw[i];
      gb += d;
      for (let j = 0; j < r.keys.length; j++) g[r.keys[j]] += d * r.xs[j];
    }
    const n = R.length;
    for (let b = 0; b < BUCKETS; b++) {
      if (idfQ[b] === 0) continue;
      const gg = g[b] / n + lambda * w[b];
      m1[b] = b1 * m1[b] + (1 - b1) * gg;
      m2[b] = b2 * m2[b] + (1 - b2) * gg * gg;
      w[b] -= LR * (m1[b] / (1 - b1 ** t)) / (Math.sqrt(m2[b] / (1 - b2 ** t)) + eps);
    }
    const ggb = gb / n;
    mb1 = b1 * mb1 + (1 - b1) * ggb;
    mb2 = b2 * mb2 + (1 - b2) * ggb * ggb;
    bias -= LR * (mb1 / (1 - b1 ** t)) / (Math.sqrt(mb2 / (1 - b2 ** t)) + eps);
  }
  return { w, bias };
}

const quantised = ({ w, bias }, threshold = 1) => ({
  version: "", buckets: BUCKETS, bias: Math.round(bias * 10000), idf: idfQ, w: Array.from(w, (v) => Math.round(v * 10000)), threshold, ships: false,
});

function logLoss(model, ms) {
  let s = 0;
  for (const m of ms) { const p = Math.min(1 - 1e-9, Math.max(1e-9, learnedScoreWith(model, m.text).score)); s -= m.y ? Math.log(p) : Math.log(1 - p); }
  return s / ms.length;
}

let best;
for (const lambda of LAMBDAS) {
  const q = quantised(fit(lambda));
  const loss = logLoss(q, val);
  console.log(`lambda ${lambda}: val log-loss ${loss.toFixed(4)}`);
  if (!best || loss < best.loss) best = { lambda, loss, q };
}

// ---- threshold on validation: best blend F1 with at most MAX_EXTRA_FALSE_ALARM extra false alarms ----
const vs = val.map((m) => ({ m, s: learnedScoreWith(best.q, m.text).score, rules: stage0Verdict(m.text) }));
const safeCount = vs.filter((v) => v.m.y === 0).length;
let pickT = { t: 1, f1: -1 };
for (let t = 0.5; t <= 0.99 + 1e-9; t += 0.01) {
  let tp = 0, fp = 0, fn = 0, extraFp = 0;
  for (const v of vs) {
    const flagged = v.rules !== "safe" || v.s >= t;
    if (flagged && v.m.y) tp++; else if (flagged) fp++; else if (v.m.y) fn++;
    if (v.rules === "safe" && v.s >= t && v.m.y === 0) extraFp++;
  }
  const f1 = (2 * tp) / (2 * tp + fp + fn);
  if (extraFp / safeCount <= MAX_EXTRA_FALSE_ALARM && f1 > pickT.f1 + 1e-12) pickT = { t: Number(t.toFixed(2)), f1, extraFp };
}
console.log(`threshold ${pickT.t} (val blend F1 ${pickT.f1.toFixed(4)}, extra val false alarms ${pickT.extraFp}/${safeCount})`);

const modelPath = join(root, "packages", "core", "src", "learned", "model.json");
const prevShips = existsSync(modelPath) ? JSON.parse(readFileSync(modelPath, "utf8")).ships === true : false;
const out = { ...best.q, threshold: pickT.t, ships: false, version: `tfidf-lr-${BUCKETS}-l${best.lambda}-e${EPOCHS}` };
// Key order: small fields first so a human can read the header.
const json = JSON.stringify({ version: out.version, buckets: out.buckets, bias: out.bias, threshold: out.threshold, ships: out.ships, idf: out.idf, w: out.w });
writeFileSync(modelPath, json + "\n");
console.log(`wrote ${modelPath} (${(json.length / 1024).toFixed(1)} KB, ${out.w.filter((x) => x !== 0).length} non-zero weights)${prevShips ? " - ships reset to false: run eval-learned.mjs" : ""}`);
