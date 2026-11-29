// Task 9.2b: the learned first check (TF-IDF + logistic regression, trained offline by scripts/eval/train-learned.mjs).
// Determinism, the Kotlin parity golden, model size, tokeniser contract, the ship gate and "local only".
import { readFileSync, statSync } from "node:fs";
import {
  learnedCheck, learnedScore, learnedScoreWith, learnedTokens, learnedFeatures, learnedBucket, learnedCounts, normalizeForLearned,
  blendLearned, LEARNED_MODEL, LEARNED_SHIPS, LEARNED_THRESHOLD, LEARNED_MAX_CHARS, LEARNED_MAX_TOKENS, type LearnedModel,
} from "../src/learned.ts";
import { applyLearned, checkMessage, rulesOnlyVerdict } from "../src/router.ts";
import { analyzeHeuristics, stage0Verdict } from "../src/heuristics.ts";
import type { CheckResult, Verdict } from "../src/types.ts";
import { assert, eq, fixtures, recorder, redteam, test } from "./harness.ts";

const modelUrl = new URL("../src/learned/model.json", import.meta.url);
const golden = JSON.parse(readFileSync(new URL("./golden/learned.json", import.meta.url), "utf8")) as {
  modelVersion: string; threshold: number; ships: boolean;
  entries: { id: string; text: string; tokens: string[]; buckets: number; score: number; top: { text: string; kind: string; weight: number }[] }[];
};
const evalReport = JSON.parse(readFileSync(new URL("../../../docs/eval/learned-eval.json", import.meta.url), "utf8")) as {
  gate: { ships: boolean; beatsRules: boolean; extraSafeToScamFixturesRedteam: number; extraSafeToCheckFirstFixturesRedteam: number };
};
const RANK: Record<Verdict, number> = { safe: 0, suspicious: 1, scam: 2 };

test("learned: model.json is under 500 KB, well formed, power-of-two buckets", () => {
  const size = statSync(modelUrl).size;
  assert(size < 500 * 1024, `model.json is ${size} bytes`);
  const m = LEARNED_MODEL;
  assert(m.buckets > 0 && (m.buckets & (m.buckets - 1)) === 0, "buckets is a power of two");
  eq(m.idf.length, m.buckets, "idf length");
  eq(m.w.length, m.buckets, "w length");
  assert(m.idf.every((x) => Number.isInteger(x) && x >= 0) && m.w.every(Number.isInteger) && Number.isInteger(m.bias), "integer-quantised");
  assert(m.threshold >= 0.5 && m.threshold < 1, `threshold ${m.threshold}`);
});

test("learned: scores are deterministic and in 0..1", () => {
  for (const f of [...fixtures, ...redteam].slice(0, 80)) {
    const a = learnedScore(f.text);
    const b = learnedScore(f.text);
    eq(a, b, `${f.id}: same score twice`);
    assert(a >= 0 && a <= 1, `${f.id}: score ${a}`);
  }
  assert(learnedScore("") > 0 && learnedScore("") < 1, "empty text gets the bias score");
});

test("learned: the parity golden matches the bundled model (tokens, buckets, score to 6 dp, top n-grams)", () => {
  eq(golden.modelVersion, LEARNED_MODEL.version, "golden written for this model (rerun scripts/eval/eval-learned.mjs)");
  eq(golden.threshold, LEARNED_THRESHOLD, "threshold");
  eq(golden.ships, LEARNED_SHIPS, "ships");
  assert(golden.entries.length >= fixtures.length + redteam.length, "golden covers every fixture and red-team message");
  for (const g of golden.entries) {
    eq(JSON.stringify(learnedTokens(g.text)), JSON.stringify(g.tokens), `${g.id}: tokens`);
    eq(learnedCounts(g.text, LEARNED_MODEL.buckets).counts.size, g.buckets, `${g.id}: bucket count`);
    const r = learnedCheck(g.text);
    eq(Number(r.score.toFixed(6)), g.score, `${g.id}: score`);
    eq(JSON.stringify(r.top.map((t) => ({ text: t.text, kind: t.kind, weight: Number(t.weight.toFixed(6)) }))), JSON.stringify(g.top), `${g.id}: top`);
  }
});

