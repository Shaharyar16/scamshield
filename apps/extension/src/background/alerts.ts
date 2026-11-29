// Background alert (whatsapp-warning.md 2c) and the popup's diagnostic line. Pure logic + injected Chrome APIs.
//
// Privacy: the notification text is FIXED ("A new WhatsApp message looks like a scam. Open WhatsApp to see why."),
// chosen only by the verdict and the UI language. No message text, sender, name or number ever reaches it.

import type { UiLang } from "@scamshield/core";
import { t } from "../i18n/strings.ts";
import type { BgAlertRequest, ListDiagRequest, SiteDiagRequest } from "../lib/messages.ts";

/** The sender tab, as the service worker sees it (chrome.runtime.MessageSender.tab). */
export interface TabInfo {
  id?: number;
  windowId?: number;
  active?: boolean;
}

/** Notify only when the switch is on and the WhatsApp tab is in the background (hidden page or not the active tab). */
export function shouldNotify(o: { enabled: boolean; hidden: boolean; tabActive: boolean | undefined }): boolean {
  if (!o.enabled) return false;
  return o.hidden || o.tabActive === false;
}

export const ALERT_ID_PREFIX = "scamshield-alert:";
/** One notification per tab: a newer scam replaces the older notification instead of stacking up. */
export const alertId = (tabId: number, windowId: number): string => `${ALERT_ID_PREFIX}${tabId}:${windowId}`;
export function parseAlertId(id: string): { tabId: number; windowId: number } | null {
  const m = new RegExp(`^${ALERT_ID_PREFIX}(\\d+):(\\d+)$`).exec(id);
  return m ? { tabId: Number(m[1]), windowId: Number(m[2]) } : null;
}

export interface AlertText {
  title: string;
  message: string;
}
/** Fixed copy only (en / ur). */
export function alertText(lang: UiLang, verdict: BgAlertRequest["verdict"]): AlertText {
  return { title: "ScamShield", message: t(lang, verdict === "scam" ? "notify.scam" : "notify.check") };
}

export interface AlertDeps {
  /** settings.bgAlerts and settings.uiLang. */
  alertSettings(): Promise<{ bgAlerts: boolean; uiLang: UiLang }>;
  notify(id: string, text: AlertText): Promise<void>;
}

export async function handleBgAlert(req: BgAlertRequest, tab: TabInfo | undefined, deps: AlertDeps): Promise<{ ok: true; shown: boolean }> {
  if (tab?.id === undefined || tab.windowId === undefined) return { ok: true, shown: false };
  const s = await deps.alertSettings();
  if (!shouldNotify({ enabled: s.bgAlerts, hidden: req.hidden, tabActive: tab.active })) return { ok: true, shown: false };
  await deps.notify(alertId(tab.id, tab.windowId), alertText(s.uiLang, req.verdict));
  return { ok: true, shown: true };
}

// ---------- popup diagnostic line ----------

/** chrome.storage.session key (cleared when the browser closes). Counts and times only. */
export const DIAG_KEY = "siteDiag";
export interface SiteDiag {
  chat: boolean;
  incoming: number;
  lastCheck: number | null;
  /** When the content script last reported. */
  at: number;
}
export const diagFrom = (req: SiteDiagRequest, now: number): SiteDiag => ({ chat: req.chat, incoming: req.incoming, lastCheck: req.lastCheck, at: now });

export function siteDiagFrom(stored: unknown): SiteDiag | null {
  if (typeof stored !== "object" || stored === null) return null;
  const d = stored as Partial<SiteDiag>;
  if (typeof d.chat !== "boolean" || typeof d.incoming !== "number" || typeof d.at !== "number") return null;
  return { chat: d.chat, incoming: d.incoming, lastCheck: typeof d.lastCheck === "number" ? d.lastCheck : null, at: d.at };
}

const hhmm = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** "WhatsApp Web: chat found · 4 incoming seen · last check 10:42" (or "no chat open" / "not open yet"). */
export function diagLine(d: SiteDiag | null, lang: UiLang): string {
  if (!d) return t(lang, "popup.diag.notOpen");
  if (!d.chat) return t(lang, "popup.diag.noChat");
  const last = d.lastCheck === null ? t(lang, "popup.diag.never") : t(lang, "popup.diag.last", { time: hhmm(d.lastCheck) });
  return [t(lang, "popup.diag.chat"), t(lang, "popup.diag.seen", { n: d.incoming }), last].join(" · ");
}

// ---------- chat-list line (whatsapp-warning.md 2a) ----------

/** chrome.storage.session key for the chat-list health. Counts only. */
export const LIST_DIAG_KEY = "chatListDiag";
export interface ListDiag {
  /** The chat list and its rows were recognised. */
  found: boolean;
  rows: number;
  /** Rows showing a ScamShield marker right now. */
  marked: number;
  at: number;
}
export const listDiagFrom = (req: ListDiagRequest, now: number): ListDiag => ({ found: req.found, rows: req.rows, marked: req.marked, at: now });

export function listDiagStored(stored: unknown): ListDiag | null {
  if (typeof stored !== "object" || stored === null) return null;
  const d = stored as Partial<ListDiag>;
  if (typeof d.found !== "boolean" || typeof d.rows !== "number" || typeof d.marked !== "number" || typeof d.at !== "number") return null;
  return { found: d.found, rows: d.rows, marked: d.marked, at: d.at };
}

/** "WhatsApp Web: chat list found · 12 rows · 1 marked" / "WhatsApp Web: chat list not recognised"; null = no report yet. */
export function listDiagLine(d: ListDiag | null, lang: UiLang): string | null {
  if (!d) return null;
  if (!d.found) return t(lang, "popup.diag.listNone");
  return [t(lang, "popup.diag.list"), t(lang, "popup.diag.rows", { n: d.rows }), t(lang, "popup.diag.marked", { n: d.marked })].join(" · ");
}
