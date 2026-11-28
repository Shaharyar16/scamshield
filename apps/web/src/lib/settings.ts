// User privacy settings (edited on /privacy in Tier 2). Stored in localStorage; every access is guarded
// because storage can be blocked or throw.

export interface Settings {
  /** Ask before any cloud call (automatic escalation is then off). */
  askBeforeCloud: boolean;
  /** While Gemini Nano downloads, check masked text in the cloud instead of a quick check only. */
  cloudWhileDownloading: boolean;
  shareReports: boolean;
  largeText: boolean;
}

export const SETTINGS_KEY = "scamshield.settings.v1";
export const DEFAULT_SETTINGS: Settings = { askBeforeCloud: false, cloudWhileDownloading: true, shareReports: true, largeText: false };

export function readSettings(): Settings {
  try {
    const raw = globalThis.localStorage?.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    const out = { ...DEFAULT_SETTINGS };
    for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) if (typeof parsed[k] === "boolean") out[k] = parsed[k];
    return out;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function writeSettings(patch: Partial<Settings>): Settings {
  const next = { ...readSettings(), ...patch };
  try {
    globalThis.localStorage?.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch {
    /* storage blocked: keep defaults */
  }
  return next;
}

// ---------- feedback ("It's not a scam"), metadata only, never message text ----------

export const FEEDBACK_KEY = "scamshield.feedback.v1";
export interface FeedbackEntry {
  at: number;
  kind: "not_scam" | "is_scam";
  verdict: string;
  category: string;
  source: string;
}

export function addFeedback(entry: FeedbackEntry): void {
  try {
    const list = JSON.parse(globalThis.localStorage?.getItem(FEEDBACK_KEY) ?? "[]") as FeedbackEntry[];
    list.push(entry);
    globalThis.localStorage?.setItem(FEEDBACK_KEY, JSON.stringify(list.slice(-200)));
  } catch {
    /* ignore */
  }
}

export function removeLastFeedback(at: number): void {
  try {
    const list = JSON.parse(globalThis.localStorage?.getItem(FEEDBACK_KEY) ?? "[]") as FeedbackEntry[];
    globalThis.localStorage?.setItem(FEEDBACK_KEY, JSON.stringify(list.filter((e) => e.at !== at)));
  } catch {
    /* ignore */
  }
}
