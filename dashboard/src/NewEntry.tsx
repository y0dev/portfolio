import { useState } from "react";
import { FOLDERS, SLUG, slugifyTitle } from "../../scripts/content/core.mjs";
import { createEntry } from "../../scripts/content/edit.mjs";
import type { Content, Folder } from "./types";
import { BUTTON, INPUT, PRIMARY } from "./ui";

const today = () => {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
};

interface Props {
  content: Content;
  onCreate: (folder: Folder, name: string, source: string) => void;
}

export default function NewEntry({ content, onCreate }: Props) {
  const [folder, setFolder] = useState<Folder>("articles");
  const [title, setTitle] = useState("");
  const [ownSlug, setOwnSlug] = useState<string>();
  const slug = ownSlug ?? slugifyTitle(title).slice(0, 100).replace(/-$/, "");

  const taken =
    content.files.some((file) => file.name === slug) || content.drafts.some((draft) => draft.split("/")[1] === slug);
  const problem = !slug
    ? ""
    : taken
      ? "Another article or note already uses this address."
      : !SLUG.test(slug) || slug.length > 100
        ? "Use lowercase letters and numbers, separated by single dashes."
        : "";

  return (
    <form
      className="mx-auto w-full max-w-xl space-y-5 overflow-y-auto p-6"
      onSubmit={(event) => {
        event.preventDefault();
        const fields = { title: title.trim(), slug, type: FOLDERS[folder], date: today(), description: "", tags: [], image: { name: "", alt: "" } };
        onCreate(folder, slug, createEntry(fields, ""));
      }}
    >
      <h2 className="text-xl font-bold">New entry</h2>
      <fieldset className="flex gap-6 text-sm">
        <legend className="mb-1 font-medium">Type</legend>
        {(["articles", "notes"] as const).map((value) => (
          <label key={value} className="flex items-center gap-2">
            <input type="radio" name="type" checked={folder === value} onChange={() => setFolder(value)} />
            {value === "articles" ? "Article" : "Note"}
          </label>
        ))}
      </fieldset>
      <label className="block text-sm">
        <span className="mb-1 block font-medium">Title</span>
        <input required autoFocus value={title} onChange={(event) => setTitle(event.target.value)} className={INPUT} />
      </label>
      <label className="block text-sm">
        <span className="mb-1 block font-medium">Address</span>
        <input required value={slug} onChange={(event) => setOwnSlug(event.target.value)} aria-describedby="slug-help" className={`${INPUT} font-mono`} />
        <span id="slug-help" className="mt-1 block text-dr-text-muted">
          {problem ? <strong className="text-red-700 dark:text-red-400">{problem}</strong> : `/${FOLDERS[folder]}/${slug || "…"}/ — this can't be changed here later.`}
        </span>
      </label>
      <div className="flex gap-2">
        <button className={PRIMARY} disabled={!title.trim() || !slug || !!problem}>Start writing</button>
        <a href="#/" className={BUTTON}>Cancel</a>
      </div>
    </form>
  );
}
