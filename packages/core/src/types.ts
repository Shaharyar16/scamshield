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
  /**
   * Why a result came from the rules only (source "rules"). Unset when a model ran.
   * - ordinary: plain chat, no model needed
   * - on_device_unavailable: Nano not ready and the cloud is switched off (Remote Config)
   * - cloud_not_allowed: Nano not ready and the user asked to be asked before any cloud call
   *   (re-run with `userConfirmed: true` after they agree)
   * - model_error: the model failed or returned unusable output
   * - model_timeout: Gemini Nano didn't answer within onDeviceTimeoutMs (a stuck session); nothing was sent to the cloud
   */
  reason?: RulesReason;
  /** Set when core moved the model's verdict down one step because stage 0 found no evidence (Under the hood shows it). */
  calibrated?: Calibration;
  /**
   * Phase 8. Only on the early result given to `CheckOptions.onEarlyResult`, never on what checkMessage returns.
   * verdict, confidence, category and calibration are already the final ones (the model wrote them first and they
   * never change); redFlags are the quick look's and advice is the category's next step until the model's own
   * details arrive. Apps say which part is still loading.
   */
  partial?: true;
  /**
   * Task 9.2b: the learned first check ("Learned check (on this device)"), on every result checkMessage returns.
   * Computed locally from the raw text; nothing is sent anywhere. Information only unless the ship gate passed
   * (docs/eval/LEARNED.md): then `used` is true when it turned a rules "safe" into "Check first".
   */
  learned?: LearnedInfo;
}

/** The learned first check on one message (see packages/core/src/learned.ts). */
export interface LearnedInfo {
  /** 0..1 (4 dp): how much the message looks like the spam / scam training examples. */
  score: number;
  /** The model's threshold; `flagged` = score >= threshold. */
  threshold: number;
  flagged: boolean;
  /**
   * True only when the learned check changed this verdict (a rules "safe" -> "suspicious"; `reason` keeps the rules'
   * own reason, e.g. "ordinary"). Never for a model verdict. Always false while the ship gate is closed.
   */
  used: boolean;
  /** The n-grams that pushed the score up most (max 5; weight = logit contribution, 4 dp). Raw text: keep on the client. */
  top: { text: string; kind: "word" | "pair" | "chars"; weight: number }[];
}

export interface Calibration { from: Verdict; to: Verdict; reason: "no_rule_evidence" | "safety_notice" | "reassurance" | "weak_evidence" | "rule_floor" | "low_risk_link" | "weak_only" }

export type RulesReason = "ordinary" | "on_device_unavailable" | "cloud_not_allowed" | "model_error" | "model_timeout";

export interface SecondOpinion {
  /** The cloud's own verdict; may correct the on-device one. */
  verdict: Verdict;
  /** 0..1 */
  confidence: number;
  category: ScamCategory;
  /**
   * Always 2. secondOpinion() does not mutate the first CheckResult: the app sets
   * `result.stage = op.stage` (and may adopt op.verdict) when it shows the second opinion.
   */
  stage: 2;
  title: string;
  explanation: string;
  steps: string[];
  reportTo: string[];
  /** The exact masked text that was sent to the cloud (placeholders, no personal data). */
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
   * OPTIONAL (Phase 8). Same as runOnDevice (InferenceMode.ONLY_ON_DEVICE, the same guards, may receive raw text)
   * but streamed (`generateContentStream`): `onText` gets the whole answer so far after every chunk. Resolves with
   * the full text. Used by checkMessage only when the app passes `onEarlyResult`.
   */
  runOnDeviceStream?(prompt: string, schema: object, onText: (textSoFar: string) => void): Promise<{ text: string }>;
  /**
   * Hybrid call (InferenceMode.PREFER_ON_DEVICE). Returns the raw JSON text.
   * The SDK can silently run this in the cloud (its own availability/compatibility checks),
   * so it must only ever receive MASKED text. `ranOnDevice` comes from response.inferenceSource.
   */
  runHybrid(prompt: string, schema: object): Promise<{ text: string; ranOnDevice?: boolean }>;
  /** Cloud-only call (InferenceMode.ONLY_IN_CLOUD). Must only ever receive masked text. */
  runCloud(prompt: string, schema: object): Promise<{ text: string }>;
  /**
   * OPTIONAL. On-device-only image call (ONLY_ON_DEVICE with image input). Absent = images unsupported.
   * Screenshots can't be masked, so there is no hybrid or cloud equivalent, ever.
   */
  runOnDeviceImage?(prompt: string, image: ImageInput, schema: object): Promise<{ text: string }>;
  /** OPTIONAL. True when Nano can take image input right now (same createOptions as runOnDeviceImage). */
  isOnDeviceImageAvailable?(): Promise<boolean>;
}

