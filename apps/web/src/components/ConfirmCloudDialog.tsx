import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "./Button";
import { CloudIcon } from "./Icons";
import { MaskedText } from "./MaskedText";

export interface ConfirmCloudDialogProps {
  open: boolean;
  /** The masked text that would be sent (shown verbatim, placeholders as chips). */
  masked: string;
  /** Why we're asking, e.g. "We check with you before using the cloud." (may include a link). */
  reason?: ReactNode;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** Capitalised words left in the masked text that may be names the detector missed (core residualNameRisk). */
  residual?: readonly string[];
  /** Which of them the user chose to hide. */
  hidden?: readonly string[];
  onToggleHide?: (word: string) => void;
}

/** Modal confirmation before any cloud call when the user asked to be asked. Native <dialog>: focus trap + Escape. */
export function ConfirmCloudDialog({
  open,
  masked,
  reason,
  confirmLabel = "Send the masked copy",
  onConfirm,
  onCancel,
  residual = [],
  hidden = [],
  onToggleHide,
}: ConfirmCloudDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const sendRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      // showModal() focuses the first focusable element, which can be the "change this in Privacy" link.
      // Start on the primary action instead, so Enter sends rather than leaves the page (QA3-P2-02).
      sendRef.current?.focus();
    }
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="confirm-dialog"
      aria-labelledby="confirm-cloud-title"
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
    >
      <h2 id="confirm-cloud-title">Send a masked copy to Gemini?</h2>
      <p>
        {reason ? <>{reason} </> : null}Your laptop has replaced every number and the names it recognised with placeholders. Check for any name it missed. This is exactly what
        Gemini in the cloud would see:
      </p>
      <div className="box cloud">
        <div className="cap">
          <CloudIcon />
          Would be sent to Gemini
        </div>
        <MaskedText text={masked} />
      </div>
      {residual.length > 0 && onToggleHide && <ResidualNames words={residual} hidden={hidden} onToggle={onToggleHide} />}
      <div className="confirm-acts">
        <Button ref={sendRef} icon={<CloudIcon />} onClick={onConfirm}>
          {confirmLabel}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Don&rsquo;t send
        </Button>
      </div>
    </dialog>
  );
}

/**
 * "These words might be names" (QA1-P0-01): words the masker left that look like names. Each can be hidden
 * (it becomes a placeholder before anything is sent) or left as is. Shared with the report preview.
 */
export function ResidualNames({
  words,
  hidden,
  onToggle,
}: {
  words: readonly string[];
  hidden: readonly string[];
  onToggle: (word: string) => void;
}) {
  const isHidden = (w: string) => hidden.some((h) => h.toLowerCase() === w.toLowerCase());
  const shown = words.filter((w) => !isHidden(w));
  return (
    <div className="residual">
      <p className="residual-lead">
        {shown.length > 0 ? "These words might be names. They’ll be sent as shown." : "These words will be hidden before anything is sent."}
      </p>
      <ul className="residual-list">
        {words.map((w) => {
          const on = isHidden(w);
          return (
            <li key={w}>
              <span className={on ? "mask" : "residual-word"}>{w}</span>
              <button type="button" className="link-btn" aria-pressed={on} onClick={() => onToggle(w)}>
                {on ? "Show it" : "Hide it"}
                <span className="vh"> ({w})</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
