import { useEffect, useRef } from "react";
import { Button } from "./Button";
import { CloudIcon } from "./Icons";
import { MaskedText } from "./MaskedText";

export interface ConfirmCloudDialogProps {
  open: boolean;
  /** The masked text that would be sent (shown verbatim, placeholders as chips). */
  masked: string;
  /** Why we're asking, e.g. "You asked us to check with you before using the cloud." */
  reason?: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Modal confirmation before any cloud call when the user asked to be asked. Native <dialog>: focus trap + Escape. */
export function ConfirmCloudDialog({ open, masked, reason, confirmLabel = "Send the masked copy", onConfirm, onCancel }: ConfirmCloudDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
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
        {reason ? `${reason} ` : ""}Your laptop has replaced every number and the names it recognised with placeholders. Check for any name it missed. This is exactly what
        Gemini in the cloud would see:
      </p>
      <div className="box cloud">
        <div className="cap">
          <CloudIcon />
          Would be sent to Gemini
        </div>
        <MaskedText text={masked} />
      </div>
      <div className="confirm-acts">
        <Button icon={<CloudIcon />} onClick={onConfirm} autoFocus>
          {confirmLabel}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Don&rsquo;t send
        </Button>
      </div>
    </dialog>
  );
}
