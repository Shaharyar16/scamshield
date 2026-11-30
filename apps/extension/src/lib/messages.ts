// Typed message protocol between content scripts, the service worker, the offscreen document and extension pages.
//
//   content script / popup  --(Request)-->         service worker
//   service worker          --(OffscreenRequest)--> offscreen document (runs Firebase AI Logic + core)
//
// chrome.runtime.sendMessage broadcasts to every extension context (offscreen, popup, welcome), so
// offscreen requests carry `target: "offscreen"` and every listener ignores messages not meant for it.
//
// Privacy: requests from content scripts carry the raw message text only as far as the offscreen document,
// which is the only context that runs the pipeline. Names detected on-device stay in offscreen memory keyed by
// message id; they never appear in any response, in chrome.storage, or in a content script.

import type { CheckResult, FamilyAlertFields, Language, LinkReason, LinkRisk, ReportCategory, ScamWave, SecondOpinion, Source, UiLang, Verdict } from "@scamshield/core";

export type Site = "whatsapp" | "gmail";
export const SITES: readonly Site[] = ["whatsapp", "gmail"];

/** Same values as Chrome's LanguageModel.availability(). */
export type ModelStatus = "unavailable" | "downloadable" | "downloading" | "available";

// ---------- content script / extension page -> service worker ----------

export interface CheckRequest {
  type: "check";
  /** Unique per message (content scripts prefix it with the site). */
  id: string;
  text: string;
  site: Site;
  /** From the ScamShield practice chat / inbox: no family alerts, no reports (QA2-P1-06). */
  practice?: boolean;
}
/** Waits for the on-device verdict of a message whose check timed out (QA3-P0-01). */
export interface CheckLateRequest {
  type: "check-late";
  id: string;
}
export interface ExplainRequest {
  type: "explain";
  id: string;
  /** The user tapped "Ask Gemini for more detail": overrides ask-before-cloud for this one call. */
  userAsked?: boolean;
}
export interface FeedbackRequest {
  type: "feedback";
  id: string;
  notScam: boolean;
}
/** Popup / welcome page: model status + today's counters. */
export interface StatusRequest {
  type: "status";
}
/** Popup "Restart checker": close and recreate the offscreen document. */
export interface RestartRequest {
  type: "restart";
}
/**
 * Offscreen -> service worker event: masked text left the laptop for a message whose first check did not
 * (an automatic or user-requested second opinion). The SW moves that message's count to "cloud".
 */
export interface CloudUsedEvent {
  type: "cloud-used";
  from: Source;
}
/** Link check (link-check.md): only the host and the rule ids, never the path, query or message. */
export interface LinkModelCheckRequest {
  type: "link-model-check";
  domain: string;
  reasons: LinkReason[];
}
/** Only on the user's "Ask Gemini about this address" press. */
export interface LinkCloudCheckRequest {
  type: "link-cloud-check";
  domain: string;
  reasons: LinkReason[];
}
/** Remote Config snapshot (remote-config.md). */
export interface RcGetRequest {
  type: "rc:get";
}
export interface RcRefreshRequest {
  type: "rc:refresh";
}
/** Offscreen -> SW after every activate: SW stores it in chrome.storage.local["remoteConfig"]. */
export interface RcSnapshotEvent {
  type: "rc:snapshot";
  snapshot: RemoteSnapshot;
}
/** Family circle (family-circle.md): look a code up (for the consent screen), join, leave. */
export interface FamilyLookupRequest {
  type: "family-lookup";
  code: string;
}
export interface FamilyJoinRequest {
  type: "family-join";
  code: string;
  deviceLabel: string;
}
export interface FamilyLeaveRequest {
  type: "family-leave";
}
/** report-flow.md: masked preview of a checked message (built in the offscreen document). */
export interface ReportPreviewRequest {
  type: "report:preview";
  id: string;
}
/** "Anything else to hide?": re-mask with one more word. */
export interface ReportHideRequest {
  type: "report:hide";
  id: string;
  word: string;
}
/** "Share this report": write the masked draft to Firestore `reports`. */
export interface ReportSubmitRequest {
  type: "report:submit";
  id: string;
}
/**
 * Content script -> SW (whatsapp-warning.md 2c): a message on this tab got a scam / check-first verdict. Only the
 * verdict and whether the page is hidden; the SW shows a fixed-text notification if the tab is in the background.
 */
