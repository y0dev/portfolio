import { useState } from "react";
import { FOCUS } from "./ui";

const KEY = "writing-guide";

/** The order to write a recap in. Only a reminder: it never becomes part of the text. */
export default function WritingGuide() {
  const [open] = useState(() => localStorage.getItem(KEY) !== "closed");
  return (
    <details
      open={open}
      onToggle={(event) => localStorage.setItem(KEY, event.currentTarget.open ? "open" : "closed")}
      className="rounded-md border border-dr-border p-3 text-sm"
    >
      <summary className={`cursor-pointer font-semibold ${FOCUS}`}>Writing reminder: order for a book or sermon recap</summary>
      <ol className="ml-5 mt-2 list-decimal space-y-1">
        <li>Introduce a compelling observation or question.</li>
        <li>Explain what the author teaches.</li>
        <li>Reflect on how that truth exposes something in our own lives.</li>
        <li>Connect it to Scripture and Christian discipleship.</li>
      </ol>
      <p className="mt-2 text-dr-text-muted">Don't start with what the author says and leave the application for a few lines at the end.</p>
    </details>
  );
}
