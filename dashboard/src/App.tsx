import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readEntries } from "./entries";
import type { Content, Entry } from "./types";

type Load = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; content: Content };
type Filter = "all" | "articles" | "notes";

const FILTERS: [Filter, string][] = [["all", "All"], ["articles", "Articles"], ["notes", "Notes"]];
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--dr-amber-deep)]";
const BUTTON = `rounded-md border border-dr-border px-3 py-1.5 text-sm text-dr-text hover:bg-dr-hover ${FOCUS}`;

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const update = () => setHash(location.hash);
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);
  return hash.replace(/^#\/?/, "");
}

export default function App() {
  const [load, setLoad] = useState<Load>({ state: "loading" });

  const refresh = useCallback(async () => {
    setLoad({ state: "loading" });
    try {
      const response = await fetch("/api/content");
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setLoad({ state: "ready", content: body });
    } catch (error) {
      // An expired sign-in redirects to another site, which fetch reports as a network error
      const expired = error instanceof TypeError || error instanceof SyntaxError;
      setLoad({
        state: "error",
        message: expired ? "Couldn't reach the dashboard. Your sign-in may have expired." : (error as Error).message,
      });
    }
  }, []);
  useEffect(() => void refresh(), [refresh]);

  if (load.state === "loading") {
    return <p role="status" className="p-8 text-dr-text-muted">Loading articles and notes from GitHub…</p>;
  }
  if (load.state === "error") {
    return (
      <div role="alert" className="p-8 space-y-4 text-dr-text">
        <p>{load.message}</p>
        <button className={BUTTON} onClick={() => location.reload()}>Reload the page</button>
      </div>
    );
  }
  return <Dashboard content={load.content} refresh={refresh} />;
}

