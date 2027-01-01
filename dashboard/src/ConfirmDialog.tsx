import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { BUTTON, DANGER, PRIMARY } from "./ui";

interface Props {
  title: string;
  /** What will happen */
  children: ReactNode;
  confirm: string;
  /** What was filled in can't be used */
  blocked?: boolean;
  /** Something will be deleted */
  danger?: boolean;
  /** Closes the dialog itself when done. An error stays visible here. */
  onConfirm: () => Promise<void>;
  onClose: () => void;
}

/** The warning before anything is deleted or moved. Cancel has the focus, so Enter changes nothing. */
export default function ConfirmDialog({ title, children, confirm, blocked = false, danger = false, onConfirm, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    dialog.current?.showModal();
    cancel.current?.focus();
  }, []);

  async function run() {
    setBusy(true);
    setError("");
    try {
      await onConfirm();
    } catch (reason) {
      setError((reason as Error).message);
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      role="alertdialog"
      onClose={onClose}
      onCancel={(event) => busy && event.preventDefault()}
      aria-labelledby="confirm-title"
      aria-describedby="confirm-text"
      className="m-auto w-[min(30rem,94vw)] rounded-lg border border-dr-border bg-dr-cream p-5 text-dr-text backdrop:bg-black/60"
    >
      <h2 id="confirm-title" className="text-lg font-bold">{title}</h2>
      <div id="confirm-text" className="mt-3 space-y-2 text-sm">{children}</div>
      {error && <p role="alert" className="mt-3 text-sm font-semibold text-red-700 dark:text-red-400">That didn't work: {error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button ref={cancel} className={BUTTON} disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
        <button className={danger ? DANGER : PRIMARY} disabled={busy || blocked} onClick={() => void run()}>{busy ? "Working…" : confirm}</button>
      </div>
    </dialog>
  );
}