export interface ImageInput {
  mimeType: "image/png" | "image/jpeg";
  /** Base64 without the data: prefix. */
  base64: string;
}

export type ScreenshotArea = "amount" | "time" | "date" | "name" | "reference" | "status_bar" | "logo" | "layout" | "other";

export interface ScreenshotFinding {
  finding: string;
  why: string;
  area: ScreenshotArea;
  /** x, y, w, h in percent of the image (0..100). Absent when the model gave none or an invalid one: use the pin rail. */
  box?: [number, number, number, number];
}

/**
 * Screenshot verdicts use "check first" semantics: the UI ALWAYS shows the amber "Check first" stamp,
 * even for `verdict: "safe"` ("No edits found"), because a screenshot is never proof of payment.
 * `stamp` is the literal "check_first" so a renderer can't pick a green stamp by mistake.
 */
export interface ScreenshotResult {
  verdict: Verdict;
  /** looks_edited (scam), cant_confirm (suspicious), no_edits_found (safe). */
  editSignal: "looks_edited" | "cant_confirm" | "no_edits_found";
  stamp: "check_first";
  confidence: number;
  findings: ScreenshotFinding[];
  advice: string;
  source: "on-device";
  latencyMs: number;
  stage: 1;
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
  /**
   * The user has just agreed to this one cloud call (e.g. tapped "Explain in detail" and confirmed).
   * Overrides askBeforeCloud for this call only. Never overrides cloudEscalationEnabled === false.
   */
  userConfirmed?: boolean;
  /**
   * Words the user chose to hide ("Anything else to hide?"). Always masked on every path that can reach the
   * cloud (masked hybrid verdict, second opinion), even common words. Never sent anywhere themselves.
   */
  extraNames?: string[];
  /** Pause before the single on-device retry (default 300 ms). Tests pass 0. */
  onDeviceRetryDelayMs?: number;
  /** Give up on an on-device call after this long (default 90000). A stuck Nano session otherwise waits forever. */
  onDeviceTimeoutMs?: number;
  /**
   * After an on-device timeout, go on to the masked hybrid/cloud verdict (still subject to cloudGate). Default false:
   * the check returns the rules-only verdict with reason "model_timeout". Apps decide.
   */
  cloudAfterTimeout?: boolean;
  /**
   * Task 9.2b: let the learned first check turn a stage-0 (source "rules") "safe" into "suspicious". Default
   * LEARNED_SHIPS, the ship-gate result recorded in learned/model.json (currently false: information only). It never
   * makes "scam", never lowers a verdict and never touches a model verdict.
   */
  learnedBlend?: boolean;
  /** Language the cloud second opinion writes in: the UI language ("ur" = everyday Urdu). Default "en". */
  replyLang?: "en" | "ur";
  /**
   * Phase 8. Called at most once, as soon as Gemini Nano's streamed answer holds verdict, confidence and category
   * (seconds before the red flags and advice). The result has `partial: true`. Needs `runOnDeviceStream`; only on
   * the on-device path. A listener that throws is ignored.
   */
  onEarlyResult?: (early: CheckResult) => void;
  /** Clock injection for tests. */
  now?: () => number;
}
