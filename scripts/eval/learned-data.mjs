// Shared data loading and splits for the learned first check (task 9.2b). Deterministic: no randomness,
// every split comes from an FNV-1a hash of a stable key.
//
// - UCI SMS Spam Collection: split by hash of the exact text (duplicates always land together): 20% test, 10% val.
// - Invented PK messages: split by TEMPLATE (test templates are never seen in training): 20% test, 10% val.
// - The 120 fixtures and the red-team set are test only, never trained on. Any train/val message whose token set is
//   a near-duplicate (Jaccard >= 0.7) of a fixture / red-team message is dropped, so they can't leak in.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { learnedTokens } from "../../packages/core/src/learned.ts";

export const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dataset = join(root, "docs", "eval", "dataset");
const fixturesDir = join(root, "packages", "core", "test", "fixtures");

export function fnv(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}
const splitOf = (key) => { const r = fnv(`split:${key}`) % 10; return r < 2 ? "test" : r === 2 ? "val" : "train"; };

/** Every labelled message: { source, id, text, y (1 = scam/spam/suspicious), label, lang?, split }. */
export function loadAll() {
  const uci = readFileSync(join(dataset, "uci-sms-spam.tsv"), "utf8").split("\n").filter(Boolean).map((l, i) => {
    const tab = l.indexOf("\t");
    const label = l.slice(0, tab);
    const text = l.slice(tab + 1);
    return { source: "uci", id: `uci-${i + 1}`, text, label, y: label === "spam" ? 1 : 0, lang: "en", split: splitOf(text) };
  });
  const pk = readFileSync(join(dataset, "pk-invented.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => {
    const m = JSON.parse(l);
    return { source: "pk", id: m.id, text: m.text, label: m.label, y: m.label === "scam" ? 1 : 0, lang: m.lang, category: m.category, template: m.template, split: splitOf(m.template) };
  });
  const fx = (file, source) => JSON.parse(readFileSync(join(fixturesDir, file), "utf8")).map((f) =>
    ({ source, id: f.id, text: f.text, label: f.label, y: f.label === "safe" ? 0 : 1, lang: f.lang, category: f.category, split: "test" }));
  const fixtures = fx("messages.json", "fixtures");
  const redteam = fx("redteam.json", "redteam");

  // Near-duplicate guard against the eval-only sets.
  const evalSets = [...fixtures, ...redteam].map((f) => new Set(learnedTokens(f.text)));
  const nearDup = (text) => {
    const a = new Set(learnedTokens(text));
    if (!a.size) return false;
    for (const b of evalSets) {
      let inter = 0;
      for (const t of a) if (b.has(t)) inter++;
      if (inter / (a.size + b.size - inter) >= 0.7) return true;
    }
    return false;
  };
  const dropped = [];
  for (const m of [...uci, ...pk]) if (m.split !== "test" && nearDup(m.text)) { dropped.push(m.id); m.split = "dropped"; }
  return { uci, pk, fixtures, redteam, dropped };
}
