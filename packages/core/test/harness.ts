// Tiny test harness so every test file runs under Vitest (globals: true) AND plain Node
// (node --experimental-strip-types test/run-node.ts). Under Vitest, `test()` registers with the global `it`;
// under Node it queues the case and run-node.ts runs the queue.
import { readFileSync } from "node:fs";
import type { ModelAdapters, ScamCategory } from "../src/types.ts";

export interface Fixture {
  id: string;
  label: "scam" | "suspicious" | "safe";
  text: string;
  /** Personal data in the message that must never reach a cloud-capable adapter. */
  pii?: string[];
  category?: ScamCategory;
  lang?: "en" | "roman_urdu" | "urdu";
}

export const fixtures: Fixture[] = JSON.parse(readFileSync(new URL("./fixtures/messages.json", import.meta.url), "utf8"));
/**
 * Red-team set (RT1): invented scams typed the way real people type (lowercase, "u"/"ur", 10000rs / 10k / 10 hazar,
 * Roman Urdu, Urdu script, typos) and tricky safe messages. Kept apart from messages.json (the Android parity golden
 * is built from that file). Ids rt-sNNN (scam), rt-nNNN (safe).
 */
export const redteam: Fixture[] = JSON.parse(readFileSync(new URL("./fixtures/redteam.json", import.meta.url), "utf8"));
export const fixture = (id: string): Fixture => {
  const f = fixtures.find((x) => x.id === id);
  if (!f) throw new Error(`no fixture ${id}`);
  return f;
};

type Case = { name: string; fn: () => void | Promise<void> };
const queue: Case[] = [];
const g = globalThis as unknown as { it?: (n: string, f: () => unknown) => void };

export function test(name: string, fn: Case["fn"]): void {
  if (typeof g.it === "function") g.it(name, fn);
  else queue.push({ name, fn });
}

export function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

export function eq<T>(actual: T, expected: T, msg: string): void {
  if (actual !== expected) throw new Error(`${msg}: expected ${String(expected)}, got ${String(actual)}`);
}

export async function assertRejects(fn: () => Promise<unknown>, check: (e: unknown) => boolean, msg: string): Promise<void> {
  try { await fn(); } catch (e) { if (check(e)) return; throw new Error(`${msg}: wrong error ${(e as Error).message}`); }
  throw new Error(`${msg}: did not throw`);
}

/** Runs queued cases (plain Node only). Returns the number of failures. */
export async function runQueued(): Promise<number> {
  let failed = 0;
  for (const t of queue) {
    try { await t.fn(); console.log("PASS", t.name); } catch (e) { failed++; console.log("FAIL", t.name, "\n   ", (e as Error).message); }
  }
  console.log(`${queue.length - failed}/${queue.length} passed`);
  return failed;
}

/** The message block inside a verdict/second-opinion prompt (the template's own example text is excluded). */
export function messageBlock(prompt: string): string {
  const m = prompt.match(/"""\n([\s\S]*)\n"""/);
  return m ? m[1] : prompt;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const norm = (s: string) => s.replace(/[\s-]/g, "").toLowerCase();

/** True if a PII value appears in text: names as whole words, numbers ignoring spaces/dashes. */
export function leaks(text: string, pii: string): boolean {
  if (/\d|[۰-۹]|@/.test(pii)) return norm(text).includes(norm(pii));
  return new RegExp(`(?<![\\p{L}\\[])${escapeRe(pii)}(?![\\p{L}\\]])`, "iu").test(text);
}

export interface Recorder {
  models: ModelAdapters;
  onDevice: string[];
  hybrid: string[];
  cloud: string[];
}

/**
 * Mock adapters. `reply` builds the model's JSON; the default echoes the fixture label.
 * available: what isOnDeviceAvailable() says. onDeviceThrows: Nano fails mid-call.
 */
export function recorder(opts: {
  available: boolean;
  onDeviceThrows?: boolean;
  hybridRanOnDevice?: boolean;
  reply?: (prompt: string) => object;
  cloudReply?: (prompt: string) => object;
}): Recorder {
  const rec: Recorder = { onDevice: [], hybrid: [], cloud: [], models: undefined as unknown as ModelAdapters };
  const reply = opts.reply ?? (() => ({ verdict: "scam", confidence: 0.9, category: "other", redFlags: [], advice: "Don't reply.", names: [], language: "en" }));
  const cloudReply = opts.cloudReply ?? (() => ({ verdict: "scam", confidence: 0.95, category: "other", title: "This is a scam.", explanation: "x", steps: ["Don't reply."], reportTo: ["Report the number to PTA"] }));
  rec.models = {
    isOnDeviceAvailable: async () => opts.available,
    runOnDevice: async (p) => {
      rec.onDevice.push(p);
      if (!opts.available) throw new Error("runOnDevice called while on-device is unavailable");
      if (opts.onDeviceThrows) throw new Error("session crashed");
      return { text: JSON.stringify(reply(p)) };
    },
    runHybrid: async (p) => { rec.hybrid.push(p); return { text: JSON.stringify(reply(p)), ranOnDevice: opts.hybridRanOnDevice ?? false }; },
    runCloud: async (p) => { rec.cloud.push(p); return { text: JSON.stringify(cloudReply(p)) }; },
  };
  return rec;
}
