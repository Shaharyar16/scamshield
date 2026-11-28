// Shared evaluation used by the accuracy test and scripts/accuracy.ts.
import { stage0Verdict } from "../src/heuristics.ts";
import { maskText } from "../src/redact.ts";
import type { Verdict } from "../src/types.ts";
import { leaks, type Fixture } from "./harness.ts";

export const LABELS: Verdict[] = ["scam", "suspicious", "safe"];

export interface Stage0Eval {
  total: number;
  /** matrix[actual][predicted] */
  matrix: Record<Verdict, Record<Verdict, number>>;
  /** Right direction: scam/suspicious flagged as not-safe; safe as safe or at worst suspicious. */
  directionCorrect: number;
  exact: number;
  misses: { id: string; label: Verdict; predicted: Verdict }[];
  /** Precision/recall of "not safe" (scam or suspicious) as the positive class. */
  flagged: { precision: number; recall: number };
  perClass: Record<Verdict, { precision: number; recall: number }>;
}

const ratio = (a: number, b: number) => (b === 0 ? 1 : a / b);

export function evaluateStage0(fixtures: Fixture[]): Stage0Eval {
  const matrix = Object.fromEntries(LABELS.map((a) => [a, Object.fromEntries(LABELS.map((p) => [p, 0]))])) as Stage0Eval["matrix"];
  let directionCorrect = 0;
  let exact = 0;
  const misses: Stage0Eval["misses"] = [];
  for (const f of fixtures) {
    const predicted = stage0Verdict(f.text);
    matrix[f.label][predicted]++;
    if (predicted === f.label) exact++;
    const ok = f.label === "safe" ? predicted !== "scam" : predicted !== "safe";
    if (ok) directionCorrect++; else misses.push({ id: f.id, label: f.label, predicted });
  }
  const perClass = Object.fromEntries(LABELS.map((c) => {
    const tp = matrix[c][c];
    const predictedC = LABELS.reduce((s, a) => s + matrix[a][c], 0);
    const actualC = LABELS.reduce((s, p) => s + matrix[c][p], 0);
    return [c, { precision: ratio(tp, predictedC), recall: ratio(tp, actualC) }];
  })) as Stage0Eval["perClass"];
  const pos: Verdict[] = ["scam", "suspicious"];
  const tpFlag = pos.reduce((s, a) => s + pos.reduce((t, p) => t + matrix[a][p], 0), 0);
  const predFlag = LABELS.reduce((s, a) => s + pos.reduce((t, p) => t + matrix[a][p], 0), 0);
  const actFlag = pos.reduce((s, a) => s + LABELS.reduce((t, p) => t + matrix[a][p], 0), 0);
  return {
    total: fixtures.length, matrix, directionCorrect, exact, misses, perClass,
    flagged: { precision: ratio(tpFlag, predFlag), recall: ratio(tpFlag, actFlag) },
  };
}

export interface MaskingEval {
  items: number;
  masked: number;
  leaked: { id: string; pii: string }[];
}

/** PII masking recall with NO help from the model (local name detector only): the on-device-unavailable case. */
export function evaluateMasking(fixtures: Fixture[]): MaskingEval {
  let items = 0;
  let masked = 0;
  const leaked: MaskingEval["leaked"] = [];
  for (const f of fixtures) {
    if (!f.pii?.length) continue;
    const out = maskText(f.text).masked;
    for (const p of f.pii) {
      items++;
      if (leaks(out, p)) leaked.push({ id: f.id, pii: p }); else masked++;
    }
  }
  return { items, masked, leaked };
}

export const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
