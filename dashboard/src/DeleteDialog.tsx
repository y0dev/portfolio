import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { BUTTON, DANGER } from "./ui";

interface Props {
  title: string;
  /** What will be lost */
  children: ReactNode;
  confirm: string;
  /** Closes the dialog itself when done. An error stays visible here. */
  onConfirm: () => Promise<void>;
  onClose: () => void;
}

/** The warning before anything is deleted. Cancel has the focus, so Enter deletes nothing. */
export default function DeleteDialog({ title, children, confirm, onConfirm, onClose }: Props) {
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
      aria-labelledby="delete-title"
      aria-describedby="delete-text"
      className="m-auto w-[min(30rem,94vw)] rounded-lg border border-dr-border bg-dr-cream p-5 text-dr-text backdrop:bg-black/60"
    >
      <h2 id="delete-title" className="text-lg font-bold">{title}</h2>
      <div id="delete-text" className="mt-3 space-y-2 text-sm">{children}</div>
      {error && <p role="alert" className="mt-3 text-sm font-semibold text-red-700 dark:text-red-400">Nothing was deleted: {error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button ref={cancel} className={BUTTON} disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
        <button className={DANGER} disabled={busy} onClick={() => void run()}>{busy ? "Working…" : confirm}</button>
      </div>
    </dialog>
  );
}