test("learned: tokeniser contract (ASCII-only lower-casing, digits to 0, Urdu letter folding, dropped marks)", () => {
  eq(normalizeForLearned("HeLLo ÄÖ İ"), "hello ÄÖ İ", "only A-Z lower-cased");
  eq(normalizeForLearned("Rs 5,000 ۵۰ ٥٠"), "rs 0,000 00 00", "every digit becomes 0");
  eq(normalizeForLearned("كيى"), "کیی", "Arabic kaf/yeh/alef maksura fold to Urdu forms");
  eq(normalizeForLearned("مُبارَک بـــلاک"), "مبارک بلاک", "harakat and tatweel dropped");
  eq(normalizeForLearned("a​b‌c﻿d­e"), "abcde", "zero-width, BOM and soft hyphen dropped");
  eq(JSON.stringify(learnedTokens("bisp-inaam.site/claim?x=1")), JSON.stringify(["bisp", "inaam", "site", "claim", "x", "0"]), "punctuation splits");
  eq(JSON.stringify(learnedTokens("آپ کا انعام، جیت گئے۔")), JSON.stringify(["آپ", "کا", "انعام", "جیت", "گئے"]), "Urdu punctuation splits");
  eq(JSON.stringify(learnedTokens("win 🎉prize")), JSON.stringify(["win", "prize"]), "emoji split tokens");
  eq(learnedTokens("a".repeat(LEARNED_MAX_CHARS + 500))[0].length, LEARNED_MAX_CHARS, "text cut at 2000 code units");
  eq(learnedTokens(Array.from({ length: 450 }, () => "w").join(" ")).length, LEARNED_MAX_TOKENS, "at most 400 tokens");
  eq(JSON.stringify(learnedFeatures(["ab", "c"])),
    JSON.stringify(["w|ab", "w|c", "b|ab c", "c| ab", "c|ab ", "c| ab ", "c| c "]), "feature order: words, pairs, char 3-5-grams of ' t '");
  eq(learnedBucket("w|prize", 1 << 15), (() => { let h = 0x811c9dc5; for (const ch of "w|prize") h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193); return (h >>> 0) & 0x7fff; })(), "FNV-1a bucket");
});

test("learned: a tiny hand-built model scores exactly as the contract says", () => {
  const buckets = 8;
  const idf = Array(buckets).fill(0);
  const w = Array(buckets).fill(0);
  const b = learnedBucket("w|prize", buckets);
  idf[b] = 2000; w[b] = 30000;
  const m: LearnedModel = { version: "t", buckets, bias: -10000, idf, w, threshold: 0.5, ships: false };
  // Only the "w|prize" bucket is in the model (other features fall in other buckets unless they collide).
  const { counts } = learnedCounts("prize", buckets);
  const keys = [...counts.keys()].filter((k) => idf[k] > 0);
  eq(keys.length, 1, "one bucket in the model");
  const x = (1 + Math.log(counts.get(b) ?? 1)) * 2;
  const z = -1 + 3 * (x / Math.sqrt(x * x));
  eq(learnedScoreWith(m, "prize").score, 1 / (1 + Math.exp(-z)), "score");
  eq(learnedScoreWith(m, "").score, 1 / (1 + Math.exp(1)), "no features: sigmoid(bias)");
});

test("learned: the ship gate decision in model.json matches docs/eval/learned-eval.json (currently evaluation only)", () => {
  eq(LEARNED_SHIPS, evalReport.gate.ships, "model.json ships = eval gate");
  eq(evalReport.gate.extraSafeToScamFixturesRedteam, 0, "the blend can never add safe->scam");
  if (!LEARNED_SHIPS) assert(!evalReport.gate.beatsRules || evalReport.gate.extraSafeToCheckFirstFixturesRedteam > 0, "closed gate has a recorded reason");
});

test("learned: blendLearned only ever lifts safe -> suspicious, and only with the gate open", () => {
  const T = LEARNED_THRESHOLD;
  for (const v of ["safe", "suspicious", "scam"] as Verdict[]) {
    for (const s of [0, T - 0.01, T, 0.999]) {
      eq(blendLearned(v, s, false).verdict, v, `gate closed: ${v} @ ${s} unchanged`);
      const open = blendLearned(v, s, true);
      if (v === "safe" && s >= T) { eq(open.verdict, "suspicious", "lift"); eq(open.used, true, "used"); }
      else { eq(open.verdict, v, `${v} @ ${s} unchanged`); eq(open.used, false, "not used"); }
      assert(open.verdict !== "scam" || v === "scam", "never creates scam");
      assert(RANK[open.verdict] >= RANK[v], "never lowers");
    }
  }
});

