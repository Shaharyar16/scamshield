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

import type { CheckResult, SecondOpinion, Source } from "@scamshield/core";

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
export type Request = CheckRequest | ExplainRequest | FeedbackRequest | StatusRequest | RestartRequest | CloudUsedEvent;

/** Standard error codes so the UI can pick the right copy. Other strings are shown as "unknown". */
export type ErrorCode =
  | "privacy" // masking could not hide every name/number; nothing was sent
  | "offline"
  | "cloud_disabled" // Remote Config switched cloud second opinions off
  | "ask_first" // the user wants to be asked before any cloud call
  | "model" // the model failed or returned unusable output
  | "site_disabled"
  | "empty_message"
  | "unknown_message" // offscreen no longer remembers this message (e.g. it was restarted)
  | "unknown";

/** Optional per-check settings the service worker reads from chrome.storage and passes to the offscreen document. */
export interface CheckSettings {
  askBeforeCloud?: boolean;
}

export type Failure = { ok: false; error: string };
export type CheckResponse = { ok: true; result: CheckResult } | Failure;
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

export interface ResponseFor {
  check: CheckResponse;
  explain: ExplainResponse;
  feedback: FeedbackResponse;
  status: StatusResponse;
  restart: FeedbackResponse;
  "cloud-used": FeedbackResponse;
}

// ---------- service worker -> offscreen document ----------

export type OffscreenRequest =
  | { target: "offscreen"; type: "offscreen:check"; id: string; text: string; site: Site; settings?: CheckSettings }
  | { target: "offscreen"; type: "offscreen:explain"; id: string; userAsked?: boolean; settings?: CheckSettings }
  | { target: "offscreen"; type: "offscreen:forget"; id: string }
  | { target: "offscreen"; type: "offscreen:status" };

export interface OffscreenResponseFor {
  "offscreen:check": CheckResponse;
  "offscreen:explain": ExplainResponse;
  "offscreen:forget": FeedbackResponse;
  "offscreen:status": ({ ok: true } & Omit<StatusInfo, "downloadProgress">) | Failure;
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
        ? { type: "check", id: m.id, text: m.text, site: m.site as Site }
        : null;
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
    default:
      return null;
  }
}

export function isOffscreenRequest(m: unknown): m is OffscreenRequest {
  return isObj(m) && m.target === "offscreen" && typeof m.type === "string" && m.type.startsWith("offscreen:");
}

/** Typed wrapper for content scripts and extension pages. */
export function send<R extends Request>(req: R): Promise<ResponseFor[R["type"]]> {
  return chrome.runtime.sendMessage(req) as Promise<ResponseFor[R["type"]]>;
}

export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const CODES: readonly string[] = ["privacy", "offline", "cloud_disabled", "ask_first", "model", "site_disabled", "empty_message", "unknown_message"];
/** Maps any error string from a Failure to a known code. */
export const errorCode = (error: string): ErrorCode => (CODES.includes(error) ? (error as ErrorCode) : "unknown");
