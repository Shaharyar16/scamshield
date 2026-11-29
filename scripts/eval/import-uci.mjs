// Copies the UCI SMS Spam Collection into docs/eval/dataset/ (task 9.2b), with one documented change:
// every run of 7+ digits that has no "0000" block gets digits 2-5 set to 0 (08452810075 -> 00000810075),
// so the repo keeps its rule that no committed phone number can be a real one. Labels and all other text
// are unchanged. CC BY 4.0 allows adaptations when the change is stated (docs/eval/dataset/DATA.md).
//
//   node scripts/eval/import-uci.mjs <path-to-SMSSpamCollection> [path-to-readme]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const [src, readme] = process.argv.slice(2);
if (!src) { console.error("usage: node scripts/eval/import-uci.mjs <SMSSpamCollection> [readme]"); process.exit(1); }

const lines = readFileSync(src, "utf8").split(/\r?\n/).filter((l) => l.length);
let changed = 0;
const out = lines.map((l, i) => {
  const tab = l.indexOf("\t");
  const label = l.slice(0, tab);
  if (label !== "ham" && label !== "spam") throw new Error(`line ${i + 1}: bad label ${label}`);
  const text = l.slice(tab + 1).replace(/\d(?:[\s-]?\d){6,}/g, (run) => {
    if (run.replace(/\D/g, "").includes("0000")) return run;
    changed++;
    let k = 0;
    return run.replace(/\d/g, (d) => (++k >= 2 && k <= 5 ? "0" : d));
  });
  return `${label}\t${text}`;
});
const dir = join(root, "docs", "eval", "dataset");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "uci-sms-spam.tsv"), out.join("\n") + "\n");
if (readme) writeFileSync(join(dir, "uci-readme.txt"), readFileSync(readme, "latin1"));
console.log(`wrote ${out.length} lines, ${changed} long digit runs given a 0000 block`);
