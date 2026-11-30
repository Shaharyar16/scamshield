// Service-worker request handling, with Chrome APIs injected so it can be unit-tested.

import {
  errorMessage,
  type CheckSettings,
  type OffscreenRequest,
  type OffscreenResponseFor,
  type RemoteSnapshot,
  type Request,
  type ResponseFor,
} from "../lib/messages.ts";
import { addError, addNotScam, countCheck, countLate, removeNotScam, SETTINGS_KEY, settingsFrom, shiftToCloud, type KV, type SiteToggles, type StatsStore } from "../lib/stats.ts";
import { ALERT_LOG_KEY, ALERT_QUEUE_KEY, FAMILY_KEY, familyFrom, mayAlert, pruneLog, pruneQueue, type AlertLogEntry, type FamilyState, type QueuedAlert } from "../lib/family.ts";
import { loadScamWave } from "../lib/scamWave.ts";
import { DIAG_KEY, diagFrom, handleBgAlert, LIST_DIAG_KEY, listDiagFrom, type AlertText, type TabInfo } from "./alerts.ts";

export interface HandlerDeps {
  /** Ensures the offscreen document exists, then sends it the request. */
  toOffscreen<R extends OffscreenRequest>(req: R): Promise<OffscreenResponseFor[R["type"]]>;
  /** Closes the offscreen document (it is recreated on the next request). */
  closeOffscreen(): Promise<void>;
  stats: StatsStore;
  sites(): Promise<SiteToggles>;
  settings(): Promise<CheckSettings>;
  downloadProgress(): Promise<number | undefined>;
  /** chrome.storage.local (family state, alert log/queue, Remote Config snapshot). */
  local: KV;
  now?: () => number;
  /** chrome.notifications.create (background alert, fixed text only). Absent = no notifications. */
  notify?(id: string, text: AlertText): Promise<void>;
  /** chrome.storage.session (the popup's diagnostic line). Absent = not recorded. */
  session?: KV;
}

/** Who sent the request (the service worker passes chrome.runtime.MessageSender.tab). */
export interface RequestContext {
  tab?: TabInfo;
}

/** Where a request came from. Web pages (content scripts) may only check, explain, give feedback and check links. */
export type SenderKind = "content" | "extension-page" | "offscreen";
const CONTENT_ALLOWED: ReadonlySet<Request["type"]> = new Set([
  "bg-alert", "site-diag", "preview-check", "list-diag", "check", "check-late", "explain", "feedback", "link-model-check", "link-cloud-check", "report:preview", "report:hide", "report:submit", "ask-family",
]);
const OFFSCREEN_ONLY: ReadonlySet<Request["type"]> = new Set(["cloud-used", "rc:snapshot"]);

export function allowed(type: Request["type"], from: SenderKind): boolean {
  if (OFFSCREEN_ONLY.has(type)) return from === "offscreen";
  return from !== "content" || CONTENT_ALLOWED.has(type);
}

export const RC_KEY = "remoteConfig";
/** report-flow.md duplicate guard: SHA-256 hashes of masked texts already shared from this laptop (max 200). */
export const REPORTED_KEY = "reported";
const REPORTED_MAX = 200;

/** Reports are off when the user turned sharing off, or Remote Config community_enabled is false. */
async function reportGate(deps: HandlerDeps): Promise<"sharing_off" | "community_off" | null> {
  const [settings, rc] = await Promise.all([deps.local.get(SETTINGS_KEY), deps.local.get(RC_KEY)]);
  if (!settingsFrom(settings[SETTINGS_KEY]).shareReports) return "sharing_off";
  if ((rc[RC_KEY] as RemoteSnapshot | undefined)?.values?.communityEnabled === false) return "community_off";
  return null;
}

export async function handleRequest<R extends Request>(req: R, deps: HandlerDeps, ctx: RequestContext = {}): Promise<ResponseFor[R["type"]]> {
  try {
    return (await route(req, deps, ctx)) as ResponseFor[R["type"]];
  } catch (e) {
    return { ok: false, error: errorMessage(e) } as ResponseFor[R["type"]];
  }
}

async function getFamily(deps: HandlerDeps): Promise<FamilyState | null> {
  return familyFrom((await deps.local.get(FAMILY_KEY))[FAMILY_KEY]);
}

