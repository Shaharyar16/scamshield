// Real Gemini Nano evaluation: runs fixtures through the real pipeline (core checkMessage + the web app's
// Firebase AI Logic adapters) in a normal tab of the dev Chrome (CDP on :9222, page http://localhost:5173).
// ON-DEVICE ONLY: runHybrid/runCloud are wrapped to throw, and the Gemini cloud endpoints are blocked at the
// network level, so no fixture text can leave the laptop.
//
// Usage (repo root; dev Chrome via scripts/dev-chrome.ps1 and `pnpm dev:web` running):
//   node scripts/dev/nano-eval.mjs                 all fixtures
//   node scripts/dev/nano-eval.mjs --sample 30     stratified sample (label x language)
//   node scripts/dev/nano-eval.mjs --limit 10      first N fixtures
//   node scripts/dev/nano-eval.mjs --ids s01,n27   specific fixtures
//   --no-stream                                    don't stream (the pre-Phase-8 single blocking call)
//   --out docs/eval/custom.json                    output path (default docs/eval/nano-eval-<date>[-sampleN].json)
// The JSON file is rewritten after every fixture, so a long background run keeps partial results.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const CDP = process.env.CDP || "http://127.0.0.1:9222";
const PAGE = process.env.URL || "http://localhost:5173/";
const CORE = `/@fs/${root.replace(/\\/g, "/")}/packages/core/src/index.ts`;

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const limit = opt("--limit") ? Number(opt("--limit")) : undefined;
const sample = opt("--sample") ? Number(opt("--sample")) : undefined;
const noStream = args.includes("--no-stream");
const ids = opt("--ids") ? opt("--ids").split(",").map((s) => s.trim()).filter(Boolean) : undefined;

const all = JSON.parse(readFileSync(resolve(root, "packages/core/test/fixtures/messages.json"), "utf8"));

