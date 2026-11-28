// Service-worker request handling, with Chrome APIs injected so it can be unit-tested.

import {
  errorMessage,
  type OffscreenRequest,
  type OffscreenResponseFor,
  type Request,
  type ResponseFor,
} from "../lib/messages.ts";
import { addNotScam, addResult, type SiteToggles, type StatsStore } from "../lib/stats.ts";

export interface HandlerDeps {
  /** Ensures the offscreen document exists, then sends it the request. */
  toOffscreen<R extends OffscreenRequest>(req: R): Promise<OffscreenResponseFor[R["type"]]>;
  stats: StatsStore;
  sites(): Promise<SiteToggles>;
  downloadProgress(): Promise<number | undefined>;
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
      const res = await deps.toOffscreen({ target: "offscreen", type: "offscreen:check", id: req.id, text: req.text, site: req.site });
      if (res.ok) await deps.stats.update((s) => addResult(s, res.result));
      return res;
    }
    case "explain":
      return deps.toOffscreen({ target: "offscreen", type: "offscreen:explain", id: req.id });
    case "feedback": {
      if (req.notScam) {
        await deps.stats.update(addNotScam);
        // The user says it's fine: drop the message text and names from offscreen memory now.
        await deps.toOffscreen({ target: "offscreen", type: "offscreen:forget", id: req.id });
      }
      return { ok: true };
    }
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
