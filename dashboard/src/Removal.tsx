import { useState } from "react";
import Publishing from "./Publishing";
import { discardDraft, removeEntry } from "./api";
import type { Build, EntryState, Folder } from "./types";
import { BUTTON, LINK } from "./ui";

interface Props {
  folder: Folder;
  name: string;
  initial: EntryState & { build: Build | null };
  siteUrl: string;
  /** It is like this on GitHub now */
  onChange: (state: EntryState) => void;
  /** The entry stays after all */
  onKept: () => void;
}

/** Instead of the editor, for an entry that is being deleted or was deleted just now. */
export default function Removal({ folder, name, initial, siteUrl, onChange, onKept }: Props) {
  const [state, setState] = useState<EntryState>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const kind = folder === "notes" ? "note" : "article";
  const { removal, review, base } = state;

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (reason) {
      setError((reason as Error).message);
    }
    setBusy(false);
  }

  const keep = () =>
    run(async () => {
      const result = await discardDraft(folder, name, removal!.head);
      if (result.outcome === "conflict") setState(result.state);
      else onKept();
    });
  const reopen = () =>
    run(async () => {
      const result = await removeEntry(folder, name, base.file!.oid);
      setState(result.state);
      onChange(result.state);
    });

  return (
    <section aria-labelledby="removal-title" className="space-y-4 p-4">
      <a href="#/" className={`text-sm md:hidden ${LINK}`}>All content</a>
      <h2 id="removal-title" className="text-xl font-bold">{removal ? `This ${kind} is waiting to be deleted` : `This ${kind} is deleted`}</h2>
      <p className="break-all font-mono text-xs text-dr-text-muted">content/{folder}/{name}.md</p>
      {removal && (
        <p className="text-sm">
          {review ? "It stays online until you merge the pull request on GitHub." : "It stays online, because its pull request isn't open."}
        </p>
      )}
      <Publishing
        folder={folder} name={name} state={state} initialBuild={initial.build} siteUrl={siteUrl}
        blocked="" busy={busy} publishing={false} onPublish={() => {}}
        onUpdate={(next) => {
          setState(next);
          if (next.review?.state !== review?.state) onChange(next);
        }}
      />
      {error && <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{error}</p>}
      {removal && (
        <div className="flex flex-wrap gap-2">
          <button className={BUTTON} disabled={busy} onClick={() => void keep()}>Keep this {kind}</button>
          {!review && base.file && <button className={BUTTON} disabled={busy} onClick={() => void reopen()}>Open pull request</button>}
        </div>
      )}
    </section>
  );
}
