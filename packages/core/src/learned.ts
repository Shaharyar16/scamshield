// Learned first check (task 9.2b): a small TF-IDF + logistic-regression model trained offline
// (scripts/eval/train-learned.mjs) on a public spam dataset (UCI SMS Spam Collection) plus invented Pakistani
// examples. Pure TypeScript, no dependencies, runs on the device; nothing is sent anywhere.
//
// The Android port (Kotlin) must reproduce this byte for byte. The whole contract:
//
// 1. normalizeForLearned(text): take the first LEARNED_MAX_CHARS (2000) UTF-16 code units, then map each code unit:
//    - 'A'..'Z' -> 'a'..'z' (ASCII only; every other letter keeps its case);
//    - every digit -> '0': ASCII '0'..'9', Arabic-Indic U+0660..U+0669, Extended Arabic-Indic U+06F0..U+06F9;
//    - U+064A (Arabic yeh) and U+0649 (alef maksura) -> U+06CC (Farsi yeh); U+0643 (Arabic kaf) -> U+06A9 (keheh);
//    - dropped: U+064B..U+065F and U+0670 (harakat), U+0640 (tatweel), U+200B..U+200F, U+FEFF, U+00AD;
//    - everything else unchanged. No Unicode normalisation (no NFC/NFKC), no locale-aware lower-casing.
// 2. learnedTokens(text): maximal runs of word code units in the normalised text, in order, at most
//    LEARNED_MAX_TOKENS (400). A word code unit is 'a'..'z', '0', U+0621..U+063A, U+0641..U+064A, U+0671..U+06D3
//    or U+06D5. Everything else (spaces, punctuation, '-', '.', '/', emoji surrogate halves, Latin-1 letters,
//    Urdu punctuation U+060C U+061B U+061F U+06D4) separates tokens.
// 3. learnedFeatures(tokens), emitted in this order:
//    - "w|" + token, for every token;
//    - "b|" + token[i] + " " + token[i+1], for every adjacent pair;
//    - for every token t: p = " " + t + " "; for n = 3, 4, 5: for i = 0 .. p.length - n: "c|" + p.substring(i, i + n).
// 4. bucket(feature) = FNV-1a over the feature's UTF-16 code units: h = 0x811C9DC5; for each unit u:
//    h = (h XOR u) * 0x01000193 mod 2^32; bucket = h AND (buckets - 1). (Kotlin: Int arithmetic wraps the same.)
// 5. count[b] = how many features fell in bucket b. Buckets with idf[b] == 0 are ignored (not in the model).
//    x[b] = (1 + ln(count[b])) * idf[b], with idf[b] = model.idf[b] / 1000.
//    norm = sqrt(sum of x[b]^2); z = bias + sum of (w[b] * x[b] / norm), w[b] = model.w[b] / 10000,
//    bias = model.bias / 10000; both sums over buckets in ascending bucket order. norm == 0 -> z = bias.
//    score = 1 / (1 + exp(-z)). Kotlin: use StrictMath.log / StrictMath.exp; compare with the golden to 1e-6.
// 6. top: for each bucket with a positive contribution c = w[b] * x[b] / norm, the FIRST feature (in emission
//    order) that fell in it; sorted by c descending, ties by feature string (code unit order); at most 5.

import type { Verdict } from "./types.ts";
import model from "./learned/model.json" with { type: "json" };

export const LEARNED_MAX_CHARS = 2000;
export const LEARNED_MAX_TOKENS = 400;

/** The trained model as stored in learned/model.json (integers: w and bias x 10000, idf x 1000). */
export interface LearnedModel {
  version: string;
  buckets: number;
  bias: number;
  idf: number[];
  w: number[];
  /** Score at or above which the learned check calls a message "looks like spam". */
  threshold: number;
  /** Ship gate result from scripts/eval/eval-learned.mjs: true only if the blend beat the rules (docs/eval/LEARNED.md). */
  ships: boolean;
}

export interface LearnedFeature {
  /** The feature with its kind prefix stripped: a word, a word pair "a b", or 3-5 characters (spaces = word edges). */
  text: string;
  kind: "word" | "pair" | "chars";
  /** Contribution to the score's logit (positive = looks more like spam). */
  weight: number;
}

export interface LearnedResult {
  /** 0..1: how much the message looks like the spam / scam examples the model was trained on. */
  score: number;
  /** The n-grams that pushed the score up most (max 5). */
  top: LearnedFeature[];
}

const isWord = (c: number): boolean =>
  (c >= 0x61 && c <= 0x7a) || c === 0x30 || (c >= 0x621 && c <= 0x63a) || (c >= 0x641 && c <= 0x64a) ||
  (c >= 0x671 && c <= 0x6d3) || c === 0x6d5;

/** Step 1 of the contract above. */
export function normalizeForLearned(text: string): string {
  const s = text.length > LEARNED_MAX_CHARS ? text.slice(0, LEARNED_MAX_CHARS) : text;
  let out = "";
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c >= 0x41 && c <= 0x5a) c += 0x20;
    else if ((c >= 0x30 && c <= 0x39) || (c >= 0x660 && c <= 0x669) || (c >= 0x6f0 && c <= 0x6f9)) c = 0x30;
    else if (c === 0x64a || c === 0x649) c = 0x6cc;
    else if (c === 0x643) c = 0x6a9;
    else if ((c >= 0x64b && c <= 0x65f) || c === 0x670 || c === 0x640 || (c >= 0x200b && c <= 0x200f) || c === 0xfeff || c === 0xad) continue;
    out += String.fromCharCode(c);
  }
  return out;
}

