import { useMemo } from "react";
import { diffLines } from "./diff";
import { BUTTON, PRIMARY } from "./ui";

interface Props {
  reason: "draft" | "published";
  theirs: string | null;
  mine: string;
  onKeepMine: () => void;
  onUseTheirs: () => void;
}

const COLORS = {
  same: "",
  removed: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200",
  added: "bg-green-100 text-green-900 dark:bg-green-950 dark:text-green-200",
};
const MARKS = { same: " ", removed: "-", added: "+" };

export default function Conflict({ reason, theirs, mine, onKeepMine, onUseTheirs }: Props) {
  const lines = useMemo(() => diffLines(theirs ?? "", mine), [theirs, mine]);
  const what = reason === "draft" ? "This draft" : "The published version";
  return (
    <section aria-labelledby="conflict-title" className="flex min-h-0 flex-1 flex-col">
      <div role="alert" className="space-y-2 border-b border-dr-border p-4 text-sm">
        <h3 id="conflict-title" className="text-base font-bold">
          {theirs === null ? `${what} is no longer on GitHub` : `${what} changed on GitHub`}
        </h3>
        <p>
          Nothing has been overwritten.{" "}
          {theirs !== null && "Lines marked - are only on GitHub, and lines marked + are only in your version."}
        </p>
        <p>To keep parts of both, continue with your version, add the missing lines, and save.</p>
        <div className="flex flex-wrap gap-2 pt-1">
          <button className={PRIMARY} onClick={onKeepMine}>Continue with my version</button>
          {theirs !== null && <button className={BUTTON} onClick={onUseTheirs}>Discard mine and use GitHub's</button>}
        </div>
      </div>
      <pre tabIndex={0} className="min-h-0 flex-1 overflow-auto p-4 font-mono text-xs leading-relaxed">
        {lines.map((line, i) => (
          <div key={i} className={`whitespace-pre-wrap break-words ${COLORS[line.kind]}`}>
            {MARKS[line.kind]} {line.text}
          </div>
        ))}
      </pre>
    </section>
  );
}
