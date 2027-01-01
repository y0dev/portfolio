import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { getEntry } from "./api";
import type { Build, EntryState, Folder } from "./types";
import { BUTTON, LINK } from "./ui";

const POLL_MS = 10_000;
// About 20 minutes. A build that takes longer needs a look on GitHub.
const MAX_POLLS = 120;

interface Props {
  folder: Folder;
  name: string;
  state: EntryState;
  initialBuild: Build | null;
  siteUrl: string;
  /** Why the draft can't be published yet, if so */
  blocked: string;
  busy: boolean;
  publishing: boolean;
  onPublish: () => void;
  onUpdate: (state: EntryState) => void;
}

/** From a saved draft to the live page: the pull request, its checks, and the release. */
export default function Publishing({ folder, name, state, initialBuild, siteUrl, blocked, busy, publishing, onPublish, onUpdate }: Props) {
  const { review, draft, removal, base } = state;
  const deletes = removal !== null || (review?.state === "merged" && !base.file);
  // A build belongs to one version. After a save or a merge, the old result says nothing.
  const version = `${review?.number} ${review?.state} ${(draft ?? removal)?.head}`;
  const [latest, setLatest] = useState({ version, build: initialBuild });
  const [problem, setProblem] = useState("");
  const [polls, setPolls] = useState(0);
  const build = latest.version === version ? latest.build : null;
  const update = useRef(onUpdate);
  update.current = onUpdate;

  // While open, it can be merged at any time. Once live, nothing changes anymore.
  const waiting = review !== null && !(review.state === "merged" && build !== null && build.state !== "running");
  useEffect(() => setPolls(0), [version]);
  useEffect(() => {
    if (!waiting || polls >= MAX_POLLS) return;
    let current = true;
    const check = async () => {
      if (document.hidden) return;
      try {
        const { build: nextBuild, ...next } = await getEntry(folder, name);
        if (!current) return;
        setLatest({ version: `${next.review?.number} ${next.review?.state} ${(next.draft ?? next.removal)?.head}`, build: nextBuild });
        setProblem("");
        update.current(next);
      } catch (error) {
        if (current) setProblem((error as Error).message);
      }
      if (current) setPolls((count) => count + 1);
    };
    const timer = setTimeout(check, build ? POLL_MS : 1000);
    // Coming back from GitHub: look right away
    document.addEventListener("visibilitychange", check);
    return () => {
      current = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [waiting, polls, version, build === null, folder, name]);

  if (!review) {
    if (!draft) return null;
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <button className={BUTTON} disabled={!!blocked || busy} onClick={onPublish}>{publishing ? "Opening…" : "Open pull request"}</button>
        <span className="text-dr-text-muted">{blocked || "You review and merge it on GitHub."}</span>
      </div>
    );
  }

  const page = `/${folder === "notes" ? "note" : "article"}/${name}/`;
  const link = <a className={LINK} href={review.url} target="_blank" rel="noreferrer">Pull request #{review.number}</a>;
  if (review.state === "merged") {
    // Once there is a newer draft, the Worker no longer reports the merged one
    return (
      <Status problem={problem} stopped={waiting && polls >= MAX_POLLS} checks={build?.state === "failed" ? build.checks : []}>
        {link}{" "}
        {build?.state === "passed" && deletes ? (
          "is merged, and the page is offline."
        ) : build?.state === "passed" ? (
          <>is merged and live. <a className={LINK} href={new URL(page, siteUrl).href} target="_blank" rel="noreferrer">Open the live page</a></>
        ) : build?.state === "failed" ? (
          <strong className="text-red-700 dark:text-red-400">is merged, but its release failed. The log says why.</strong>
        ) : (
          "is merged. Waiting for the site to update…"
        )}
      </Status>
    );
  }
  return (
    <Status problem={problem} stopped={polls >= MAX_POLLS} checks={build?.checks ?? []}>
      {link}{" "}
      {build?.state === "passed" ? (
        deletes ? "is ready. Merging it on GitHub takes the page offline." : "is ready. Review and merge it on GitHub."
      ) : build?.state === "failed" ? (
        <strong className="text-red-700 dark:text-red-400">has a failed check.</strong>
      ) : (
        "is open. Checks are running…"
      )}{" "}
      {build?.previewUrl && !deletes && <a className={LINK} href={new URL(page, build.previewUrl).href} target="_blank" rel="noreferrer">Preview on the site</a>}
      {!deletes && <span className="block text-xs text-dr-text-muted">Saving more changes updates it.</span>}
    </Status>
  );
}

function Status({ children, checks, problem, stopped }: { children: ReactNode; checks: Build["checks"]; problem: string; stopped: boolean }) {
  return (
    <div className="rounded-md border border-dr-border px-3 py-2 text-sm">
      <div role="status">{children}</div>
      {checks.length > 0 && (
        <ul className="mt-1 flex flex-wrap gap-x-4 text-xs">
          {checks.map((check, i) => (
            <li key={i}>
              {check.url ? <a className={LINK} href={check.url} target="_blank" rel="noreferrer">{check.name}</a> : check.name}: {check.state}
            </li>
          ))}
        </ul>
      )}
      {(problem || stopped) && <p className="mt-1 text-xs">{problem || "No longer checking. Reload the page to check again."}</p>}
    </div>
  );
}
