import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import EntryEditor from "./Editor";
import NewEntry from "./NewEntry";
import { getContent, signOut } from "./api";
import { applyChange, readEntries } from "./entries";
import type { Content, Entry, EntryState, Folder } from "./types";
import { BUTTON, FOCUS, INPUT, LINK, PRIMARY } from "./ui";

type Load = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; content: Content };
type Filter = "all" | "articles" | "notes" | "drafts";

const FILTERS: [Filter, string, (entry: Entry) => boolean][] = [
  ["all", "All", () => true],
  ["articles", "Articles", (entry) => entry.folder === "articles"],
  ["notes", "Notes", (entry) => entry.folder === "notes"],
  ["drafts", "Drafts", (entry) => entry.draft],
];
/** How long GitHub's answers may still be from before a change made here */
const LATE_MS = 60_000;
const LEAVE = "Leave without saving? Your changes will be lost.";

/** The selected page from the address, asking first if that would lose changes. */
function usePage(isDirty: () => boolean) {
  const [hash, setHash] = useState(location.hash);
  const shown = useRef(location.hash);
  useEffect(() => {
    const update = () => {
      if (location.hash === shown.current) return;
      if (isDirty() && !confirm(LEAVE)) {
        history.replaceState(null, "", shown.current || "#/");
        return;
      }
      shown.current = location.hash;
      setHash(location.hash);
    };
    const warn = (event: BeforeUnloadEvent) => {
      if (isDirty()) event.preventDefault();
    };
    addEventListener("hashchange", update);
    addEventListener("beforeunload", warn);
    return () => {
      removeEventListener("hashchange", update);
      removeEventListener("beforeunload", warn);
    };
  }, [isDirty]);
  return hash.replace(/^#\/?/, "");
}

export default function App() {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  useEffect(() => {
    getContent()
      .then((content) => setLoad({ state: "ready", content }))
      .catch((error: Error) => setLoad({ state: "error", message: error.message }));
  }, []);

  if (load.state === "loading") {
    return <p role="status" className="p-8 text-dr-text-muted">Loading articles and notes from GitHub…</p>;
  }
  if (load.state === "error") {
    return (
      <div role="alert" className="space-y-4 p-8 text-dr-text">
        <p>{load.message}</p>
        <button className={BUTTON} onClick={() => location.reload()}>Reload the page</button>
      </div>
    );
  }
  return <Dashboard initial={load.content} />;
}

function Dashboard({ initial }: { initial: Content }) {
  const [content, setContent] = useState(initial);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [created, setCreated] = useState<Record<string, string>>({});
  const [refreshError, setRefreshError] = useState("");
  const [reloads, setReloads] = useState(0);
  const dirty = useRef(false);
  const onDirty = useCallback((value: boolean) => {
    dirty.current = value;
  }, []);
  const page = usePage(useCallback(() => dirty.current, []));
  const entries = useMemo(() => readEntries(content), [content]);

  /** Changes made here a moment ago. They count more than what GitHub still says about these entries. */
  const recent = useRef(new Map<string, { state: EntryState | null; at: number }>());
  const refresh = useCallback(() => {
    setRefreshError("");
    const started = Date.now();
    getContent().then(
      (latest) => {
        for (const [id, { state, at }] of recent.current) {
          if (at < started - LATE_MS) recent.current.delete(id);
          else latest = applyChange(latest, id, state);
        }
        setContent(latest);
      },
      (error: Error) => setRefreshError(error.message),
    );
  }, []);
  const update = (changes: Record<string, EntryState | null>) => {
    for (const [id, state] of Object.entries(changes)) {
      // Last in the map, so that it is applied last too
      recent.current.delete(id);
      recent.current.set(id, { state, at: Date.now() });
      setContent((current) => applyChange(current, id, state));
    }
    refresh();
  };
  const latestOf = (id: string) => {
    const change = recent.current.get(id);
    return change && change.at > Date.now() - LATE_MS ? change.state : null;
  };

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = FILTERS.find(([value]) => value === filter)![2];
  const shown = entries.filter((entry) => {
    const text = [entry.title, entry.name, ...entry.tags].join(" ").toLowerCase();
    return matches(entry) && words.every((word) => text.includes(word));
  });

  const [, folder, name] = /^(articles|notes)\/([^/]+)$/.exec(page) ?? [];

  return (
    <div className="flex h-full flex-col bg-dr-cream text-dr-text md:flex-row">
      <aside className={`${page ? "hidden md:flex" : "flex"} min-h-0 flex-1 flex-col border-r border-dr-border md:w-80 md:flex-none`}>
        <div className="space-y-3 border-b border-dr-border p-4">
          <div className="flex items-center gap-2">
            <h1 className="mr-auto text-lg font-bold">Content</h1>
            <button className={BUTTON} onClick={refresh}>Refresh</button>
            <a href="#/new" className={PRIMARY}>New</a>
          </div>
          {refreshError && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{refreshError}</p>}
          <input
            type="search"
            aria-label="Search by title, slug or tag"
            placeholder="Search title, slug or tag"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className={INPUT}
          />
          <div className="flex flex-wrap gap-1" role="group" aria-label="Show">
            {FILTERS.map(([value, label, test]) => (
              <button
                key={value}
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
                className={`rounded-md px-2 py-1 text-sm ${FOCUS} ${filter === value ? "bg-dr-hover font-semibold text-dr-text" : "text-dr-text-muted hover:bg-dr-hover"}`}
              >
                {label} {entries.filter(test).length}
              </button>
            ))}
          </div>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {shown.map((entry) => (
            <EntryRow key={`${entry.folder}/${entry.name}`} entry={entry} selected={page === `${entry.folder}/${entry.name}`} />
          ))}
          {shown.length === 0 && (
            <li className="p-4 text-sm text-dr-text-muted">{filter === "drafts" && !search ? "There are no drafts." : "Nothing matches this search."}</li>
          )}
        </ul>
        <p className="flex items-center justify-between gap-2 border-t border-dr-border p-4 text-xs text-dr-text-muted">
          Signed in as {content.email}
          {content.canSignOut && <button className={LINK} onClick={() => void signOut().then(() => location.reload())}>Sign out</button>}
        </p>
      </aside>

      <main className={`${page ? "flex" : "hidden md:flex"} min-h-0 min-w-0 flex-1 flex-col`}>
        {page === "new" ? (
          <NewEntry
            content={content}
            onCreate={(newFolder, newName, source) => {
              setCreated((current) => ({ ...current, [`${newFolder}/${newName}`]: source }));
              location.hash = `#/${newFolder}/${newName}`;
            }}
          />
        ) : folder && name ? (
          <EntryEditor key={`${page} ${reloads}`} folder={folder as Folder} name={name} content={content} created={created[page]} latest={() => latestOf(page)} onDirty={onDirty}
            onSaved={(state) => update({ [page]: state })}
            onMoved={(moved, { source, state }) => {
              dirty.current = false;
              setCreated(({ [page]: _, ...others }) => (source === undefined ? others : { ...others, [moved]: source }));
              if (state) update({ [page]: null, [moved]: state });
              location.hash = `#/${moved}`;
            }}
            onDeleted={(left, state) => {
              dirty.current = false;
              setCreated(({ [page]: _, ...others }) => others);
              update({ [page]: state });
              if (left) setReloads((count) => count + 1);
              else location.hash = "#/";
            }}
          />
        ) : (
          <p className="m-auto p-8 text-dr-text-muted">
            {page ? `There is no page called ${page}.` : "Choose an article or note, or start a new one."}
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
        href={`#/${entry.folder}/${entry.name}`}
        aria-current={selected ? "page" : undefined}
        className={`block px-4 py-3 hover:bg-dr-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--dr-amber-deep)] ${selected ? "bg-dr-hover" : ""}`}
      >
        <span className="block font-medium leading-snug">{entry.title}</span>
        <span className="mt-1 block text-xs text-dr-text-muted">
          {entry.folder === "notes" ? "Note" : "Article"} · {entry.moved ? `published as ${entry.folder === "notes" ? "an article" : "a note"}` : entry.published ? (entry.date ?? "no date") : "not published"}
          {entry.draft && <strong className="text-[var(--dr-amber-deep)]"> · {entry.inReview ? "In review" : "Draft"}</strong>}
          {entry.removal && <strong className="text-red-700 dark:text-red-400"> · Waiting to be deleted</strong>}
          {entry.problems > 0 && <strong className="text-red-700 dark:text-red-400"> · {entry.problems} to fix</strong>}
        </span>
      </a>
    </li>
  );
}
