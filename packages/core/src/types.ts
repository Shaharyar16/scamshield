export type Verdict = "safe" | "suspicious" | "scam";

export type ScamCategory =
  | "fake_prize"
  | "account_blocked"
  | "family_emergency"
  | "courier_fee"
  | "fake_job"
  | "fake_payment"
  | "investment"
  | "phishing_link"
  | "other"
  | "none";

export type Language = "en" | "roman_urdu" | "urdu" | "other";

/** Where a check actually ran. */
export type Source = "rules" | "on-device" | "cloud";

export interface RedFlag {
  /** Exact substring of the original message, so the UI can underline it. */
  quote: string;
  /** Plain-language reason, written for a worried parent. */
  reason: string;
}

export interface CheckResult {
  verdict: Verdict;
  /** 0..1 */
  confidence: number;
  category: ScamCategory;
  redFlags: RedFlag[];
  /** One plain next step. */
  advice: string;
  language: Language;
  source: Source;
  latencyMs: number;
  /** Signals found by stage 0, for the "under the hood" page. */
  signals: string[];
  /** Highest stage reached: 0 = rules, 1 = verdict model, 2 = cloud second opinion. */
  stage: 0 | 1 | 2;
  /** The exact text that left the device, if any (always masked). */
  sentToCloud?: string;
}

export interface SecondOpinion {
  title: string;
  explanation: string;
  steps: string[];
  reportTo: string[];
  /** Text after placeholders were swapped back on the client. */
  maskedPayload: string;
  latencyMs: number;
}

/** Adapters are implemented by the apps with Firebase AI Logic. Core never imports Firebase. */
export interface ModelAdapters {
  /** True when Gemini Nano can run right now on this device. */
  isOnDeviceAvailable(): Promise<boolean>;
  /**
   * On-device-only call (InferenceMode.ONLY_ON_DEVICE). The SDK throws instead of falling back,
   * so this is the ONLY adapter that may receive unmasked text.
   */
  runOnDevice(prompt: string, schema: object): Promise<{ text: string }>;
  /**
   * Hybrid call (InferenceMode.PREFER_ON_DEVICE). Returns the raw JSON text.
   * The SDK can silently run this in the cloud (its own availability/compatibility checks),
   * so it must only ever receive MASKED text. `ranOnDevice` comes from response.inferenceSource.
   */
  runHybrid(prompt: string, schema: object): Promise<{ text: string; ranOnDevice?: boolean }>;
  /** Cloud-only call (InferenceMode.ONLY_IN_CLOUD). Must only ever receive masked text. */
  runCloud(prompt: string, schema: object): Promise<{ text: string }>;
}

export interface CheckOptions {
  /** Below this confidence, escalate to the cloud automatically. From Remote Config. */
  escalationThreshold?: number;
  /** Master switch for cloud second opinions. From Remote Config. */
  cloudEscalationEnabled?: boolean;
  /** Extra keywords from Remote Config, added to stage 0. */
  extraKeywords?: string[];
  /** If true, the user wants to be asked before any cloud call. */
  askBeforeCloud?: boolean;
  /** Clock injection for tests. */
  now?: () => number;
}