export interface BgAlertRequest {
  type: "bg-alert";
  site: Site;
  verdict: "scam" | "suspicious";
  hidden: boolean;
}
/** Content script -> SW: structure-only watcher health for the popup's diagnostic line (counts and a time). */
export interface SiteDiagRequest {
  type: "site-diag";
  site: "whatsapp";
  chat: boolean;
  incoming: number;
  lastCheck: number | null;
}
/**
 * Content script -> SW (whatsapp-warning.md 2a): the last-message preview of an UNREAD chat-list row. Checked on this
 * laptop only (rules, plus Gemini Nano when it is free): never the cloud, never escalated, never remembered or counted.
 */
export interface PreviewCheckRequest {
  type: "preview-check";
  text: string;
  site: "whatsapp";
}
/** Content script -> SW: structure-only chat-list health for the popup (whether the list was recognised, counts). */
export interface ListDiagRequest {
  type: "list-diag";
  site: "whatsapp";
  found: boolean;
  rows: number;
  marked: number;
}
/**
 * Content script -> SW (ask-family.md, 9.3): the masked "Ask family before you pay" text for a checked message.
 * Built in the offscreen document next to the raw text and on-device names; only the masked text comes back.
 */
export interface AskFamilyRequest {
  type: "ask-family";
  id: string;
  lang: UiLang;
}
/** Popup -> SW (scam-wave.md, 9.4): the "Going around this week" wave, from masked community reports (cached 6 h). */
export interface ScamWaveRequest {
  type: "scam-wave";
}
export type Request =
  | AskFamilyRequest | ScamWaveRequest
  | BgAlertRequest | SiteDiagRequest | PreviewCheckRequest | ListDiagRequest
  | CheckRequest | CheckLateRequest | ExplainRequest | FeedbackRequest | StatusRequest | RestartRequest | CloudUsedEvent
  | LinkModelCheckRequest | LinkCloudCheckRequest | RcGetRequest | RcRefreshRequest | RcSnapshotEvent
  | FamilyLookupRequest | FamilyJoinRequest | FamilyLeaveRequest
  | ReportPreviewRequest | ReportHideRequest | ReportSubmitRequest;

export const REMOTE_KEYS = [
  "escalation_threshold", "cloud_escalation_enabled", "scam_keywords_extra", "prompt_version", "community_enabled",
  "cloud_model_fast", "cloud_model_deep", "scam_wave_enabled", "scam_wave_min_reports", "scam_wave_category",
] as const;
export type RemoteKey = (typeof REMOTE_KEYS)[number];
export interface RemoteValues {
  /** 9.4 "Going around this week" banner (scam_wave_*). Optional so older stored snapshots still parse. */
  scamWave?: { enabled: boolean; minReports: number; category: string };
  escalationThreshold: number;
  cloudEscalationEnabled: boolean;
  scamKeywordsExtra: string[];
  promptVersion: string;
  communityEnabled: boolean;
  /** Cloud model for the PREFER_ON_DEVICE fallback and the quota retry. */
  cloudModelFast: string;
  /** Cloud model for masked second opinions and link reads. */
  cloudModelDeep: string;
}
export interface RemoteSnapshot {
  values: RemoteValues;
  raw: Record<RemoteKey, string>;
  sources: Record<RemoteKey, "static" | "default" | "remote">;
  status: "no-fetch-yet" | "fetching" | "success" | "failure" | "throttle";
  fetchedAt: number | null;
  activePromptVersion: string;
}

/** Standard error codes so the UI can pick the right copy. Other strings are shown as "unknown". */
export type ErrorCode =
  | "privacy" // masking could not hide every name/number; nothing was sent
  | "offline"
  | "cloud_disabled" // Remote Config switched cloud second opinions off
  | "ask_first" // the user wants to be asked before any cloud call
  | "model" // the model failed or returned unusable output
  | "busy" // Gemini in the cloud is out of quota (429 / RESOURCE_EXHAUSTED), even after the fast-model retry
  | "site_disabled"
  | "empty_message"
  | "unknown_message" // offscreen no longer remembers this message (e.g. it was restarted)
  | "unknown";

/** Optional per-check settings the service worker reads from chrome.storage and passes to the offscreen document. */
export interface CheckSettings {
  /** null / undefined = automatic: ask first while Gemini Nano isn't available. */
  askBeforeCloud?: boolean | null;
  /** UI language: the cloud second opinion answers in it (QA8B-P2-09). Background sends the whole Settings object. */
  uiLang?: "en" | "ur";
}

export type Failure = { ok: false; error: string };
/**
 * `askFirst`: cloud help needs a tap for this message (ask-before-cloud on, or automatic and Nano unavailable).
 * `cloudPreview`: then, exactly the masked text a tap would send (placeholders only; no names, no map).
 */
