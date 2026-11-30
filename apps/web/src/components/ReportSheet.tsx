import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { CheckResult } from "@scamshield/core";
import { useI18n, type StringKey } from "../i18n";
import { Button } from "./Button";
import { ChipGroup } from "./ChipGroup";
import { ResidualNames } from "./ConfirmCloudDialog";
import { CheckIcon, CloseIcon, CloudIcon } from "./Icons";
import { MaskedText } from "./MaskedText";
import { useSettings } from "../hooks/useSettings";
import { useOnline } from "../hooks/useCheckSession";
import { addHiddenWord, firestoreWriter, makeDraft, submitReport, type ReportErrorCode, type ReportSite } from "../lib/reports";
import "./report-sheet.css";

/** Copy from docs/features/report-flow.md §2 (keys in i18n/strings.ts). */
export const REPORT_COPY = {
  offTitle: "rs.offTitle",
  offBody: "rs.offBody",
  title: "rs.title",
  caption: "rs.caption",
  legend: "rs.legend",
  privacy: "rs.privacy",
  tooLong: "rs.tooLong",
  longNumber: "rs.longNumber",
  refused: "rs.refused",
  successTitle: "rs.successTitle",
  successBody: "rs.successBody",
  already: "rs.already",
  offline: "rs.offline",
  blocked: "rs.blocked",
  denied: "rs.denied",
  signedOut: "rs.signedOut",
  error: "rs.error",
} as const satisfies Record<string, StringKey>;

type Phase = "preview" | "sending" | "success" | "already" | ReportErrorCode;

export interface ReportSheetProps {
  open: boolean;
  /** The original message. Stays on this laptop; only the masked draft is ever written. */
  text: string;
  /** Names found on this laptop during the check (CheckOutput.names). */
  names: readonly string[];
  /** Words the user already hid during this check (CheckSession.hidden). The sheet starts with them hidden. */
  hidden?: readonly string[];
  result: Pick<CheckResult, "category" | "language">;
  onClose: () => void;
  /** Called once a report is written (the check page marks the history entry). */
  onShared?: () => void;
}

/**
 * "Check what will be shared": the masked preview, then the one Firestore write. Right-side sheet on desktop,
 * full-screen on phones. Native <dialog>: focus trap, Esc = "Don't share".
 */
