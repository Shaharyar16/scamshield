// Release packaging: `pnpm --filter @scamshield/extension package`
//   1. typecheck + `vite build --mode release` (prod manifest; App Check token = VITE_APPCHECK_DEBUG_TOKEN_RELEASE,
//      or no cloud features when it's empty: see vite.config.ts and src/lib/build.ts)
//   2. checks the build: no localhost in the manifest, the dev token and the release-token variable name not in it
//   3. zips dist/ into release/scamshield-extension-<version>.zip and writes <zip>.sha256 (release/ is gitignored)
// Never prints token values.
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateRawSync } from "node:zlib";

const root = fileURLToPath(new URL("..", import.meta.url));
const dist = join(root, "dist");
const out = join(root, "release");

execSync("pnpm exec tsc -p tsconfig.json", { cwd: root, stdio: "inherit" });
execSync("pnpm exec vite build --mode release", { cwd: root, stdio: "inherit" });

/** Values from .env.local (only to check they are or aren't in the build; never printed). */
function envLocal() {
  try {
    return Object.fromEntries(
      readFileSync(join(root, ".env.local"), "utf8").split(/\r?\n/).map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
    );
  } catch {
    return {};
  }
}

const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(p);
  }
})(dist);
files.sort();

// ---- checks ----
const manifest = JSON.parse(readFileSync(join(dist, "manifest.json"), "utf8"));
const problems = [];
if (JSON.stringify(manifest).includes("localhost")) problems.push("manifest mentions localhost (dev build?)");
const env = envLocal();
const devToken = env.VITE_APPCHECK_DEBUG_TOKEN ?? "";
// Same precedence as Vite's loadEnv: a variable set in the shell wins over .env.local.
const relToken = (process.env.VITE_APPCHECK_DEBUG_TOKEN_RELEASE ?? env.VITE_APPCHECK_DEBUG_TOKEN_RELEASE ?? "").trim();
let hasRelease = false;
for (const f of files) {
  const text = readFileSync(f, "latin1");
  if (devToken && devToken !== relToken && text.includes(devToken)) problems.push(`dev App Check token found in ${relative(dist, f)}`);
  if (relToken && text.includes(relToken)) hasRelease = true;
  if (text.includes("VITE_APPCHECK_DEBUG_TOKEN_RELEASE")) problems.push(`release token variable name in ${relative(dist, f)}`);
  if (/BEGIN (RSA )?PRIVATE KEY|"private_key"/.test(text)) problems.push(`private key material in ${relative(dist, f)}`);
}
if (relToken && !hasRelease) problems.push("release token set but not found in the build");
if (problems.length) {
  console.error("Release checks failed:\n- " + problems.join("\n- "));
  process.exit(1);
}

// ---- zip (stored + deflate, no dependencies) ----
const entries = [];
const chunks = [];
let offset = 0;
const dosTime = (d) => ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xffff;
const dosDate = (d) => (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff;
const when = new Date(2026, 10, 30, 12, 0, 0); // fixed timestamp: same input -> same zip
for (const f of files) {
  const name = Buffer.from(relative(dist, f).split(sep).join("/"), "utf8");
  const data = readFileSync(f);
  const deflated = deflateRawSync(data, { level: 9 });
  const useDeflate = deflated.length < data.length;
  const body = useDeflate ? deflated : data;
  const crc = crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(useDeflate ? 8 : 0, 8);
  local.writeUInt16LE(dosTime(when), 10); local.writeUInt16LE(dosDate(when), 12); local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(body.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
  chunks.push(local, name, body);
  entries.push({ name, crc, size: data.length, csize: body.length, method: useDeflate ? 8 : 0, offset });
  offset += local.length + name.length + body.length;
}
const cdStart = offset;
for (const e of entries) {
  const c = Buffer.alloc(46);
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(e.method, 10);
  c.writeUInt16LE(dosTime(when), 12); c.writeUInt16LE(dosDate(when), 14); c.writeUInt32LE(e.crc, 16); c.writeUInt32LE(e.csize, 20);
  c.writeUInt32LE(e.size, 24); c.writeUInt16LE(e.name.length, 28); c.writeUInt32LE(e.offset, 42);
  chunks.push(c, e.name);
  offset += c.length + e.name.length;
}
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
end.writeUInt32LE(offset - cdStart, 12); end.writeUInt32LE(cdStart, 16);
chunks.push(end);
const zip = Buffer.concat(chunks);

mkdirSync(out, { recursive: true });
const file = `scamshield-extension-${manifest.version}.zip`;
writeFileSync(join(out, file), zip);
const sha = createHash("sha256").update(zip).digest("hex");
writeFileSync(join(out, `${file}.sha256`), `${sha}  ${file}\n`);
console.log(`\n${file}: ${entries.length} files, ${(zip.length / 1024).toFixed(0)} KB`);
console.log(`SHA-256 ${sha}`);
console.log(`Cloud features: ${relToken ? "on (release App Check debug token)" : "OFF (no VITE_APPCHECK_DEBUG_TOKEN_RELEASE): \"Cloud second opinions are off in this build\""}`);
