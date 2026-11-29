// Keeps the Kotlin learned first check (core Learned.kt, task 9.2b) in sync with packages/core:
//   1. copies the trained model packages/core/src/learned/model.json -> core/src/main/resources/com/scamshield/core/learned-model.json
//      (the phone loads this copy; byte-identical);
//   2. copies the TS parity golden packages/core/test/golden/learned.json -> core/src/test/resources/parity/learned-golden.json
//      (LearnedParityTest: same tokens and buckets, score and top weights within 1e-6, same top n-grams);
//   3. writes core/src/test/resources/parity/learned-attach-golden.json: how applyLearned attaches `learned` to a result
//      (4 dp score, flagged, used, top) for every fixture and red-team message, with the blend off (LEARNED_SHIPS) and on.
//
//   node --experimental-strip-types apps/android/tools/learned-golden.ts           (rewrite)
//   node --experimental-strip-types apps/android/tools/learned-golden.ts --check   (exit 1 if any copy is stale)

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { LEARNED_SHIPS, analyzeHeuristics, applyLearned, learnedCheck, rulesOnlyVerdict } from "../../../packages/core/src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const core = resolve(here, "../../../packages/core");
const copies: [string, string][] = [
  [resolve(core, "src/learned/model.json"), resolve(here, "../core/src/main/resources/com/scamshield/core/learned-model.json")],
  [resolve(core, "test/golden/learned.json"), resolve(here, "../core/src/test/resources/parity/learned-golden.json")],
];

const read = (f: string) => JSON.parse(readFileSync(resolve(core, "test/fixtures/", f), "utf8")) as { id: string; text: string }[];
const messages = [...read("messages.json"), ...read("redteam.json")];
const attach = messages.map((m) => {
  const base = { ...rulesOnlyVerdict(analyzeHeuristics(m.text), 0) };
  const l = learnedCheck(m.text);
  const view = (r: ReturnType<typeof applyLearned>) => ({ verdict: r.verdict, category: r.category, confidence: r.confidence, advice: r.advice, redFlags: r.redFlags.length, learned: r.learned });
  // Also as a safe stage-0 result, so the blend's lift path is covered.
  const safe = { ...base, verdict: "safe" as const, category: "none" as const, redFlags: [], reason: "ordinary" as const };
  return { id: m.id, text: m.text, off: view(applyLearned(base, l, LEARNED_SHIPS)), safeOff: view(applyLearned(safe, l, false)), safeOn: view(applyLearned(safe, l, true)) };
});
const attachPath = resolve(here, "../core/src/test/resources/parity/learned-attach-golden.json");
const attachJson = `${JSON.stringify({ ships: LEARNED_SHIPS, cases: attach }, null, 1)}\n`;

if (process.argv.includes("--check")) {
  let stale = false;
  for (const [from, to] of copies) {
    if (!existsSync(to) || !readFileSync(from).equals(readFileSync(to))) {
      console.error(`${to} is stale (copy of ${from})`);
      stale = true;
    }
  }
  if (!existsSync(attachPath) || readFileSync(attachPath, "utf8") !== attachJson) {
    console.error("learned-attach-golden.json is stale");
    stale = true;
  }
  if (stale) {
    console.error("run: node --experimental-strip-types apps/android/tools/learned-golden.ts");
    process.exit(1);
  }
  console.log(`learned model + goldens are up to date (${attach.length} attach cases)`);
} else {
  for (const [from, to] of copies) {
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, readFileSync(from));
    console.log(`copied ${from} -> ${to}`);
  }
  writeFileSync(attachPath, attachJson);
  console.log(`wrote ${attachPath} (${attach.length} cases)`);
}
