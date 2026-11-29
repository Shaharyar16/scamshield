// Cloud model choice + quota handling. Pure (no Firebase imports) so it can be unit-tested with fakes;
// firebase.ts plugs in the real getGenerativeModel.
//
// Remote Config picks the models (cloud_model_fast / cloud_model_deep, both gemini-3.5-flash-lite by default).
// When the deep model is out of quota (429 / RESOURCE_EXHAUSTED) we retry once with the fast model; if that is
// out of quota too, the caller gets a CloudBusy error and the card says so plainly.

export interface CloudModels {
  fast: string;
  deep: string;
}

export const DEFAULT_CLOUD_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_CLOUD_MODELS: CloudModels = { fast: DEFAULT_CLOUD_MODEL, deep: DEFAULT_CLOUD_MODEL };

/** Gemini in the cloud has hit its quota (daily or per-minute). */
export class CloudBusy extends Error {
  constructor(readonly model: string, cause?: unknown) {
    super(`Cloud model ${model} is out of quota (429)`);
    this.name = "CloudBusy";
    if (cause !== undefined) (this as { cause?: unknown }).cause = cause;
  }
}

/** True for HTTP 429 / RESOURCE_EXHAUSTED / quota errors, however the SDK wraps them. */
export function isQuotaError(e: unknown): boolean {
  if (e instanceof CloudBusy) return true;
  const x = e as { message?: unknown; status?: unknown; code?: unknown; customErrorData?: { status?: unknown; statusText?: unknown } } | null;
  if (x && typeof x === "object") {
    if (x.status === 429 || x.customErrorData?.status === 429) return true;
    if (x.customErrorData?.statusText === "RESOURCE_EXHAUSTED" || x.status === "RESOURCE_EXHAUSTED") return true;
  }
  const msg = String(x && typeof x === "object" && "message" in x ? x.message : e);
  return /\b429\b|resource[_ ]?exhausted|quota/i.test(msg);
}

/**
 * Runs `call` with the deep model; on a quota error retries once with the fast model (when it is a different
 * model). Any quota error that is left becomes CloudBusy. Other errors pass through unchanged.
 */
export async function withQuotaFallback<T>(models: CloudModels, call: (model: string) => Promise<T>): Promise<T> {
  try {
    return await call(models.deep);
  } catch (e) {
    if (!isQuotaError(e)) throw e;
    if (models.fast === models.deep) throw new CloudBusy(models.deep, e);
    console.warn(`Cloud model ${models.deep} is out of quota; retrying once with ${models.fast}`);
    try {
      return await call(models.fast);
    } catch (e2) {
      throw isQuotaError(e2) ? new CloudBusy(models.fast, e2) : e2;
    }
  }
}

/** One model object per (mode, model name, schema object). Schemas are module constants, so a WeakMap keyed by them is enough. */
export class ModelCache<M> {
  private byKey = new Map<string, WeakMap<object, M>>();
  constructor(private readonly make: (mode: string, model: string, schema: object) => M) {}
  get(mode: string, model: string, schema: object): M {
    const key = `${mode}|${model}`;
    let perSchema = this.byKey.get(key);
    if (!perSchema) this.byKey.set(key, (perSchema = new WeakMap()));
    let m = perSchema.get(schema);
    if (!m) perSchema.set(schema, (m = this.make(mode, model, schema)));
    return m;
  }
}