test("learned: applyLearned never touches a model verdict and never lowers or creates scam", () => {
  const base = (source: CheckResult["source"], verdict: Verdict): CheckResult => ({ verdict, confidence: 0.9, category: verdict === "safe" ? "none" : "other",
    redFlags: [], advice: "x", language: "en", source, latencyMs: 1, signals: [], stage: source === "rules" ? 0 : 1 });
  const high = { score: 0.99, top: [] };
  for (const source of ["on-device", "cloud"] as const) {
    const r = applyLearned(base(source, "safe"), high, true);
    eq(r.verdict, "safe", `${source} safe kept`);
    eq(r.learned?.used, false, `${source}: not used`);
    eq(r.learned?.flagged, true, "still reported as flagged");
  }
  const lifted = applyLearned(base("rules", "safe"), high, true);
  eq(lifted.verdict, "suspicious", "rules safe lifted when open");
  eq(lifted.learned?.used, true, "used");
  assert(lifted.advice.length > 0 && lifted.redFlags.length === 0, "plain advice, no invented underlines");
  eq(applyLearned(base("rules", "safe"), high, false).verdict, "safe", "gate closed: unchanged");
  eq(applyLearned(base("rules", "scam"), { score: 0, top: [] }, true).verdict, "scam", "a rules hit is never lowered");
});

test("learned: every checkMessage result carries learned info; with the gate closed nothing changes", async () => {
  for (const f of [...fixtures, ...redteam]) {
    const rec = recorder({ available: false });
    const off = await checkMessage(f.text, rec.models, { now: () => 0, cloudEscalationEnabled: false, learnedBlend: false });
    const def = await checkMessage(f.text, recorder({ available: false }).models, { now: () => 0, cloudEscalationEnabled: false });
    assert(def.result.learned !== undefined, `${f.id}: learned info present`);
    eq(def.result.learned?.score, Math.round(learnedScore(f.text) * 10000) / 10000, `${f.id}: score`);
    if (!LEARNED_SHIPS) {
      eq(def.result.verdict, off.result.verdict, `${f.id}: gate closed, same verdict`);
      eq(def.result.learned?.used, false, `${f.id}: not used`);
    }
    // Rules-only path (no model may run): equals rulesOnlyVerdict / the ordinary short-cut, before the learned info.
    const h = analyzeHeuristics(f.text);
    eq(off.result.verdict, h.needsModel ? rulesOnlyVerdict(h, 0).verdict : "safe", `${f.id}: stage-0 verdict unchanged`);
  }
});

test("learned: with the blend forced on, fixtures + red team never gain a scam and never lose a flag", async () => {
  let lifted = 0;
  for (const f of [...fixtures, ...redteam]) {
    const before = stage0Verdict(f.text);
    const on = await checkMessage(f.text, recorder({ available: false }).models, { now: () => 0, cloudEscalationEnabled: false, learnedBlend: true });
    assert(RANK[on.result.verdict] >= RANK[before], `${f.id}: lowered ${before} -> ${on.result.verdict}`);
    assert(on.result.verdict !== "scam" || before === "scam", `${f.id}: learned created a scam`);
    if (on.result.learned?.used) { lifted++; eq(on.result.verdict, "suspicious", `${f.id}: lift is to suspicious`); }
  }
  assert(lifted > 0, "the forced blend does lift some rules-safe messages (else this test proves nothing)");
});

test("learned: local only (no adapter call, no network code in learned.ts)", async () => {
  const rec = recorder({ available: true });
  const out = await checkMessage("ok see you at 5", rec.models, { now: () => 0 });
  assert(out.result.learned !== undefined, "learned info on the ordinary short-cut");
  eq(rec.onDevice.length + rec.hybrid.length + rec.cloud.length, 0, "no model call for plain chat");
  const src = readFileSync(new URL("../src/learned.ts", import.meta.url), "utf8").replace(/\/\/.*$/gm, "");
  assert(!/\bfetch\b|XMLHttpRequest|WebSocket|sendBeacon|firebase/i.test(src), "no network code");
  const imports = [...src.matchAll(/^import .* from "([^"]+)"/gm)].map((m) => m[1]);
  eq(JSON.stringify(imports), JSON.stringify(["./types.ts", "./learned/model.json"]), "imports only types and the model");
});

test("learned: fast enough to run on every message (2000 characters well under 20 ms)", () => {
  const long = (fixtures.map((f) => f.text).join(" ")).slice(0, LEARNED_MAX_CHARS);
  learnedCheck(long);
  const t0 = performance.now();
  for (let i = 0; i < 20; i++) learnedCheck(long);
  const ms = (performance.now() - t0) / 20;
  assert(ms < 20, `learnedCheck took ${ms.toFixed(2)} ms`);
});