/** Steps 1-2: the tokens of a message. */
export function learnedTokens(text: string): string[] {
  const s = normalizeForLearned(text);
  const out: string[] = [];
  let start = -1;
  for (let i = 0; i <= s.length; i++) {
    const w = i < s.length && isWord(s.charCodeAt(i));
    if (w && start < 0) start = i;
    else if (!w && start >= 0) {
      out.push(s.slice(start, i));
      start = -1;
      if (out.length === LEARNED_MAX_TOKENS) break;
    }
  }
  return out;
}

/** Step 3: feature strings, in emission order. */
export function learnedFeatures(tokens: readonly string[]): string[] {
  const out: string[] = [];
  for (const t of tokens) out.push(`w|${t}`);
  for (let i = 0; i + 1 < tokens.length; i++) out.push(`b|${tokens[i]} ${tokens[i + 1]}`);
  for (const t of tokens) {
    const p = ` ${t} `;
    for (let n = 3; n <= 5; n++) for (let i = 0; i + n <= p.length; i++) out.push(`c|${p.substring(i, i + n)}`);
  }
  return out;
}

/** Step 4: FNV-1a (32-bit) over UTF-16 code units, masked to the bucket count (a power of two). */
export function learnedBucket(feature: string, buckets: number): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < feature.length; i++) h = Math.imul(h ^ feature.charCodeAt(i), 0x01000193);
  return (h >>> 0) & (buckets - 1);
}

/** Bucket counts plus, per bucket, the first feature that fell in it. Shared with the trainer. */
export function learnedCounts(text: string, buckets: number): { counts: Map<number, number>; first: Map<number, string> } {
  const counts = new Map<number, number>();
  const first = new Map<number, string>();
  for (const f of learnedFeatures(learnedTokens(text))) {
    const b = learnedBucket(f, buckets);
    counts.set(b, (counts.get(b) ?? 0) + 1);
    if (!first.has(b)) first.set(b, f);
  }
  return { counts, first };
}

/** Steps 5-6 with any model (the trainer and tests pass their own). */
export function learnedScoreWith(m: LearnedModel, text: string): LearnedResult {
  const { counts, first } = learnedCounts(text, m.buckets);
  const keys = [...counts.keys()].filter((b) => m.idf[b] > 0).sort((a, b) => a - b);
  const xs = keys.map((b) => (1 + Math.log(counts.get(b) ?? 1)) * (m.idf[b] / 1000));
  let sq = 0;
  for (const x of xs) sq += x * x;
  const norm = Math.sqrt(sq);
  let z = m.bias / 10000;
  const contrib: { b: number; c: number }[] = [];
  if (norm > 0) {
    for (let i = 0; i < keys.length; i++) {
      const c = (m.w[keys[i]] / 10000) * (xs[i] / norm);
      z += c;
      if (c > 0) contrib.push({ b: keys[i], c });
    }
  }
  const score = 1 / (1 + Math.exp(-z));
  const top = contrib
    .map(({ b, c }) => ({ f: first.get(b) ?? "", c }))
    .sort((a, b) => b.c - a.c || (a.f < b.f ? -1 : a.f > b.f ? 1 : 0))
    .slice(0, 5)
    .map(({ f, c }) => ({ text: f.slice(2), kind: (f[0] === "w" ? "word" : f[0] === "b" ? "pair" : "chars") as LearnedFeature["kind"], weight: c }));
  return { score, top };
}

/** The bundled model (packages/core/src/learned/model.json). */
export const LEARNED_MODEL: LearnedModel = model as LearnedModel;
/** Score at or above which the learned check says "looks like spam". */
export const LEARNED_THRESHOLD: number = LEARNED_MODEL.threshold;
/** Whether the learned check may change a verdict (ship gate, docs/eval/LEARNED.md). False = information only. */
export const LEARNED_SHIPS: boolean = LEARNED_MODEL.ships;

/** The learned check on this device: score (0..1) plus the n-grams that pushed it up. Local only. */
export function learnedCheck(text: string): LearnedResult {
  return learnedScoreWith(LEARNED_MODEL, text);
}

/** Just the score (0..1). */
export function learnedScore(text: string): number {
  return learnedCheck(text).score;
}

/**
 * The only way the learned check may change a verdict: a "safe" from the rules becomes "suspicious" ("Check first")
 * when the score reaches the threshold AND the ship gate passed. It never creates "scam" and never lowers anything.
 * `ships` defaults to the gate result; tests pass it explicitly.
 */
export function blendLearned(verdict: Verdict, score: number, ships: boolean = LEARNED_SHIPS, threshold: number = LEARNED_THRESHOLD): { verdict: Verdict; used: boolean } {
  if (ships && verdict === "safe" && score >= threshold) return { verdict: "suspicious", used: true };
  return { verdict, used: false };
}
