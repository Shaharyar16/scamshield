// Service-worker request handling, with Chrome APIs injected so it can be unit-tested.

import {
  errorMessage,
  type CheckSettings,
  type OffscreenRequest,
  type OffscreenResponseFor,
  type Request,
  type ResponseFor,
} from "../lib/messages.ts";
import { addError, addNotScam, addResult, shiftToCloud, type SiteToggles, type StatsStore } from "../lib/stats.ts";

export interface HandlerDeps {
  /** Ensures the offscreen document exists, then sends it the request. */
  toOffscreen<R extends OffscreenRequest>(req: R): Promise<OffscreenResponseFor[R["type"]]>;
  /** Closes the offscreen document (it is recreated on the next request). */
  closeOffscreen(): Promise<void>;
  stats: StatsStore;
  sites(): Promise<SiteToggles>;
  settings(): Promise<CheckSettings>;
  downloadProgress(): Promise<number | undefined>;
}

/** Where a request came from. Web pages (content scripts) may only check, explain and give feedback. */
export type SenderKind = "content" | "extension-page" | "offscreen";
const CONTENT_ALLOWED: ReadonlySet<Request["type"]> = new Set(["check", "explain", "feedback"]);

export function allowed(type: Request["type"], from: SenderKind): boolean {
  if (type === "cloud-used") return from === "offscreen";
  return from !== "content" || CONTENT_ALLOWED.has(type);
}

export async function handleRequest<R extends Request>(req: R, deps: HandlerDeps): Promise<ResponseFor[R["type"]]> {
  try {
    return (await route(req, deps)) as ResponseFor[R["type"]];
  } catch (e) {
    return { ok: false, error: errorMessage(e) } as ResponseFor[R["type"]];
  }
}

async function route(req: Request, deps: HandlerDeps): Promise<ResponseFor[Request["type"]]> {
  switch (req.type) {
    case "check": {
      if (!(await deps.sites())[req.site]) return { ok: false, error: "site_disabled" };
      if (!req.text.trim()) return { ok: false, error: "empty_message" };
      const settings = await deps.settings();
      let res: ResponseFor["check"];
      try {
        res = await deps.toOffscreen({ target: "offscreen", type: "offscreen:check", id: req.id, text: req.text, site: req.site, settings });
      } catch (e) {
        res = { ok: false, error: errorMessage(e) };
      }
      await deps.stats.update((s) => (res.ok ? addResult(s, res.result) : addError(s)));
      return res;
    }
    case "explain":
      return deps.toOffscreen({
        target: "offscreen", type: "offscreen:explain", id: req.id, settings: await deps.settings(),
        ...(req.userAsked ? { userAsked: true } : {}),
      });
    case "feedback": {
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
  }
}
