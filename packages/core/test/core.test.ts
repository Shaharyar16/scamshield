// Runs with Vitest (pnpm test) and also with plain Node 22: node --experimental-strip-types test/core.test.ts
import { readFileSync } from "node:fs";
import { analyzeHeuristics } from "../src/heuristics.ts";
import { redact, unmask, containsPii } from "../src/redact.ts";
import { checkMessage, secondOpinion, parseJson } from "../src/router.ts";
import type { ModelAdapters } from "../src/types.ts";

interface Fixture { id: string; label: "scam" | "suspicious" | "safe"; text: string; pii?: string[] }
const fixtures: Fixture[] = JSON.parse(readFileSync(new URL("./fixtures/messages.json", import.meta.url), "utf8"));

type T = { name: string; fn: () => void | Promise<void> };
const tests: T[] = [];
const g = globalThis as unknown as { describe?: unknown; it?: (n: string, f: () => unknown) => void };
function test(name: string, fn: T["fn"]) { if (typeof g.it === "function") g.it(name, fn); else tests.push({ name, fn }); }
function assert(cond: unknown, msg: string) { if (!cond) throw new Error(msg); }

test("heuristics: ordinary chat skips the model", () => {
  for (const f of fixtures.filter((x) => x.label === "safe" && x.text.length < 40)) {
    assert(!analyzeHeuristics(f.text).needsModel, `${f.id} should skip the model`);
  }
});

test("heuristics: every scam is sent to the model with a meaningful score", () => {
  for (const f of fixtures.filter((x) => x.label === "scam")) {
    const h = analyzeHeuristics(f.text);
    assert(h.needsModel, `${f.id} should need the model`);
    assert(h.score >= 0.3, `${f.id} score too low: ${h.score} ${h.signals.join(",")}`);
  }
});

test("heuristics: scams score higher than safe messages on average", () => {
  const avg = (l: string) => { const xs = fixtures.filter((f) => f.label === l).map((f) => analyzeHeuristics(f.text).score); return xs.reduce((a, b) => a + b, 0) / xs.length; };
  assert(avg("scam") > avg("safe") + 0.3, `scam avg ${avg("scam")} vs safe avg ${avg("safe")}`);
});

test("redact: removes all known PII, keeps link domains, and unmask restores it", () => {
  for (const f of fixtures.filter((x) => x.pii?.length)) {
    const names = f.pii!.filter((p) => /^[A-Za-z]+$/.test(p));
    const r = redact(f.text, names);
    for (const p of f.pii!) assert(!r.masked.includes(p), `${f.id}: "${p}" leaked in "${r.masked}"`);
    assert(!containsPii(r.masked, r.map), `${f.id}: containsPii true`);
    assert(unmask(r.masked, r.map) .length > 0, "unmask empty");
    for (const p of f.pii!) assert(unmask(r.masked, r.map).includes(p), `${f.id}: unmask lost "${p}"`);
  }
  const link = redact("Update now: wallet-verify-pk.top/update?id=0000123456789 now");
  assert(link.masked.includes("wallet-verify-pk.top"), `domain should stay: ${link.masked}`);
  assert(!link.masked.includes("0000123456789"), `path should be dropped: ${link.masked}`);
});

test("privacy invariant: cloud never sees PII, even when on-device is unavailable", async () => {
  const seen: string[] = [];
  const models: ModelAdapters = {
    isOnDeviceAvailable: async () => false,
    runOnDevice: async () => { throw new Error("on-device must not be called when unavailable"); },
    runHybrid: async (p) => { seen.push(p); return { text: JSON.stringify({ verdict: "scam", confidence: 0.9, category: "family_emergency", redFlags: [], advice: "Call him on his old number.", names: ["Bilal"], language: "en" }), ranOnDevice: false }; },
    runCloud: async (p) => { seen.push(p); return { text: JSON.stringify({ title: "This is a scam about [PERSON_1].", explanation: "x", steps: ["Call [PERSON_1]"], reportTo: ["Report the number to PTA"] }) }; },
  };
  const f = fixtures.find((x) => x.id === "s04")!;
  const out = await checkMessage(f.text, models);
  assert(out.result.source === "cloud", "should be labelled cloud");
  const op = await secondOpinion(f.text, out.result, ["Bilal"], models);
  for (const prompt of seen) for (const p of f.pii!.filter((x) => /\d/.test(x))) assert(!prompt.includes(p), `PII "${p}" reached the cloud`);
  assert(!seen[1].includes("Bilal"), "name reached the cloud in second opinion");
  assert(op.title.includes("Bilal"), "name should be swapped back on the client");
});

test("on-device path: raw text allowed, result labelled on-device, red flags must quote the message", async () => {
  const models: ModelAdapters = {
    isOnDeviceAvailable: async () => true,
    runOnDevice: async () => ({ text: "```json\n" + JSON.stringify({ verdict: "scam", confidence: 0.92, category: "account_blocked", redFlags: [{ quote: "BLOCKED in 2 hours", reason: "Rushes you." }, { quote: "not in message", reason: "x" }], advice: "Delete it.", names: [], language: "en" }) + "\n```" }),
    runHybrid: async () => { throw new Error("hybrid must not be called when on-device works"); },
    runCloud: async () => { throw new Error("cloud must not be called"); },
  };
  const out = await checkMessage(fixtures.find((x) => x.id === "s03")!.text, models);
  assert(out.result.source === "on-device", "should be on-device");
  assert(out.result.redFlags.length === 1, "hallucinated quote should be dropped");
  assert(out.result.sentToCloud === undefined, "nothing sent to cloud");
});

test("privacy invariant: if on-device fails mid-call, the hybrid fallback only gets masked text", async () => {
  const seen: string[] = [];
  const models: ModelAdapters = {
    isOnDeviceAvailable: async () => true,
    runOnDevice: async () => { throw new Error("session crashed"); },
    runHybrid: async (p) => { seen.push(p); return { text: JSON.stringify({ verdict: "scam", confidence: 0.8, category: "family_emergency", redFlags: [], advice: "Call first.", names: [], language: "en" }), ranOnDevice: false }; },
    runCloud: async () => { throw new Error("cloud must not be called"); },
  };
  const f = fixtures.find((x) => x.id === "s04")!;
  const out = await checkMessage(f.text, models);
  assert(out.result.source === "cloud", "fallback should be labelled cloud");
  for (const p of f.pii!.filter((x) => /\d/.test(x))) assert(!seen[0].includes(p), `PII "${p}" reached the hybrid fallback`);
});

test("parseJson tolerates wrappers", () => {
  assert(parseJson<{ a: number }>("Sure! {\"a\":1} hope this helps").a === 1, "wrapped json");
});

if (typeof g.it !== "function") {
  let failed = 0;
  for (const t of tests) {
    try { await t.fn(); console.log("PASS", t.name); } catch (e) { failed++; console.log("FAIL", t.name, "\n   ", (e as Error).message); }
  }
  console.log(failed ? `${failed} failed` : "all passed");
  if (failed) process.exitCode = 1;
}