/** Throttle, then send (or queue when offline). Only masked alerts built in the offscreen document get here. */
async function deliverAlert(deps: HandlerDeps, family: FamilyState, msgId: string, alert: QueuedAlert["alert"]): Promise<"sent" | "throttled" | "queued"> {
  const now = (deps.now ?? Date.now)();
  const log = pruneLog(((await deps.local.get(ALERT_LOG_KEY))[ALERT_LOG_KEY] as AlertLogEntry[] | undefined) ?? [], now);
  if (!mayAlert(log, msgId, alert.category, now)) return "throttled";
  await deps.local.set({ [ALERT_LOG_KEY]: [...log, { id: msgId, category: alert.category, at: now }] });
  const item: QueuedAlert = { familyId: family.familyId, alert, caughtAt: now };
  const queue = pruneQueue(((await deps.local.get(ALERT_QUEUE_KEY))[ALERT_QUEUE_KEY] as QueuedAlert[] | undefined) ?? [], now);
  const pending = [...queue, item];
  const left: QueuedAlert[] = [];
  for (const q of pending) {
    const res = await deps.toOffscreen({ target: "offscreen", type: "offscreen:family-send", familyId: q.familyId, alert: q.alert, caughtAt: q.caughtAt }).catch((e: unknown) => ({ ok: false as const, error: errorMessage(e) }));
    if (!res.ok && res.error === "offline") left.push(q);
    else if (!res.ok) console.warn("Family alert not sent", res.error);
  }
  await deps.local.set({ [ALERT_QUEUE_KEY]: pruneQueue(left, now) });
  return left.includes(item) ? "queued" : "sent";
}

