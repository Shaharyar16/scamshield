// Fails if the App Check debug token (from the gitignored .env.local files) appears in a built bundle.
// Run after `pnpm --filter @scamshield/web build`, before `firebase deploy --only hosting`.
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const tokens = new Set();
for (const f of ["apps/web/.env.local", "apps/extension/.env.local"]) {
  const p = join(root, f);
  if (!existsSync(p)) continue;
  for (const m of readFileSync(p, "utf8").matchAll(/^VITE_APPCHECK_DEBUG_TOKEN(?:_RELEASE)?=(.+)$/gm)) {
    if (m[1].trim()) tokens.add(m[1].trim());
  }
}

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else yield p;
  }
}

const dist = join(root, process.argv[2] ?? "apps/web/dist");
if (!existsSync(dist)) { console.error(`No build at ${dist}`); process.exit(1); }
let leaks = 0;
for (const f of files(dist)) {
  if (!/\.(js|html|css|json|map|txt)$/.test(f)) continue;
  const text = readFileSync(f, "utf8");
  for (const t of tokens) if (text.includes(t)) { console.error(`LEAK: App Check debug token found in ${f}`); leaks++; }
}
if (leaks) process.exit(1);
console.log(`OK: no debug token in ${dist} (${tokens.size} token(s) checked)`);