/** `timedOut`: Gemini Nano didn't answer in time, so `result` is the instant rules result (QA2-P1-02). */
/** `late`: Gemini Nano is still working on it; ask with `check-late` for the upgraded result (QA3-P0-01). */
export type CheckResponse = { ok: true; result: CheckResult; askFirst?: boolean; cloudPreview?: string; timedOut?: boolean; late?: boolean } | Failure;
/** The on-device verdict that came after the timeout. */
export type CheckLateResponse = { ok: true; result: CheckResult; askFirst?: boolean; cloudPreview?: string } | Failure;
/** A preview verdict: only these fields reach the content script (no flags, no names). Never "cloud". */
export type PreviewCheckResponse = { ok: true; verdict: Verdict; source: "rules" | "on-device" } | Failure;
export type ExplainResponse = { ok: true; opinion: SecondOpinion } | Failure;
export type FeedbackResponse = { ok: true } | Failure;
export interface StatusInfo {
  model: ModelStatus;
  /** Remote Config cloud_escalation_enabled. */
  cloudEnabled: boolean;
  /** Last download progress reported by a page that started the download (0..1), if any. */
  downloadProgress?: number;
  /** Cloud plumbing inside the offscreen document. */
  cloud: { auth: boolean; appCheck: boolean; error?: string };
}
export type StatusResponse = ({ ok: true } & StatusInfo) | Failure;
export type LinkModelResponse = { ok: true; risk: LinkRisk; reason: string; latencyMs: number } | Failure;
export type LinkCloudResponse = { ok: true; risk: LinkRisk; reason: string; latencyMs: number; sent: string } | Failure;
export type RcResponse = { ok: true; snapshot: RemoteSnapshot } | Failure;
export type FamilyLookupResponse = { ok: true; familyName: string } | Failure;
export type FamilyJoinResponse = { ok: true; familyId: string; familyName: string } | Failure;
/** Exactly what will be written (maskedText) plus what the card shows. No names, no map, no raw text. */
export interface ReportPreview {
  maskedText: string;
  truncated: boolean;
  /** 7+ digits or an email left: "Share this report" stays disabled. */
  hasLongNumber: boolean;
  category: ReportCategory;
  language: Language;
  site: Site;
}
/**
 * Preview errors: "unknown_message" (offscreen forgot it), "privacy" (core could not make a safe copy),
 * "sharing_off" (user setting), "community_off" (Remote Config).
 */
export type ReportPreviewResponse = ({ ok: true } & ReportPreview) | Failure;
/** Submit errors: offline | permission-denied | unauthenticated | error | has_long_number | sharing_off | community_off | unknown_message. */
export type ReportSubmitResponse = { ok: true; already: boolean } | Failure;

/** The masked share text (core buildAskFamilyMessage). Errors: unknown_message | privacy | not_offered. */
export type AskFamilyResponse = { ok: true; text: string } | Failure;
/** `wave` null = no banner. */
export type ScamWaveResponse = { ok: true; wave: ScamWave | null } | Failure;
/** Category counts only (core aggregateReports rows, trimmed): no masked text crosses to the service worker. */
export interface WaveRow {
  category: ReportCategory;
  thisWeek: number;
  lastWeek: number;
}

export interface ResponseFor {
  "ask-family": AskFamilyResponse;
  "scam-wave": ScamWaveResponse;
  "bg-alert": { ok: true; shown: boolean } | Failure;
  "site-diag": FeedbackResponse;
  "preview-check": PreviewCheckResponse;
  "list-diag": FeedbackResponse;
  check: CheckResponse;
  "check-late": CheckLateResponse;
  explain: ExplainResponse;
  feedback: FeedbackResponse;
  status: StatusResponse;
  restart: FeedbackResponse;
  "cloud-used": FeedbackResponse;
  "link-model-check": LinkModelResponse;
  "link-cloud-check": LinkCloudResponse;
  "rc:get": RcResponse;
  "rc:refresh": RcResponse;
  "rc:snapshot": FeedbackResponse;
  "family-lookup": FamilyLookupResponse;
  "family-join": FamilyJoinResponse;
  "family-leave": FeedbackResponse;
  "report:preview": ReportPreviewResponse;
  "report:hide": ReportPreviewResponse;
  "report:submit": ReportSubmitResponse;
}

/** Sent with offscreen:check when this laptop is in a family circle with alerts on. */
export interface FamilyContext {
  deviceLabel: string;
}

// ---------- service worker -> offscreen document ----------