async function route(req: Request, deps: HandlerDeps, ctx: RequestContext): Promise<ResponseFor[Request["type"]]> {
  switch (req.type) {
    case "bg-alert": {
      const notify = deps.notify;
      if (!notify) return { ok: true, shown: false };
      return handleBgAlert(req, ctx.tab, {
        alertSettings: async () => {
          const s = settingsFrom((await deps.local.get(SETTINGS_KEY))[SETTINGS_KEY]);
          return { bgAlerts: s.bgAlerts, uiLang: s.uiLang };
        },
        notify,
      });
    }
    case "site-diag":
      await deps.session?.set({ [DIAG_KEY]: diagFrom(req, (deps.now ?? Date.now)(), ctx.tab?.id) });
      return { ok: true };
    case "list-diag":
      await deps.session?.set({ [LIST_DIAG_KEY]: listDiagFrom(req, (deps.now ?? Date.now)(), ctx.tab?.id) });
      return { ok: true };
    case "preview-check": {
      // whatsapp-warning.md 2a: on this laptop only. Not counted in the popup stats (the full check counts it when
      // the chat is opened), not remembered, never escalated.
      if (!(await deps.sites()).whatsapp) return { ok: false, error: "site_disabled" };
      const res = await deps.toOffscreen({ target: "offscreen", type: "offscreen:preview-check", text: req.text }).catch((e: unknown) => ({ ok: false as const, error: errorMessage(e) }));
      if (!res.ok) return res;
      // Only the verdict and where it ran go back to the page; a preview can never have been checked in the cloud.
      if (res.source !== "rules" && res.source !== "on-device") return { ok: false, error: "model" };
      return { ok: true, verdict: res.verdict, source: res.source };
    }
    case "check": {
      if (!(await deps.sites())[req.site]) return { ok: false, error: "site_disabled" };
      if (!req.text.trim()) return { ok: false, error: "empty_message" };
      const [settings, family] = await Promise.all([deps.settings(), getFamily(deps)]);
      const familyCtx = family?.alertsEnabled ? { family: { deviceLabel: family.deviceLabel } } : {};
      let res: OffscreenResponseFor["offscreen:check"];
      try {
        res = await deps.toOffscreen({ target: "offscreen", type: "offscreen:check", id: req.id, text: req.text, site: req.site, settings, ...familyCtx });
      } catch (e) {
        res = { ok: false, error: errorMessage(e) };
      }
      // A Nano timeout still counts the (rules) result, and as "busy" so the popup can say so (QA3-P2-10).
      // Each message counts once a day: a repeat check of the same id (page reload, chat reopened) adds nothing.
      await deps.stats.update((s) => (res.ok ? countCheck(s, req.id, res.result, { timedOut: !!res.timedOut, late: "late" in res && !!res.late }) : addError(s)));
      if (!res.ok) return res;
      // The masked alert never goes back to the content script.
      if ("alert" in res && res.alert && family?.alertsEnabled && !req.practice) {
        void deliverAlert(deps, family, req.id, res.alert).catch((e) => console.warn("Family alert failed", e));
      }
      return {
        ok: true, result: res.result,
        ...("askFirst" in res && res.askFirst ? { askFirst: true, ...(res.cloudPreview ? { cloudPreview: res.cloudPreview } : {}) } : {}),
        ...(res.timedOut ? { timedOut: true } : {}),
        ...("late" in res && res.late ? { late: true } : {}),
      };
    }
    case "check-late": {
      // Gemini Nano answered after the timeout: hand the on-device verdict to the card and fix the counts.
      const res = await deps.toOffscreen({ target: "offscreen", type: "offscreen:check-late", id: req.id }).catch((e: unknown) => ({ ok: false as const, error: errorMessage(e) }));
      if (!res.ok) return res;
      await deps.stats.update((s) => countLate(s, req.id, res.replaced, res.result));
      return { ok: true, result: res.result, ...(res.askFirst ? { askFirst: true, ...(res.cloudPreview ? { cloudPreview: res.cloudPreview } : {}) } : {}) };
    }
    case "explain":
      return deps.toOffscreen({
        target: "offscreen", type: "offscreen:explain", id: req.id, settings: await deps.settings(),
        ...(req.userAsked ? { userAsked: true } : {}),
      });
    case "feedback": {
      if (!req.notScam) await deps.stats.update(removeNotScam); // "Undo" (QA2-P2-15)
      if (req.notScam) {
        await deps.stats.update(addNotScam);
        // The user says it's fine: drop the message text and names from offscreen memory now.
        await deps.toOffscreen({ target: "offscreen", type: "offscreen:forget", id: req.id });
      }
      return { ok: true };
    }
    case "cloud-used":
      await deps.stats.update((s) => shiftToCloud(s, req.from));
      return { ok: true };
    case "restart":
      await deps.closeOffscreen();
      await deps.toOffscreen({ target: "offscreen", type: "offscreen:status" });
      return { ok: true };
    case "status": {
      const [res, progress] = await Promise.all([
        deps.toOffscreen({ target: "offscreen", type: "offscreen:status" }),
        deps.downloadProgress(),
      ]);
      if (!res.ok) return res;
      return { ...res, downloadProgress: res.model === "available" ? 1 : progress };
    }
    case "link-model-check":
      return deps.toOffscreen({ target: "offscreen", type: "offscreen:link-model", domain: req.domain, reasons: req.reasons });
    case "link-cloud-check":
      return deps.toOffscreen({ target: "offscreen", type: "offscreen:link-cloud", domain: req.domain, reasons: req.reasons, settings: await deps.settings() });
    case "rc:get":
    case "rc:refresh": {
      const res = await deps.toOffscreen({ target: "offscreen", type: "offscreen:rc", refresh: req.type === "rc:refresh" });
      if (res.ok) await deps.local.set({ [RC_KEY]: res.snapshot });
      return res;
    }
    case "rc:snapshot":
      await deps.local.set({ [RC_KEY]: req.snapshot as RemoteSnapshot });
      return { ok: true };
    case "family-lookup":
      return deps.toOffscreen({ target: "offscreen", type: "offscreen:family-lookup", code: req.code });
    case "family-join": {
      const res = await deps.toOffscreen({ target: "offscreen", type: "offscreen:family-join", code: req.code, deviceLabel: req.deviceLabel });
      if (res.ok) {
        const state: FamilyState = { familyId: res.familyId, familyName: res.familyName, deviceLabel: req.deviceLabel.trim(), joinedAt: (deps.now ?? Date.now)(), alertsEnabled: true };
        await deps.local.set({ [FAMILY_KEY]: state });
      }
      return res;
    }
    case "report:preview":
    case "report:hide": {
      const off = await reportGate(deps);
      if (off) return { ok: false, error: off };
      return deps.toOffscreen({ target: "offscreen", type: "offscreen:report-preview", id: req.id, ...(req.type === "report:hide" ? { word: req.word } : {}) });
    }
    case "report:submit": {
      const off = await reportGate(deps);
      if (off) return { ok: false, error: off };
      const reported = ((await deps.local.get(REPORTED_KEY))[REPORTED_KEY] as string[] | undefined) ?? [];
      const res = await deps.toOffscreen({ target: "offscreen", type: "offscreen:report-submit", id: req.id, reported });
      if (!res.ok) return res;
      if (!res.already) await deps.local.set({ [REPORTED_KEY]: [...reported.filter((h) => h !== res.hash), res.hash].slice(-REPORTED_MAX) });
      return { ok: true, already: res.already };
    }
    case "ask-family":
      // Built in the offscreen document (raw text + on-device names never leave it); only masked text comes back.
      return deps.toOffscreen({ target: "offscreen", type: "offscreen:ask-family", id: req.id, lang: req.lang });
    case "scam-wave": {
      // scam-wave.md: Remote Config decides; community_enabled false = no read. Category counts cached 6 h.
      const rc = (await deps.local.get(RC_KEY))[RC_KEY] as RemoteSnapshot | undefined;
      const wave = await loadScamWave({
        local: deps.local, now: (deps.now ?? Date.now)(), values: rc?.values ?? null,
        fetchRows: async () => {
          const res = await deps.toOffscreen({ target: "offscreen", type: "offscreen:wave-rows" });
          if (!res.ok) throw new Error(res.error);
          return res.rows;
        },
      });
      return { ok: true, wave };
    }
    case "family-leave": {
      const family = await getFamily(deps);
      if (family) {
        const res = await deps.toOffscreen({ target: "offscreen", type: "offscreen:family-leave", familyId: family.familyId });
        if (!res.ok && res.error !== "not_member") return res;
      }
      await deps.local.set({ [FAMILY_KEY]: null, [ALERT_QUEUE_KEY]: [] });
      return { ok: true };
    }
  }
}