export function ReportSheet({ open, text, names, hidden: hiddenBefore, result, onClose, onShared }: ReportSheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [settings] = useSettings();
  const online = useOnline();
  const seedKey = (hiddenBefore ?? []).join("\n");
  const [hidden, setHidden] = useState<string[]>(() => [...(hiddenBefore ?? [])]);
  const [word, setWord] = useState("");
  const [site, setSite] = useState<ReportSite | null>(null);
  const [phase, setPhase] = useState<Phase>("preview");
  const { t, L } = useI18n();
  const siteOptions = useMemo<{ id: ReportSite; label: string }[]>(
    () => [
      { id: "whatsapp", label: L.siteLabel("whatsapp") },
      { id: "sms", label: L.siteLabel("sms") },
      { id: "gmail", label: L.siteLabel("gmail") },
      { id: "web", label: t("rs.siteWeb") },
      { id: "other", label: t("rs.siteOther") },
    ],
    [t, L],
  );

  // Fresh sheet each time it opens.
  useEffect(() => {
    if (!open) return;
    // Privacy audit M1: words hidden before a cloud check stay hidden in the report.
    setHidden(seedKey ? seedKey.split("\n") : []);
    setWord("");
    setSite(null);
    setPhase("preview");
  }, [open, text, seedKey]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      titleRef.current?.focus();
    }
    if (!open && d.open) d.close();
  }, [open]);

  // Masking runs here, on this laptop, every time the hidden words change.
  const draft = useMemo(() => (open ? makeDraft(text, names, hidden, result) : null), [open, text, names, hidden, result]);
  // Words that may be names the masker missed (core ReportDraft.residualNames), before the user's own hides.
  const residual = useMemo(() => (open ? (makeDraft(text, names, [], result)?.residualNames ?? []) : []), [open, text, names, result]);
  const toggleResidual = (w: string) =>
    setHidden((h) => (h.some((x) => x.toLowerCase() === w.toLowerCase()) ? h.filter((x) => x.toLowerCase() !== w.toLowerCase()) : [...h, w]));

  const sharingOff = !settings.shareReports;
  const done = phase === "success" || phase === "already";
  const sending = phase === "sending";
  const blocked = !draft || draft.hasLongNumber || !online;
  const canShare = !blocked && site !== null && !sending && !done;

  function hide(e: FormEvent) {
    e.preventDefault();
    const next = addHiddenWord(hidden, word);
    setHidden(next);
    setWord("");
    if (phase !== "preview" && phase !== "sending") setPhase("preview");
  }

  async function share() {
    if (!draft || !site || !canShare) return;
    setPhase("sending");
    const writer = await firestoreWriter().catch(() => null);
    if (!writer) return setPhase("error");
    const r = await submitReport(draft, site, writer, { online: navigator.onLine });
    if (!r.ok) return setPhase(r.code);
    if ("duplicate" in r) return setPhase("already");
    setPhase("success");
    onShared?.();
  }

  const statusKey =
    !online && !done
      ? REPORT_COPY.offline
      : phase === "offline"
        ? // Timed out while the browser says it is online: usually an ad blocker blocking Firestore.
          REPORT_COPY.blocked
      : phase === "permission-denied"
        ? REPORT_COPY.denied
        : phase === "unauthenticated"
          ? REPORT_COPY.signedOut
          : phase === "error"
            ? REPORT_COPY.error
            : phase === "already"
              ? REPORT_COPY.already
              : null;
  const status = statusKey ? t(statusKey) : "";
  const retry = phase === "unauthenticated" || phase === "error" || (phase === "offline" && online);

  return (
    <dialog
      ref={ref}
      className="report-sheet"
      aria-labelledby="report-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!sending) onClose();
      }}
    >
      <div className="rs-scroll">
        <button type="button" className="rs-close" onClick={onClose} disabled={sending} aria-label={t("shell.close")}>
          <CloseIcon />
        </button>

        {sharingOff ? (
          <>
            <h2 id="report-title" ref={titleRef} tabIndex={-1}>
              {t(REPORT_COPY.offTitle)}
            </h2>
            <p className="rs-body">{t(REPORT_COPY.offBody)}</p>
            <div className="rs-acts">
              <Button to="/privacy" onClick={onClose}>
                {t("rs.openPrivacy")}
              </Button>
              <Button variant="ghost" onClick={onClose}>
                {t("shell.close")}
              </Button>
            </div>
          </>
        ) : phase === "success" ? (
          <div role="status" aria-live="polite" className="rs-success">
            <span className="rs-done-icon" aria-hidden="true">
              <CheckIcon />
            </span>
            <h2 id="report-title" ref={titleRef} tabIndex={-1}>
              {t(REPORT_COPY.successTitle)}
            </h2>
            <p className="rs-body">{t(REPORT_COPY.successBody)}</p>
            <div className="rs-acts">
              <Button to="/community" onClick={onClose}>
                {t("rs.seeCommunity")}
              </Button>
              <Button variant="ghost" onClick={onClose}>
                {t("rs.done")}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <h2 id="report-title" ref={titleRef} tabIndex={-1}>
              {t(REPORT_COPY.title)}
            </h2>

            {draft ? (
              <div className="box cloud rs-box">
                <div className="cap">
                  <CloudIcon />
                  {t(REPORT_COPY.caption)}
                </div>
                <MaskedText text={draft.maskedText} />
              </div>
            ) : (
              <p className="rs-refused" role="alert">
                {t(REPORT_COPY.refused)}
              </p>
            )}
            {draft && <p className="rs-legend">{t(REPORT_COPY.legend)}</p>}
            {draft?.truncated && <p className="rs-legend">{t(REPORT_COPY.tooLong)}</p>}
            {draft && residual.length > 0 && <ResidualNames words={residual} hidden={hidden} onToggle={toggleResidual} />}
            {draft?.hasLongNumber && (
              <p className="rs-warn" role="alert">
                {t(REPORT_COPY.longNumber)}
              </p>
            )}

            {draft && (
              <dl className="rs-rows">
                <div>
                  <dt>{t("rs.kind")}</dt>
                  <dd>{L.categoryLabel(draft.category)}</dd>
                </div>
                <div className="rs-site">
                  <dt>{t("rs.where")}</dt>
                  <dd>
                    <ChipGroup className="wrap" label={t("rs.whereGroup")} options={siteOptions} value={site} onChange={setSite} />
                  </dd>
                </div>
                <div>
                  <dt>{t("rs.language")}</dt>
                  <dd>{L.languageLabel(draft.language)}</dd>
                </div>
              </dl>
            )}

            {draft && (
              <form className="rs-hide" onSubmit={hide}>
                <label htmlFor="rs-word">{t("rs.hideLabel")}</label>
                <div className="rs-hide-row">
                  <input
                    id="rs-word"
                    type="text"
                    value={word}
                    placeholder={t("rs.hidePlaceholder")}
                    dir="auto"
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => setWord(e.target.value)}
                    disabled={sending}
                  />
                  <Button type="submit" variant="ghost" size="sm" disabled={sending || word.trim().length < 2}>
                    {t("residual.hide")}
                  </Button>
                </div>
              </form>
            )}

            <p className="rs-privacy">{t(REPORT_COPY.privacy)}</p>

            <p className={`rs-status${status ? " on" : ""}`} role="status" aria-live="polite">
              {status}
            </p>

            <div className="rs-acts">
              {phase === "already" ? (
                <Button onClick={onClose}>{t("rs.done")}</Button>
              ) : (
                <Button
                  onClick={() => void share()}
                  disabled={!canShare}
                  aria-busy={sending || undefined}
                >
                  {sending ? t("rs.sharing") : retry ? t("state.tryAgain") : t("rs.share")}
                </Button>
              )}
              {phase !== "already" && (
                <Button variant="ghost" onClick={onClose} disabled={sending}>
                  {t("rs.dontShare")}
                </Button>
              )}
            </div>
            {draft && site === null && !blocked && <p className="rs-legend rs-need-site">{t("rs.needSite")}</p>}
          </>
        )}
      </div>
    </dialog>
  );
}