export type OffscreenRequest =
  | { target: "offscreen"; type: "offscreen:check"; id: string; text: string; site: Site; settings?: CheckSettings; family?: FamilyContext }
  | { target: "offscreen"; type: "offscreen:explain"; id: string; userAsked?: boolean; settings?: CheckSettings }
  | { target: "offscreen"; type: "offscreen:check-late"; id: string }
  /** Chat-list preview (2a): rules + ONLY_ON_DEVICE when the model is free. No hybrid, no cloud, nothing remembered. */
  | { target: "offscreen"; type: "offscreen:preview-check"; text: string }
  | { target: "offscreen"; type: "offscreen:forget"; id: string }
  | { target: "offscreen"; type: "offscreen:status" }
  | { target: "offscreen"; type: "offscreen:link-model"; domain: string; reasons: LinkReason[] }
  | { target: "offscreen"; type: "offscreen:link-cloud"; domain: string; reasons: LinkReason[]; settings?: CheckSettings }
  | { target: "offscreen"; type: "offscreen:rc"; refresh: boolean }
  | { target: "offscreen"; type: "offscreen:family-lookup"; code: string }
  | { target: "offscreen"; type: "offscreen:family-join"; code: string; deviceLabel: string }
  | { target: "offscreen"; type: "offscreen:family-leave"; familyId: string }
  | { target: "offscreen"; type: "offscreen:family-send"; familyId: string; alert: FamilyAlertFields; caughtAt: number }
  | { target: "offscreen"; type: "offscreen:report-preview"; id: string; word?: string }
  | { target: "offscreen"; type: "offscreen:ask-family"; id: string; lang: UiLang }
  /** One read of the 14-day window of masked community reports, aggregated to category counts. */
  | { target: "offscreen"; type: "offscreen:wave-rows" }
  /** `reported` = SHA-256 hashes of masked texts already shared from this laptop (chrome.storage.local, SW-owned). */
  | { target: "offscreen"; type: "offscreen:report-submit"; id: string; reported: string[] };

export interface OffscreenResponseFor {
  /** `alert` (masked, built next to the raw text) is for the SW only; it is stripped before content scripts see it. */
  "offscreen:check": CheckResponse | { ok: true; result: CheckResult; askFirst?: boolean; cloudPreview?: string; timedOut?: boolean; late?: boolean; alert?: FamilyAlertFields };
  /** `replaced`: the quick result it upgrades (for the popup counts). */
  "offscreen:check-late": ({ ok: true; result: CheckResult; askFirst?: boolean; cloudPreview?: string; replaced: Pick<CheckResult, "verdict" | "source"> }) | Failure;
  "offscreen:preview-check": PreviewCheckResponse;
  "offscreen:explain": ExplainResponse;
  "offscreen:forget": FeedbackResponse;
  "offscreen:status": ({ ok: true } & Omit<StatusInfo, "downloadProgress">) | Failure;
  "offscreen:link-model": LinkModelResponse;
  "offscreen:link-cloud": LinkCloudResponse;
  "offscreen:rc": RcResponse;
  "offscreen:family-lookup": FamilyLookupResponse;
  "offscreen:family-join": FamilyJoinResponse;
  "offscreen:family-leave": FeedbackResponse;
  "offscreen:family-send": FeedbackResponse;
  "offscreen:report-preview": ReportPreviewResponse;
  "offscreen:ask-family": AskFamilyResponse;
  "offscreen:wave-rows": { ok: true; rows: WaveRow[] } | Failure;
  /** `hash` (of the masked text) lets the SW remember it for the duplicate guard. */
  "offscreen:report-submit": { ok: true; already: boolean; hash: string } | Failure;
}

// ---------- guards ----------

const isObj = (m: unknown): m is Record<string, unknown> => typeof m === "object" && m !== null;
const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;

