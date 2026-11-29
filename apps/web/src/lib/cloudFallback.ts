// Cloud model choice + quota fallback (free tier: gemini-3.5-flash has a small daily quota).
// Pure: no Firebase imports, so it is unit-tested with fake models.
// PRIVACY: the retry sends the SAME prompt (already masked by core) to another cloud model; nothing new leaves.

export const LITE_MODEL = "gemini-3.5-flash-lite";

/** 429 / RESOURCE_EXHAUSTED / quota / rate limit, as the AI Logic SDK reports it (message or status). */
export function isQuotaError(e: unknown): boolean {
  const o = e as { message?: unknown; status?: unknown; code?: unknown; customErrorData?: { status?: unknown } } | null;
  const text = [o?.message, o?.status, o?.code, o?.customErrorData?.status, typeof e === "string" ? e : ""].map((x) => String(x ?? "")).join(" ");
  return /\b429\b|quota|resource[_ ]?exhausted|rate.?limit/i.test(text);
}

/** True when the quota error says the daily allowance is used up (vs a per-minute limit). */
export function isDailyQuota(e: unknown): boolean {
  const msg = String((e as { message?: unknown } | null)?.message ?? e);
  return /per.?day|perday|daily/i.test(msg);
}

/** Thrown when every model we tried is out of quota. The message keeps "429 quota" so the session maps it to "busy". */
export class CloudQuotaExhausted extends Error {
  constructor(
    readonly daily: boolean,
    readonly tried: readonly string[],
  ) {
    super(`429 quota exhausted for ${tried.join(", ")}${daily ? " (daily limit)" : ""}`);
    this.name = "CloudQuotaExhausted";
  }
}

export interface FallbackResult<T> {
  value: T;
  /** The model that answered. */
  model: string;
  /** True when the first model was out of quota and the fallback answered. */
  fellBack: boolean;
}

/**
 * Run with `primary`; on a quota error retry ONCE with `fallback` (same prompt). Other errors are rethrown as-is.
 * If the fallback is the same model, or also out of quota, throws CloudQuotaExhausted.
 */
export async function withQuotaFallback<T>(primary: string, fallback: string, run: (model: string) => Promise<T>): Promise<FallbackResult<T>> {
  try {
    return { value: await run(primary), model: primary, fellBack: false };
  } catch (e) {
    if (!isQuotaError(e)) throw e;
    if (fallback === primary) throw new CloudQuotaExhausted(isDailyQuota(e), [primary]);
    console.warn(`Cloud model ${primary} is out of quota; retrying once with ${fallback}.`);
    try {
      return { value: await run(fallback), model: fallback, fellBack: true };
    } catch (e2) {
      if (!isQuotaError(e2)) throw e2;
      throw new CloudQuotaExhausted(isDailyQuota(e2) || isDailyQuota(e), [primary, fallback]);
    }
  }
}

/** Remote Config model names must look like a Gemini model id; anything else uses the default. */
export function safeModelName(v: string | undefined, fallback: string): string {
  const s = (v ?? "").trim();
  return /^gemini-[a-z0-9.-]{1,60}$/i.test(s) ? s : fallback;
}
