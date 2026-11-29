// The card's report flow (report-flow.md), shared by the WhatsApp and Gmail controllers. The content script
// never sees names or the mask map: the service worker / offscreen document return the masked preview only.

import type { ReportPreviewResponse, ReportSubmitResponse } from "../lib/messages.ts";
import type { CardAction, CardFocus, CardView, ReportError, ReportState } from "./card.ts";

export interface ReportDeps {
  reportPreview(id: string): Promise<ReportPreviewResponse>;
  reportHide(id: string, word: string): Promise<ReportPreviewResponse>;
  reportSubmit(id: string): Promise<ReportSubmitResponse>;
  /** navigator.onLine (injected for tests). */
  online?(): boolean;
}

type Verdict = Extract<CardView, { kind: "verdict" }>;

export interface ReportCtx {
  id: string;
  /** The card's current verdict view (null once the user marked it "not a scam"). */
  view(): Verdict | null;
  show(view: CardView, focus?: CardFocus): void;
}

export const isReportAction = (a: CardAction): boolean => a === "report" || a.startsWith("report-");

const SUBMIT_ERRORS: readonly ReportError[] = ["offline", "permission-denied", "unauthenticated"];

function fail(e: unknown): { ok: false; error: string } {
  return { ok: false, error: String(e) };
}

export async function runReportAction(action: CardAction, data: string | undefined, ctx: ReportCtx, deps: ReportDeps): Promise<void> {
  const online = () => deps.online?.() ?? (typeof navigator === "undefined" ? true : navigator.onLine);
  const set = (report: ReportState, focus?: CardFocus) => {
    const v = ctx.view();
    if (v) ctx.show({ ...v, report }, focus);
  };
  const current = () => ctx.view()?.report ?? { status: "closed" as const };

  /** Map a preview answer to the panel state. */
  const fromPreview = (res: ReportPreviewResponse, focus: CardFocus) => {
    if (res.ok) {
      const { ok: _ok, ...preview } = res;
      return set({ status: "preview", preview, online: online() }, focus);
    }
    if (res.error === "community_off") {
      const v = ctx.view();
      if (v) ctx.show({ ...v, reportable: false, report: { status: "closed" } });
      return;
    }
    set(res.error === "sharing_off" ? { status: "off" } : res.error === "privacy" ? { status: "refused" } : { status: "failed" }, "report-title");
  };

  switch (action) {
    case "report":
    case "report-retry": {
      if (action === "report" && current().status !== "closed") return set({ status: "closed" }, "report");
      // The report panel replaces "Why is this a scam?" details while open.
      const v = ctx.view();
      if (!v) return;
      ctx.show({ ...v, expanded: false, report: { status: "loading" } }, "report-title");
      fromPreview(await deps.reportPreview(ctx.id).catch(fail), "report-title");
      return;
    }
    case "report-hide": {
      const r = current();
      if (r.status !== "preview" || !data?.trim()) return;
      fromPreview(await deps.reportHide(ctx.id, data.trim()).catch(fail), "report-input");
      return;
    }
    case "report-send": {
      const r = current();
      if (r.status !== "preview" || r.sending || r.preview.hasLongNumber) return;
      if (!online()) return set({ ...r, online: false, error: "offline" });
      set({ ...r, online: true, sending: true, error: undefined });
      const res = await deps.reportSubmit(ctx.id).catch(fail);
      const now = current();
      if (now.status !== "preview") return; // closed meanwhile
      if (res.ok) return set({ status: "done", already: res.already }, "report-title");
      if (res.error === "has_long_number") return set({ ...now, sending: false, preview: { ...now.preview, hasLongNumber: true } });
      if (res.error === "sharing_off" || res.error === "community_off" || res.error === "privacy") return fromPreview(res, "report-title");
      const error: ReportError = (SUBMIT_ERRORS as readonly string[]).includes(res.error) ? (res.error as ReportError) : "error";
      set({ ...now, sending: false, online: error === "offline" ? online() : now.online, error });
      return;
    }
    case "report-cancel":
      set({ status: "closed" }, "report");
      return;
  }
}