function Dashboard({ content, refresh }: { content: Content; refresh: () => void }) {
  const entries = useMemo(() => readEntries(content), [content]);
  const selectedPath = useHash();
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = entries.filter((entry) => {
    if (filter !== "all" && entry.file.folder !== filter) return false;
    const text = [entry.title, entry.file.name, ...entry.tags].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const selected = entries.find((entry) => `${entry.file.folder}/${entry.file.name}` === selectedPath);

  return (
    <div className="flex h-full flex-col md:flex-row bg-dr-cream text-dr-text">
      <aside className={`${selected ? "hidden md:flex" : "flex"} min-h-0 flex-1 flex-col border-r border-dr-border md:w-96 md:flex-none`}>
        <div className="space-y-3 border-b border-dr-border p-4">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-lg font-bold">Content</h1>
            <button className={BUTTON} onClick={refresh}>Refresh</button>
          </div>
          <input
            type="search"
            aria-label="Search by title, slug or tag"
            placeholder="Search title, slug or tag"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className={`w-full rounded-md border border-dr-border bg-transparent px-3 py-2 text-sm ${FOCUS}`}
          />
          <div className="flex gap-1" role="group" aria-label="Show">
            {FILTERS.map(([value, label]) => (
              <button
                key={value}
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
                className={`rounded-md px-3 py-1 text-sm ${FOCUS} ${filter === value ? "bg-dr-hover font-semibold text-dr-text" : "text-dr-text-muted hover:bg-dr-hover"}`}
              >
                {label} {entries.filter((entry) => value === "all" || entry.file.folder === value).length}
              </button>
            ))}
          </div>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {shown.map((entry) => (
            <EntryRow key={entry.path} entry={entry} selected={entry === selected} />
          ))}
          {shown.length === 0 && <li className="p-4 text-sm text-dr-text-muted">Nothing matches this search.</li>}
        </ul>
        <p className="border-t border-dr-border p-4 text-xs text-dr-text-muted">
          Signed in as {content.email}. Read only for now.
        </p>
      </aside>

      <main className={`${selected ? "flex" : "hidden md:flex"} min-h-0 min-w-0 flex-1 flex-col`}>
        {selected ? (
          <EntryView key={selected.path} entry={selected} content={content} />
        ) : (
          <p className="m-auto p-8 text-dr-text-muted">
            {selectedPath ? `There is no entry called ${selectedPath}.` : "Choose an article or note to preview it."}
          </p>
        )}
      </main>
    </div>
  );
}

function EntryRow({ entry, selected }: { entry: Entry; selected: boolean }) {
  return (
    <li className="border-b border-dr-border">
      <a
        href={`#/${entry.file.folder}/${entry.file.name}`}
        aria-current={selected ? "page" : undefined}
        className={`block px-4 py-3 hover:bg-dr-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--dr-amber-deep)] ${selected ? "bg-dr-hover" : ""}`}
      >
        <span className="block font-medium leading-snug">{entry.title}</span>
        <span className="mt-1 block text-xs text-dr-text-muted">
          {entry.file.folder === "notes" ? "Note" : "Article"} · {entry.date ?? "no date"}
          {entry.errors.length > 0 && (
            <strong className="text-red-700 dark:text-red-400"> · {entry.errors.length} to fix</strong>
          )}
        </span>
      </a>
    </li>
  );
}

function EntryView({ entry, content }: { entry: Entry; content: Content }) {
  const [tab, setTab] = useState<"preview" | "markdown">(entry.article ? "preview" : "markdown");
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  const { article } = entry;
  const publicUrl = article && new URL(`/${article.type}/${article.id}/`, content.siteUrl).href;
  const githubUrl = `https://github.com/y0dev/portfolio/blob/${content.commit}/${entry.path}`;

  return (
    <>
      <header className="space-y-3 border-b border-dr-border p-4">
        <a href="#/" className={`text-sm underline md:hidden ${FOCUS}`}>All content</a>
        <h2 className="text-xl font-bold leading-tight">{entry.title}</h2>
        <p className="break-all font-mono text-xs text-dr-text-muted">{entry.path}</p>
        <div className="flex flex-wrap items-center gap-2">
          {article && (
            <button className={BUTTON} aria-pressed={tab === "preview"} onClick={() => setTab("preview")}>Preview</button>
          )}
          <button className={BUTTON} aria-pressed={tab === "markdown"} onClick={() => setTab("markdown")}>Markdown</button>
          {tab === "preview" && (
            <button className={BUTTON} onClick={() => setDark(!dark)}>{dark ? "Show light theme" : "Show dark theme"}</button>
          )}
          <span className="flex gap-4 text-sm md:ml-auto">
            {publicUrl && <a className={`underline ${FOCUS}`} href={publicUrl} target="_blank" rel="noreferrer">Live page</a>}
            <a className={`underline ${FOCUS}`} href={githubUrl} target="_blank" rel="noreferrer">GitHub</a>
          </span>
        </div>
      </header>
      {entry.errors.length > 0 && (
        <div role="alert" className="border-b border-dr-border p-4 text-sm">
          <p className="font-semibold">This file would fail the site build:</p>
          <ul className="ml-5 list-disc">{entry.errors.map((error) => <li key={error}>{error}</li>)}</ul>
        </div>
      )}
      {tab === "preview" && article ? (
        <Preview article={article} siteUrl={content.siteUrl} dark={dark} />
      ) : (
        <pre tabIndex={0} className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words p-4 font-mono text-sm">{entry.file.text}</pre>
      )}
    </>
  );
}

function Preview({ article, siteUrl, dark }: { article: NonNullable<Entry["article"]>; siteUrl: string; dark: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source === frame.current?.contentWindow && event.data?.type === "preview-ready") setReady(true);
    };
    addEventListener("message", receive);
    return () => removeEventListener("message", receive);
  }, []);

  useEffect(() => {
    // The sandboxed frame has no origin to name, so "*" is the only target that reaches it
    if (ready) frame.current?.contentWindow?.postMessage({ type: "preview", article, siteUrl, dark }, "*");
  }, [ready, article, siteUrl, dark]);

  return (
    <iframe ref={frame} title="Preview" src="/preview.html" sandbox="allow-scripts" className="min-h-0 w-full flex-1 border-0" />
  );
}
