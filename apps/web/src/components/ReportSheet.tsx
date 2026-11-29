import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CATEGORY_LABEL, LANGUAGE_LABEL, type CheckResult } from "@scamshield/core";
import { Button } from "./Button";
import { ChipGroup } from "./ChipGroup";
import { ResidualNames } from "./ConfirmCloudDialog";
import { CheckIcon, CloseIcon, CloudIcon } from "./Icons";
import { MaskedText } from "./MaskedText";
import { useSettings } from "../hooks/useSettings";
import { useOnline } from "../hooks/useCheckSession";
import { addHiddenWord, firestoreWriter, makeDraft, submitReport, type ReportErrorCode, type ReportSite } from "../lib/reports";
import "./report-sheet.css";

/** Exact copy from docs/features/report-flow.md §2. */
export const REPORT_COPY = {
  offTitle: "Sharing reports is turned off.",
  offBody: "You can turn it on in Privacy settings. Nothing has been shared.",
  title: "Check what will be shared",
  caption: "This is all that will be shared",
  legend: "Blue boxes hide names, numbers and accounts. Links keep only the website name.",
  privacy: "Your own name and number are never included.",
  tooLong: "Long messages are shortened to the first part.",
  longNumber: "This still has a long number in it. Type it into “Anything else to hide?” first.",
  refused: "We couldn’t prepare a safe copy of this message, so it can’t be shared. Nothing has been shared.",
  successTitle: "Thank you. Your report is shared.",
  successBody: "It will appear on Scams this week with the details hidden.",
  already: "You’ve already shared this one. Thank you.",
  offline: "You’re offline. Connect to the internet to share this report.",
  denied: "We couldn’t share this because it may still contain private details. Hide any names or numbers and try again.",
  signedOut: "We couldn’t connect to ScamShield right now. Try again in a minute.",
  error: "Something went wrong while sharing. Nothing was shared. Try again.",
} as const;

const SITE_OPTIONS: { id: ReportSite; label: string }[] = [
  { id: "whatsapp", label: "WhatsApp" },
  { id: "sms", label: "SMS" },
  { id: "gmail", label: "Email" },
  { id: "web", label: "A website" },
  { id: "other", label: "Somewhere else" },
];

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

  const status =
    phase === "offline" || (!online && !done)
      ? REPORT_COPY.offline
      : phase === "permission-denied"
        ? REPORT_COPY.denied
        : phase === "unauthenticated"
          ? REPORT_COPY.signedOut
          : phase === "error"
            ? REPORT_COPY.error
            : phase === "already"
              ? REPORT_COPY.already
              : "";
  const retry = phase === "unauthenticated" || phase === "error";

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
        <button type="button" className="rs-close" onClick={onClose} disabled={sending} aria-label="Close">
          <CloseIcon />
        </button>

        {sharingOff ? (
          <>
            <h2 id="report-title" ref={titleRef} tabIndex={-1}>
              {REPORT_COPY.offTitle}
            </h2>
            <p className="rs-body">{REPORT_COPY.offBody}</p>
            <div className="rs-acts">
              <Button to="/privacy" onClick={onClose}>
                Open privacy settings
              </Button>
              <Button variant="ghost" onClick={onClose}>
                Close
              </Button>
            </div>
          </>
        ) : phase === "success" ? (
          <div role="status" aria-live="polite" className="rs-success">
            <span className="rs-done-icon" aria-hidden="true">
              <CheckIcon />
            </span>
            <h2 id="report-title" ref={titleRef} tabIndex={-1}>
              {REPORT_COPY.successTitle}
            </h2>
            <p className="rs-body">{REPORT_COPY.successBody}</p>
            <div className="rs-acts">
              <Button to="/community" onClick={onClose}>
                See scams this week
              </Button>
              <Button variant="ghost" onClick={onClose}>
                Done
              </Button>
            </div>
          </div>
        ) : (
          <>
            <h2 id="report-title" ref={titleRef} tabIndex={-1}>
              {REPORT_COPY.title}
            </h2>

            {draft ? (
              <div className="box cloud rs-box">
                <div className="cap">
                  <CloudIcon />
                  {REPORT_COPY.caption}
                </div>
                <MaskedText text={draft.maskedText} />
              </div>
            ) : (
              <p className="rs-refused" role="alert">
                {REPORT_COPY.refused}
              </p>
            )}
            {draft && <p className="rs-legend">{REPORT_COPY.legend}</p>}
            {draft?.truncated && <p className="rs-legend">{REPORT_COPY.tooLong}</p>}
            {draft && residual.length > 0 && <ResidualNames words={residual} hidden={hidden} onToggle={toggleResidual} />}
            {draft?.hasLongNumber && (
              <p className="rs-warn" role="alert">
                {REPORT_COPY.longNumber}
              </p>
            )}

            {draft && (
              <dl className="rs-rows">
                <div>
                  <dt>Kind of scam:</dt>
                  <dd>{CATEGORY_LABEL[draft.category]}</dd>
                </div>
                <div className="rs-site">
                  <dt>Where you got it:</dt>
                  <dd>
                    <ChipGroup className="wrap" label="Where you got it" options={SITE_OPTIONS} value={site} onChange={setSite} />
                  </dd>
                </div>
                <div>
                  <dt>Language:</dt>
                  <dd>{LANGUAGE_LABEL[draft.language]}</dd>
                </div>
              </dl>
            )}

            {draft && (
              <form className="rs-hide" onSubmit={hide}>
                <label htmlFor="rs-word">Anything else to hide?</label>
                <div className="rs-hide-row">
                  <input
                    id="rs-word"
                    type="text"
                    value={word}
                    placeholder="Type a name or word"
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => setWord(e.target.value)}
                    disabled={sending}
                  />
                  <Button type="submit" variant="ghost" size="sm" disabled={sending || word.trim().length < 2}>
                    Hide it
                  </Button>
                </div>
              </form>
            )}

            <p className="rs-privacy">{REPORT_COPY.privacy}</p>

            <p className={`rs-status${status ? " on" : ""}`} role="status" aria-live="polite">
              {status}
            </p>

            <div className="rs-acts">
              {phase === "already" ? (
                <Button onClick={onClose}>Done</Button>
              ) : (
                <Button
                  onClick={() => void share()}
                  disabled={!canShare}
                  aria-busy={sending || undefined}
                >
                  {sending ? "Sharing…" : retry ? "Try again" : "Share this report"}
                </Button>
              )}
              {phase !== "already" && (
                <Button variant="ghost" onClick={onClose} disabled={sending}>
                  Don&rsquo;t share
                </Button>
              )}
            </div>
            {draft && site === null && !blocked && <p className="rs-legend rs-need-site">Choose where you got it to share.</p>}
          </>
        )}
      </div>
    </dialog>
  );
}