/** Validates messages arriving at the service worker (content scripts are less trusted than extension pages). */
export function parseRequest(m: unknown): Request | null {
  if (!isObj(m) || "target" in m) return null;
  switch (m.type) {
    case "check":
      return isStr(m.id) && typeof m.text === "string" && (SITES as readonly unknown[]).includes(m.site)
        ? { type: "check", id: m.id, text: m.text, site: m.site as Site, ...(m.practice === true ? { practice: true } : {}) }
        : null;
    case "check-late":
      return isStr(m.id) && m.id.length <= 200 ? { type: "check-late", id: m.id } : null;
    case "bg-alert":
      return (SITES as readonly unknown[]).includes(m.site) && (m.verdict === "scam" || m.verdict === "suspicious")
        ? { type: "bg-alert", site: m.site as Site, verdict: m.verdict, hidden: m.hidden === true }
        : null;
    case "site-diag": {
      const n = typeof m.incoming === "number" && Number.isFinite(m.incoming) ? Math.max(0, Math.min(1e6, Math.floor(m.incoming))) : 0;
      const at = typeof m.lastCheck === "number" && Number.isFinite(m.lastCheck) ? m.lastCheck : null;
      return m.site === "whatsapp" ? { type: "site-diag", site: "whatsapp", chat: m.chat === true, incoming: n, lastCheck: at } : null;
    }
    case "preview-check":
      // A preview is one line; WhatsApp's title attribute can hold a long message, so cap it.
      return m.site === "whatsapp" && typeof m.text === "string" && m.text.trim().length > 0 && m.text.length <= 4000
        ? { type: "preview-check", text: m.text, site: "whatsapp" }
        : null;
    case "list-diag": {
      const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(1e5, Math.floor(v))) : 0);
      return m.site === "whatsapp" ? { type: "list-diag", site: "whatsapp", found: m.found === true, rows: count(m.rows), marked: count(m.marked) } : null;
    }
    case "explain":
      return isStr(m.id) ? { type: "explain", id: m.id, ...(m.userAsked === true ? { userAsked: true } : {}) } : null;
    case "feedback":
      return isStr(m.id) && typeof m.notScam === "boolean" ? { type: "feedback", id: m.id, notScam: m.notScam } : null;
    case "status":
      return { type: "status" };
    case "restart":
      return { type: "restart" };
    case "cloud-used":
      return m.from === "rules" || m.from === "on-device" || m.from === "cloud" ? { type: "cloud-used", from: m.from } : null;
    case "link-model-check":
    case "link-cloud-check": {
      const reasons = Array.isArray(m.reasons) ? m.reasons.filter((r): r is LinkReason => typeof r === "string" && (LINK_REASONS as readonly string[]).includes(r)) : [];
      return isDomain(m.domain) ? { type: m.type, domain: m.domain.toLowerCase(), reasons: reasons.slice(0, 15) } : null;
    }
    case "rc:get":
      return { type: "rc:get" };
    case "rc:refresh":
      return { type: "rc:refresh" };
    case "rc:snapshot":
      return isObj(m.snapshot) ? { type: "rc:snapshot", snapshot: m.snapshot as unknown as RemoteSnapshot } : null;
    case "family-lookup":
      return isStr(m.code) && m.code.length <= 12 ? { type: "family-lookup", code: m.code } : null;
    case "family-join":
      return isStr(m.code) && m.code.length <= 12 && isStr(m.deviceLabel) && m.deviceLabel.length <= 30
        ? { type: "family-join", code: m.code, deviceLabel: m.deviceLabel }
        : null;
    case "family-leave":
      return { type: "family-leave" };
    case "ask-family":
      return isStr(m.id) && m.id.length <= 200 ? { type: "ask-family", id: m.id, lang: m.lang === "ur" ? "ur" : "en" } : null;
    case "scam-wave":
      return { type: "scam-wave" };
    case "report:preview":
    case "report:submit":
      return isStr(m.id) && m.id.length <= 200 ? { type: m.type, id: m.id } : null;
    case "report:hide":
      return isStr(m.id) && m.id.length <= 200 && isStr(m.word) && m.word.trim().length > 0 && m.word.length <= 60
        ? { type: "report:hide", id: m.id, word: m.word.trim() }
        : null;
    default:
      return null;
  }
}

const LINK_REASONS = ["shortener", "odd_tld", "ip_host", "punycode", "mixed_script", "lookalike_brand", "digit_swap", "scam_words",
  "text_mismatch", "at_sign", "app_download", "many_subdomains", "odd_port", "no_https", "bad_url"] as const;
/** A bare host: no scheme, path, query, "@" or spaces. */
const isDomain = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 253 && !/[\s/?#@\\:]/.test(v);

export function isOffscreenRequest(m: unknown): m is OffscreenRequest {
  return isObj(m) && m.target === "offscreen" && typeof m.type === "string" && m.type.startsWith("offscreen:");
}

/** Typed wrapper for content scripts and extension pages. */
export function send<R extends Request>(req: R): Promise<ResponseFor[R["type"]]> {
  return chrome.runtime.sendMessage(req) as Promise<ResponseFor[R["type"]]>;
}

export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const CODES: readonly string[] = ["privacy", "offline", "cloud_disabled", "ask_first", "model", "busy", "site_disabled", "empty_message", "unknown_message"];
/** Maps any error string from a Failure to a known code. */
export const errorCode = (error: string): ErrorCode => (CODES.includes(error) ? (error as ErrorCode) : "unknown");
