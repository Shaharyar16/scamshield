// User privacy settings (edited on /privacy in Tier 2). Stored in localStorage; every access is guarded
// because storage can be blocked or throw.

export interface Settings {
  /** Ask before any cloud call (automatic escalation is then off). */
  askBeforeCloud: boolean;
  /** While Gemini Nano downloads, check masked text in the cloud instead of a quick check only. */
  cloudWhileDownloading: boolean;
  shareReports: boolean;
  largeText: boolean;
  /** Date.now() of the last change (last-write-wins with the extension, later). */
  updatedAt?: number;
}

export const SETTINGS_KEY = "scamshield.settings.v1";
// QA1-P0-01: ask before the cloud by default. Rules can miss an unusual name, so the user sees the masked text first.
export const DEFAULT_SETTINGS: Settings = { askBeforeCloud: true, cloudWhileDownloading: true, shareReports: true, largeText: false };

const BOOL_KEYS = ["askBeforeCloud", "cloudWhileDownloading", "shareReports", "largeText"] as const;
/** In-memory copy, used when storage is blocked (choices then last for this tab only). */
let memory: Settings | null = null;
const listeners = new Set<() => void>();
let snapshot: Settings | null = null;

/** Merges stored JSON over the defaults; ignores unknown keys and wrong types. */
export function parseSettings(raw: string | null | undefined): Settings {
  if (!raw) return DEFAULT_SETTINGS;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Settings = { ...DEFAULT_SETTINGS };
    for (const k of BOOL_KEYS) if (typeof parsed?.[k] === "boolean") out[k] = parsed[k] as boolean;
    if (typeof parsed?.updatedAt === "number") out.updatedAt = parsed.updatedAt;
    return out;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function readSettings(): Settings {
  if (memory) return memory;
  try {
    return parseSettings(globalThis.localStorage?.getItem(SETTINGS_KEY));
  } catch {
    return DEFAULT_SETTINGS;
  }
}
export const loadSettings = readSettings;

/** True when settings can be saved in this browser (false in some private windows). */
export function settingsStorageAvailable(): boolean {
  try {
    const k = "__settings_probe";
    globalThis.localStorage?.setItem(k, "1");
    globalThis.localStorage?.removeItem(k);
    return !!globalThis.localStorage;
  } catch {
    return false;
  }
}

/** Saves immediately. Returns the new settings and whether they were persisted. */
export function writeSettings(patch: Partial<Settings>): Settings & { persisted?: boolean } {
  const next: Settings = { ...readSettings(), ...patch, updatedAt: Date.now() };
  let persisted = true;
  try {
    if (!globalThis.localStorage) throw new Error("no storage");
    globalThis.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    memory = null;
  } catch {
    persisted = false;
    memory = next;
  }
  snapshot = null;
  applyTextSize(next.largeText);
  listeners.forEach((l) => l());
  return { ...next, persisted };
}
export const saveSettings = writeSettings;

export function subscribeSettings(cb: () => void): () => void {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== SETTINGS_KEY) return;
    snapshot = null;
    applyTextSize(readSettings().largeText);
    cb();
  };
  globalThis.addEventListener?.("storage", onStorage);
  return () => {
    listeners.delete(cb);
    globalThis.removeEventListener?.("storage", onStorage);
  };
}

/** Stable snapshot for useSyncExternalStore. */
export function getSettingsSnapshot(): Settings {
  return (snapshot ??= readSettings());
}

/** `largeText` sets <html data-text="large"> (root font-size 125%; styles/app.css). index.html does the same before paint. */
export function applyTextSize(large: boolean): void {
  const root = globalThis.document?.documentElement;
  if (!root) return;
  if (large) root.dataset.text = "large";
  else delete root.dataset.text;
}

/** "?text=large" → true, "?text=normal" → false, anything else → undefined (the extension's "Open dashboard" link). */
export function textParamFromUrl(search: string): boolean | undefined {
  const v = new URLSearchParams(search).get("text");
  return v === "large" ? true : v === "normal" ? false : undefined;
}

/** On load: apply ?text= once (save it, then drop it from the address bar without a reload). */
export function applyTextParam(): void {
  const loc = globalThis.location;
  if (!loc) return;
  const v = textParamFromUrl(loc.search);
  if (v === undefined) return;
  writeSettings({ largeText: v });
  const url = new URL(loc.href);
  url.searchParams.delete("text");
  globalThis.history?.replaceState(globalThis.history.state, "", url.pathname + url.search + url.hash);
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
