// "Spot the scam" practice (docs/features/practice.md): web glue over core practice.ts.
//
// PRIVACY / LOCALITY: messages are generated ONLY through `runOnDevice` (InferenceMode.ONLY_ON_DEVICE) or come
// from the bundled bank. This file never imports or calls runHybrid / runCloud, Firestore or analytics.
// Scores live in localStorage only.
import {
  generatePracticeItem,
  pickBankItem,
  planRound,
  updatePracticeStats,
  type ModelAdapters,
  type PracticeItem,
  type PracticeSlot,
  type PracticeStats,
} from "@scamshield/core";

export const PRACTICE_KEY = "scamshield.practice.v1";

/** How long a waiting user waits for Gemini Nano before we quietly use a practice-set message. */
export const WAIT_CAP_MS = 12_000;
/** A background (prefetch) generation may take longer: nobody is waiting on it yet. */
export const PREFETCH_TIMEOUT_MS = 45_000;

export type OnDeviceModels = Pick<ModelAdapters, "isOnDeviceAvailable" | "runOnDevice">;

export function readPracticeStats(): PracticeStats | null {
  try {
    const raw = globalThis.localStorage?.getItem(PRACTICE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<PracticeStats>;
    if (typeof p.bestScore !== "number" || !Number.isFinite(p.bestScore)) return null;
    return {
      bestScore: p.bestScore,
      roundsPlayed: typeof p.roundsPlayed === "number" ? p.roundsPlayed : 0,
      lastPlayedAt: typeof p.lastPlayedAt === "number" ? p.lastPlayedAt : 0,
    };
  } catch {
    return null;
  }
}

/** Records a finished round. Stores exactly the three numeric fields. Returns the new stats. */
export function recordRound(score: number, now = Date.now()): PracticeStats {
  const next = updatePracticeStats(readPracticeStats(), score, now);
  try {
    globalThis.localStorage?.setItem(
      PRACTICE_KEY,
      JSON.stringify({ bestScore: next.bestScore, roundsPlayed: next.roundsPlayed, lastPlayedAt: next.lastPlayedAt }),
    );
  } catch {
    /* storage blocked: the round still works */
  }
  return next;
}

function sleep(ms: number): Promise<"timeout"> {
  return new Promise((r) => setTimeout(() => r("timeout"), ms));
}

export interface RoundController {
  readonly slots: readonly PracticeSlot[];
  /** Start generating message i in the background (no-op if started or out of range). */
  prefetch(i: number): void;
  /** Message i. Waits at most `WAIT_CAP_MS` for the device model, then uses a practice-set message. */
  get(i: number): Promise<PracticeItem>;
  /** True once message i is ready without waiting. */
  isReady(i: number): boolean;
}

/**
 * One round: 10 planned slots, each filled by Gemini Nano on this laptop when possible, else the bank.
 * Generation runs one at a time (Nano on a CPU laptop handles one session well), in slot order.
 */
export function createRound(
  models: OnDeviceModels,
  opts: { rng?: () => number; waitCapMs?: number; prefetchTimeoutMs?: number; onDevice?: boolean } = {},
): RoundController {
  const rng = opts.rng ?? Math.random;
  const waitCap = opts.waitCapMs ?? WAIT_CAP_MS;
  const slots = planRound(rng);
  const used = new Set<string>();
  const jobs = new Map<number, Promise<PracticeItem>>();
  const settled = new Map<number, PracticeItem>();
  let chain: Promise<unknown> = Promise.resolve();

  const start = (i: number): Promise<PracticeItem> => {
    let job = jobs.get(i);
    if (job) return job;
    if (opts.onDevice === false) {
      // Nano isn't ready: the practice set is instant, no model call at all.
      const item = pickBankItem(slots[i], used, rng);
      job = Promise.resolve(item);
    } else {
      const run = () =>
        generatePracticeItem(slots[i], models, used, rng, { timeoutMs: opts.prefetchTimeoutMs ?? PREFETCH_TIMEOUT_MS });
      job = chain.then(run, run);
      chain = job.catch(() => undefined);
    }
    job = job.then((item) => {
      if (!settled.has(i)) settled.set(i, item);
      return settled.get(i)!;
    });
    jobs.set(i, job);
    return job;
  };

  return {
    slots,
    prefetch(i) {
      if (i >= 0 && i < slots.length) void start(i);
    },
    isReady: (i) => settled.has(i),
    async get(i) {
      if (settled.has(i)) return settled.get(i)!;
      const res = await Promise.race([start(i), sleep(waitCap)]);
      if (res !== "timeout") return res;
      // Too slow for someone who is waiting: use the practice set for this slot. A late model answer is dropped.
      if (!settled.has(i)) settled.set(i, pickBankItem(slots[i], used, rng));
      return settled.get(i)!;
    },
  };
}
