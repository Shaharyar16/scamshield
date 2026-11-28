import { useEffect, useRef } from "react";
import { Button } from "../../components/Button";

export interface DeleteAllDialogProps {
  open: boolean;
  count: number;
  onConfirm: () => void;
  onClose: () => void;
  /** Runs right after the dialog has closed (the page is no longer inert), to place focus. */
  onClosed?: () => void;
}

/** Native <dialog>: focus trap and Esc for free. Focus starts on "Keep them", the safe choice. */
export function DeleteAllDialog({ open, count, onConfirm, onClose, onClosed }: DeleteAllDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      keepRef.current?.focus();
    }
    if (!open && d.open) {
      d.close();
      onClosed?.();
    }
    // onClosed is read at close time only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="hist-dialog"
      aria-labelledby="hist-del-title"
      aria-describedby="hist-del-body"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <h2 id="hist-del-title">{count === 1 ? "Delete your 1 check?" : `Delete all ${count} checks?`}</h2>
      <p id="hist-del-body">This removes your history from this laptop. It can&rsquo;t be undone.</p>
      <div className="hist-dialog-acts">
        <Button variant="ghost" className="danger" onClick={onConfirm}>
          Delete all checks
        </Button>
        <Button ref={keepRef} onClick={onClose}>
          Keep them
        </Button>
      </div>
    </dialog>
  );
}