function stratified(list, n) {
  const groups = new Map();
  for (const f of list) { const k = `${f.label}/${f.lang}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(f); }
  const keys = [...groups.keys()].sort();
  const out = [];
  for (let round = 0; out.length < n; round++) {
    let added = false;
    for (const k of keys) { const g = groups.get(k); if (g[round] && out.length < n) { out.push(g[round]); added = true; } }
    if (!added) break;
  }
  return out;
}

let fixtures = all;
if (ids) fixtures = all.filter((f) => ids.includes(f.id));
if (sample) fixtures = stratified(fixtures, sample);
if (limit) fixtures = fixtures.slice(0, limit);

const d0 = new Date();
const date = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, "0")}-${String(d0.getDate()).padStart(2, "0")}`;
const outPath = resolve(root, opt("--out") || `docs/eval/nano-eval-${date}${sample ? `-sample${sample}` : ids ? "-ids" : limit ? `-limit${limit}` : ""}.json`);
mkdirSync(dirname(outPath), { recursive: true });

// ---- CDP ----
const tab = await (await fetch(`${CDP}/json/new?${PAGE}`, { method: "PUT" })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let msgId = 0;
const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
await new Promise((r) => (ws.onopen = r));
const send = (method, params = {}) => new Promise((r) => { const i = ++msgId; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expression, timeout = 180000) => {
  const res = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true, timeout });
  if (res.result?.exceptionDetails) throw new Error(res.result.exceptionDetails.exception?.description || res.result.exceptionDetails.text);
  return res.result?.result?.value;
};

// Belt and braces: the Gemini cloud endpoints are unreachable from this tab.
await send("Network.enable");
await send("Network.setBlockedURLs", { urls: ["*firebasevertexai.googleapis.com*", "*generativelanguage.googleapis.com*", "*aiplatform.googleapis.com*"] });
await send("Page.reload");
await new Promise((r) => setTimeout(r, 4000));

const SETUP = `(async () => {
  const core = await import(${JSON.stringify(CORE)});
  const fb = await import("/src/lib/firebase.ts");
  const status = await fb.onDeviceStatus();
  window.__cloudAttempts = window.__cloudAttempts || 0;
  const blocked = (name) => async () => { window.__cloudAttempts++; throw new Error(name + " blocked by nano-eval (on-device only)"); };
  const adapters = { ...fb.adapters, runHybrid: blocked("runHybrid"), runCloud: blocked("runCloud") };
  window.__nanoEval = async (text) => {
    const t0 = performance.now();
    // Time to the first verdict: the early (streamed) result when the adapter streams, else the full result.
    let early = null;
    const onEarlyResult = window.__noStream ? undefined : (r) => { early = { ms: Math.round(performance.now() - t0), verdict: r.verdict, category: r.category, redFlags: r.redFlags.length }; };
    try {
      const out = await core.checkMessage(text, window.__noStream ? { ...adapters, runOnDeviceStream: undefined } : adapters, { onEarlyResult });
      const r = out.result;
      return { verdict: r.verdict, category: r.category, confidence: r.confidence, source: r.source, stage: r.stage,
        reason: r.reason ?? null, calibrated: r.calibrated ?? null, language: r.language, redFlags: r.redFlags.length,
        signals: r.signals, latencyMs: r.latencyMs, firstVerdictMs: early ? early.ms : r.latencyMs, early,
        wallMs: Math.round(performance.now() - t0), cloudAttempts: window.__cloudAttempts };
    } catch (e) { return { error: String(e && e.message || e), wallMs: Math.round(performance.now() - t0) }; }
  };
  window.__noStream = ${JSON.stringify(noStream)};
  return { status, promptVersion: core.PROMPT_VERSION, streams: typeof fb.adapters.runOnDeviceStream === "function" && !window.__noStream };
})()`;
const setup = await evaluate(SETUP);
console.error(`Nano status: ${setup.status}; prompt ${setup.promptVersion}; streaming ${setup.streams}; ${fixtures.length} fixtures → ${outPath}`);
if (setup.status !== "available") console.error("WARNING: Nano is not 'available'; results will be rules-only (model_error).");

const results = [];
const save = () => writeFileSync(outPath, JSON.stringify({ date, promptVersion: setup.promptVersion, streaming: setup.streams, nanoStatus: setup.status, count: results.length, total: fixtures.length, results, summary: summarize() }, null, 1));

function summarize() {
  const L = ["scam", "suspicious", "safe"];
  const matrix = Object.fromEntries(L.map((a) => [a, Object.fromEntries(L.map((p) => [p, 0]))]));
  const cloudAttempts = results.reduce((m, r) => Math.max(m, r.cloudAttempts ?? 0), 0);
  let dir = 0, exact = 0, catTotal = 0, catOk = 0, errors = 0, calibrated = 0, safeToScam = 0;
  const lat = [];
  const first = [];
  let earlyCount = 0, earlySame = 0;
  const bySource = {};
  for (const r of results) {
    if (r.error || !r.verdict) { errors++; continue; }
    matrix[r.label][r.verdict]++;
    if (r.verdict === r.label) exact++;
    if (r.label === "safe" ? r.verdict !== "scam" : r.verdict !== "safe") dir++;
    if (r.label === "safe" && r.verdict === "scam") safeToScam++;
    if (r.label !== "safe" && r.expectedCategory && r.expectedCategory !== "other" && r.verdict !== "safe") { catTotal++; if (r.category === r.expectedCategory) catOk++; }
    if (r.calibrated) calibrated++;
    bySource[r.source] = (bySource[r.source] || 0) + 1;
    if (r.source === "on-device") { lat.push(r.latencyMs); first.push(r.firstVerdictMs ?? r.latencyMs); }
    if (r.early) { earlyCount++; if (r.early.verdict === r.verdict && r.early.category === r.category) earlySame++; }
  }
  lat.sort((a, b) => a - b);
  first.sort((a, b) => a - b);
  const q = (xs, p) => (xs.length ? xs[Math.min(xs.length - 1, Math.floor(xs.length * p))] : null);
  const n = results.length - errors;
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  return {
    evaluated: n, errors, matrix, directionCorrect: dir, directionPct: pct(dir, n), exact, exactPct: pct(exact, n),
    safeToScam, cloudAttempts, categoryCorrect: catOk, categoryTotal: catTotal, categoryPct: pct(catOk, catTotal), calibrated, bySource,
    medianOnDeviceMs: q(lat, 0.5), p90OnDeviceMs: q(lat, 0.9),
    // Time to the first on-device verdict on screen (= the full result when nothing streamed).
    medianFirstVerdictMs: q(first, 0.5), p90FirstVerdictMs: q(first, 0.9), earlyResults: earlyCount, earlySameAsFinal: earlySame,
  };
}

for (const [i, f] of fixtures.entries()) {
  let r;
  // A Vite reload (another agent editing web files) wipes window.__nanoEval: re-inject and retry once.
  for (let attempt = 0; attempt < 2; attempt++) {
    try { r = await evaluate(`typeof window.__nanoEval === "function" ? window.__nanoEval(${JSON.stringify(f.text)}) : "__missing__"`, 240000); }
    catch (e) { r = { error: String(e.message || e) }; }
    if (r && r !== "__missing__" && !(r.error && /context|destroyed|navigat/i.test(r.error))) break;
    console.error(`    page reloaded; re-injecting (${f.id})`);
    await new Promise((res) => setTimeout(res, 4000));
    try { await evaluate(SETUP); } catch (e) { console.error("    re-inject failed:", e.message); }
    r = undefined;
  }
  if (!r || r === "__missing__") r = { error: "page reloaded twice" };
  results.push({ id: f.id, label: f.label, lang: f.lang, expectedCategory: f.category, ...r });
  save();
  const mark = r.error ? "ERR" : (f.label === "safe" ? r.verdict !== "scam" : r.verdict !== "safe") ? "ok " : "XX ";
  console.error(`${String(i + 1).padStart(3)}/${fixtures.length} ${mark} ${f.id.padEnd(4)} ${f.label.padEnd(10)} → ${(r.verdict ?? r.error ?? "").toString().slice(0, 60).padEnd(10)} ${r.category ?? ""} ${r.source ?? ""} ${r.early ? `first ${r.early.ms}ms / ` : ""}${r.latencyMs ?? r.wallMs ?? ""}ms${r.calibrated ? " (calibrated)" : ""}${r.reason ? ` [${r.reason}]` : ""}`);
}

const s = summarize();
const L = ["scam", "suspicious", "safe"];
console.log(`\nGemini Nano (on-device only, prompt ${setup.promptVersion}) — ${s.evaluated} fixtures, ${s.errors} errors`);
console.log("rows: actual, columns: predicted");
console.log("".padEnd(12) + L.map((l) => l.padEnd(12)).join(""));
for (const a of L) console.log(a.padEnd(12) + L.map((p) => String(s.matrix[a][p]).padEnd(12)).join(""));
console.log(`Right direction: ${s.directionCorrect}/${s.evaluated} = ${s.directionPct}%   Exact: ${s.exact}/${s.evaluated} = ${s.exactPct}%   safe→scam: ${s.safeToScam}`);
console.log(`Category (non-"other" scam/suspicious flagged not-safe): ${s.categoryCorrect}/${s.categoryTotal} = ${s.categoryPct}%`);
console.log(`Blocked cloud adapter attempts: ${s.cloudAttempts} (should be 0: a failed on-device call becomes rules-only, not cloud)`);
console.log(`Calibrated: ${s.calibrated}   Sources: ${JSON.stringify(s.bySource)}   Median on-device latency: ${s.medianOnDeviceMs} ms (p90 ${s.p90OnDeviceMs} ms)`);
console.log(`First verdict on screen (on-device): median ${s.medianFirstVerdictMs} ms, p90 ${s.p90FirstVerdictMs} ms; early results ${s.earlyResults} (same verdict+category as final: ${s.earlySameAsFinal})`);
console.log(`Saved ${outPath}`);

ws.close();
await fetch(`${CDP}/json/close/${tab.id}`);
