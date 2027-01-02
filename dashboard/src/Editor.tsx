import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { changeSlug, changeType, editEntry, openEntry } from "../../scripts/content/edit.mjs";
import ConfirmDialog from "./ConfirmDialog";
import Conflict from "./Conflict";
import ImagePicker from "./ImagePicker";
import type { PickedImage } from "./ImagePicker";
import PreviewFrame from "./PreviewFrame";
import Publishing from "./Publishing";
import Removal from "./Removal";
import VideoPicker from "./VideoPicker";
import WritingGuide from "./WritingGuide";
import { discardDraft, getDraftImages, getEntry, moveEntry, publishDraft, removeEntry, renameEntry, saveDraft } from "./api";
import { checkEntry, renderEntry, slugProblem, suggestSlug } from "./entries";
import type { Build, Content, EntryState, Folder, NewImage } from "./types";
import { BUTTON, INPUT, LINK, PRIMARY } from "./ui";

interface Fields {
  title: string;
  date: string;
  description: string;
  tags: string[];
  image: { name: string; alt: string };
  style: string | null;
  body: string;
}

const asText = (value: unknown) => (typeof value === "string" ? value : "");

/** The form's values, or null when the file can only be edited as a whole. */
function readFields(source: string): Fields | null {
  try {
    const { data, body } = openEntry(source);
    return {
      title: asText(data.title),
      date: asText(data.date),
      description: asText(data.description),
      tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
      image: { name: asText(data.image?.name), alt: asText(data.image?.alt) },
      style: data.style ?? null,
      body,
    };
  } catch {
    return null;
  }
}

/** Applies only what differs from the source, so everything else in the file stays as it is. */
function applyFields(source: string, fields: Fields) {
  const before = readFields(source)!;
  const changes = Object.fromEntries(
    Object.entries(fields).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key as keyof Fields])),
  );
  return editEntry(source, changes);
}

interface EntryProps {
  folder: Folder;
  name: string;
  content: Content;
  /** Text of an entry that isn't on GitHub yet */
  created?: string;
  onDirty: (dirty: boolean) => void;
  /** What was saved here a moment ago, in case GitHub still answers with an older version */
  latest: () => EntryState | null;
  /** It is like this on GitHub now */
  onSaved: (state: EntryState) => void;
  /**
   * Something was deleted. `left` says whether the entry still exists in some form, and `state`
   * is the plan to delete it, or null if its draft is gone.
   */
  onDeleted: (left: boolean, state: EntryState | null) => void;
  /** It is at `id` now, such as "notes/my-note": with this `state`, or as this text if it was never saved. */
  onMoved: (id: string, now: { source?: string; state?: EntryState }) => void;
}

/** Loads the latest version from GitHub before editing starts. */
export default function EntryEditor(props: EntryProps) {
  const { folder, name, created } = props;
  const latest = useRef(props.latest);
  latest.current = props.latest;
  const [loaded, setLoaded] = useState<{ state: EntryState & { build: Build | null }; images: Record<string, string> }>();
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    getEntry(folder, name)
      .then((state) => ({ ...state, ...latest.current() }))
      .then(async (state) => ({ state, images: await getDraftImages(folder, name, state) }))
      .then((value) => current && setLoaded(value))
      .catch((reason: Error) => current && setError(reason.message));
    return () => {
      current = false;
    };
  }, [folder, name]);

  if (error) {
    return (
      <div role="alert" className="space-y-4 p-8">
        <p>{error}</p>
        <button className={BUTTON} onClick={() => location.reload()}>Reload the page</button>
      </div>
    );
  }
  if (!loaded) return <p role="status" className="p-8 text-dr-text-muted">Loading the latest version…</p>;
  const { state } = loaded;
  if (state.removal || (!state.base.file && !state.draft && state.review?.state === "merged" && created === undefined)) {
    return <Removal folder={folder} name={name} initial={state} siteUrl={props.content.siteUrl} onChange={props.onSaved} onKept={() => props.onDeleted(true, null)} />;
  }
  const source = loaded.state.draft?.file.text ?? loaded.state.base.file?.text ?? created;
  if (source === undefined) return <p className="p-8">There is no entry called {folder}/{name}.</p>;
  return <Editor {...props} source={source} initial={loaded.state} draftImages={loaded.images} />;
}

interface EditorProps extends EntryProps {
  source: string;
  initial: EntryState & { build: Build | null };
  draftImages: Record<string, string>;
}

function Editor({ folder, name, content, source: opened, initial, draftImages, onDirty, onSaved, onDeleted, onMoved }: EditorProps) {
  // `source` is the file the form's changes are applied to. Without fields, it is edited directly.
  const [source, setSource] = useState(opened);
  const [fields, setFields] = useState(() => readFields(opened));
  const [state, setState] = useState<EntryState>(initial);
  // The versions this editor has dealt with. The server refuses to save over anything newer.
  const [seen, setSeen] = useState({
    head: initial.draft?.head ?? null,
    baseOid: initial.draft ? initial.draft.baseOid : (initial.base.file?.oid ?? null),
  });
  const [newImages, setNewImages] = useState<NewImage[]>([]);
  const [savedImages, setSavedImages] = useState(draftImages);
  const publishedOid = state.base.file?.oid ?? null;
  const [conflict, setConflict] = useState<"draft" | "published" | null>(seen.baseOid !== publishedOid ? "published" : null);
  const [status, setStatus] = useState<{ kind: "idle" | "saving" | "publishing" | "saved" | "error"; message?: string }>({ kind: "idle" });
  const [pane, setPane] = useState<"write" | "preview">("write");
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  const [deleting, setDeleting] = useState(false);
  const [moving, setMoving] = useState(false);
  /** The new address while it is being chosen */
  const [address, setAddress] = useState<string | null>(null);
  const [picker, setPicker] = useState<"cover" | "body" | "video" | null>(null);
  const bodyInput = useRef<HTMLTextAreaElement>(null);

  const { text, problem } = useMemo(() => {
    if (!fields) return { text: source, problem: "" };
    try {
      return { text: applyFields(source, fields), problem: "" };
    } catch (error) {
      return { text: source, problem: (error as Error).message };
    }
  }, [source, fields]);

  const onGitHub = state.draft?.file.text ?? state.base.file?.text;
  const catchingUp = state.draft !== null && seen.baseOid !== state.draft.baseOid;
  const used = newImages.filter((image) => text.includes(image.path));
  const dirty = text !== onGitHub || used.length > 0 || catchingUp || !!problem;
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  // Rendering takes a moment, so wait for a pause in typing
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), 250);
    return () => clearTimeout(timer);
  }, [text]);

  const local = useMemo(
    () => ({ ...savedImages, ...Object.fromEntries(newImages.map((image) => [image.path, image.url])) }),
    [savedImages, newImages],
  );
  const assets = useMemo(() => [...new Set([...Object.keys(local), ...(state.draft?.images ?? []).map((i) => i.path), ...content.assets])], [local, state, content.assets]);
  const texts = useMemo(() => [...content.files.map((file) => file.text), settled], [content.files, settled]);
  const article = useMemo(() => renderEntry(settled, folder, name), [settled, folder, name]);
  const errors = useMemo(
    () => checkEntry(settled, folder, name, content, (asset) => assets.includes(asset)).errors,
    [settled, folder, name, content, assets],
  );

  const set = (change: Partial<Fields>) => {
    setFields((current) => current && { ...current, ...change });
    setStatus({ kind: "idle" });
  };

  const otherFolder = folder === "notes" ? "articles" : "notes";
  const otherKind = folder === "notes" ? "article" : "note";
  // Moving works on what is saved, so nothing typed can get lost on the way
  const canMove = onGitHub === undefined ? newImages.length === 0 && !problem : !dirty;

  function load(next: string) {
    setSource(next);
    setFields(readFields(next));
  }

  async function publish() {
    if (!seen.head) return;
    setStatus({ kind: "publishing" });
    try {
      const result = await publishDraft(folder, name, seen.head);
      setState(result.state);
      if (result.outcome === "conflict") setConflict(result.reason);
      setStatus({ kind: "idle" });
      onSaved(result.state);
    } catch (error) {
      setStatus({ kind: "error", message: `No pull request opened: ${(error as Error).message}` });
    }
  }

  /** Follows the pull request. Text only changes here when it is certain that nothing gets lost. */
  function follow(next: EntryState) {
    if (status.kind === "saving" || status.kind === "publishing") return;
    const nextOid = next.base.file?.oid ?? null;
    const merged = next.review?.state === "merged" && next.draft === null && state.draft !== null;
    if (merged && nextOid === state.draft!.file.oid) {
      // Exactly the draft seen here is now the published version, so later edits build on that
      setSeen({ head: null, baseOid: nextOid });
      setState(next);
      onSaved(next);
    } else if (next.draft?.head === state.draft?.head && nextOid === publishedOid) {
      setState(next);
      if (next.review?.state !== state.review?.state) onSaved(next);
    }
    // Anything else is a change from elsewhere, which saving or reopening deals with
  }

  async function save() {
    setStatus({ kind: "saving" });
    try {
      const result = await saveDraft({ folder, name, text, ...seen }, used);
      setState(result.state);
      if (result.outcome === "conflict") {
        setConflict(result.reason);
        setStatus({ kind: "idle" });
        return;
      }
      setSavedImages({ ...savedImages, ...Object.fromEntries(used.map((image) => [image.path, image.url])) });
      setNewImages((current) => current.filter((image) => !used.includes(image)));
      setSeen({ head: result.state.draft?.head ?? null, baseOid: result.state.base.file?.oid ?? null });
      setStatus({ kind: "saved", message: result.outcome === "saved" ? "Draft saved" : "Nothing to save" });
      onSaved(result.state);
    } catch (error) {
      setStatus({ kind: "error", message: `Not saved: ${(error as Error).message}` });
    }
  }

  async function remove() {
    const result = state.draft
      ? await discardDraft(folder, name, state.draft.head)
      : await removeEntry(folder, name, state.base.file!.oid);
    if (result.outcome === "conflict") {
      // It isn't what the warning was about anymore, so show what changed instead
      setDeleting(false);
      setState(result.state);
      setConflict(result.reason);
      return;
    }
    if (result.outcome === "open") onDeleted(true, result.state);
    else onDeleted(state.base.file !== null, null);
  }

  async function move() {
    const result = await moveEntry(folder, name, state.draft?.head ?? null, publishedOid);
    if (result.outcome === "conflict") {
      setMoving(false);
      setState(result.state);
      setConflict(result.reason);
      return;
    }
    onMoved(`${otherFolder}/${name}`, { state: result.state });
  }

  async function rename() {
    const id = `${folder}/${address}`;
    if (!state.draft) return onMoved(id, { source: changeSlug(text, address!) });
    const result = await renameEntry(folder, name, state.draft.head, address!);
    if (result.outcome === "conflict") {
      setAddress(null);
      setState(result.state);
      setConflict(result.reason);
      return;
    }
    onMoved(id, { state: result.state });
  }

  function startMove() {
    if (onGitHub !== undefined) return setMoving(true);
    try {
      onMoved(`${otherFolder}/${name}`, { source: changeType(text, otherKind) });
    } catch (error) {
      setStatus({ kind: "error", message: `The type can't be changed: ${(error as Error).message}` });
    }
  }

  function resolve(keepMine: boolean) {
    if (!keepMine) {
      load(conflict === "draft" ? (state.draft?.file.text ?? text) : (state.base.file?.text ?? text));
      setNewImages([]);
      if (state.draft) void getDraftImages(folder, name, state).then(setSavedImages);
    }
    // A changed draft may come with a changed published version. Show that one next.
    const nextBase = state.draft ? state.draft.baseOid : publishedOid;
    if (conflict === "draft" && nextBase !== publishedOid) {
      setSeen({ head: state.draft?.head ?? null, baseOid: nextBase });
      setConflict("published");
      return;
    }
    setSeen({ head: state.draft?.head ?? null, baseOid: publishedOid });
    setConflict(null);
    setStatus({ kind: "idle" });
  }

  function pick({ path, alt, caption }: PickedImage) {
    setPicker(null);
    if (!fields) return;
    if (picker === "cover") return set({ image: { name: path, alt } });
    const plain = (value: string) => value.replace(/[[\]\n]/g, " ");
    const link = `/assets/${path.split("/").map(encodeURIComponent).join("/")}`;
    const markdown = `![${plain(alt)}](${link})${caption ? `\n\n*${plain(caption).replace(/\*/g, "\\*")}*` : ""}`;
    insert(markdown);
  }

  /** Puts a block where the cursor is in the text. */
  function insert(markdown: string) {
    setPicker(null);
    if (!fields) return;
    const at = bodyInput.current?.selectionEnd ?? fields.body.length;
    const before = fields.body.slice(0, at).trimEnd();
    const after = fields.body.slice(at).trimStart();
    set({ body: `${before}${before && "\n\n"}${markdown}\n${after && "\n"}${after}` });
  }

  const busy = status.kind === "saving" || status.kind === "publishing";
  const path = `content/${folder}/${name}.md`;
  const kind = folder === "notes" ? "note" : "article";
  const moved = !!state.draft?.moved;
  const deleteLabel = state.draft ? (state.base.file || moved ? "Discard draft" : "Delete draft") : state.base.file ? `Delete ${kind}` : "";
  if (conflict) {
    const theirs = conflict === "draft" ? state.draft?.file.text : state.base.file?.text;
    return <Conflict reason={conflict} theirs={theirs ?? null} mine={text} onKeepMine={() => resolve(true)} onUseTheirs={() => resolve(false)} />;
  }

  return (
    <>
      <header className="space-y-2 border-b border-dr-border p-4">
        <a href="#/" className={`text-sm md:hidden ${LINK}`}>All content</a>
        <h2 className="text-xl font-bold leading-tight">{(fields ? fields.title : "") || name}</h2>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-dr-text-muted">
          <span className="break-all font-mono">{path}</span>
          {state.base.file && <a className={LINK} href={new URL(`/${folder === "notes" ? "note" : "article"}/${name}/`, content.siteUrl).href} target="_blank" rel="noreferrer">Live page</a>}
          {(state.draft || state.base.file) && (
            <a className={LINK} href={`https://github.com/y0dev/portfolio/blob/${state.draft?.head ?? state.base.commit}/${path}`} target="_blank" rel="noreferrer">
              {state.draft ? "Draft on GitHub" : "GitHub"}
            </a>
          )}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex gap-2 xl:hidden">
            <button className={BUTTON} aria-pressed={pane === "write"} onClick={() => setPane("write")}>Write</button>
            <button className={BUTTON} aria-pressed={pane === "preview"} onClick={() => setPane("preview")}>Preview</button>
          </span>
          <button className={BUTTON} onClick={() => setDark(!dark)}>{dark ? "Preview light theme" : "Preview dark theme"}</button>
          {deleteLabel && <button className={`${BUTTON} text-red-700 dark:text-red-400`} disabled={busy} onClick={() => setDeleting(true)}>{deleteLabel}</button>}
          <span role="status" className="ml-auto text-sm text-dr-text-muted">
            {status.kind === "saving" ? "Saving…" : status.kind === "saved" && !dirty ? status.message : dirty ? "Not saved" : state.draft ? (state.review ? "In review" : "Draft") : "Published"}
          </span>
          <button className={PRIMARY} disabled={!dirty || !!problem || busy} onClick={() => void save()}>Save draft</button>
        </div>
        <Publishing
          folder={folder} name={name} state={state} initialBuild={initial.build} siteUrl={content.siteUrl}
          blocked={dirty ? "Save the draft first." : errors.length ? "Fix the listed problems first." : ""}
          busy={busy} publishing={status.kind === "publishing"} onPublish={() => void publish()} onUpdate={follow}
        />
        {(status.kind === "error" || problem) && (
          <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">
            {status.kind === "error" ? status.message : `Can't apply this change: ${problem}`}
          </p>
        )}
      </header>

      <div className="flex min-h-0 flex-1">
        <div className={`${pane === "write" ? "flex" : "hidden xl:flex"} min-w-0 flex-1 flex-col gap-4 overflow-y-auto p-4`}>
          {errors.length > 0 && (
            <details open className="rounded-md border border-dr-border p-3 text-sm">
              <summary className="cursor-pointer font-semibold">To fix before publishing ({errors.length})</summary>
              <ul className="ml-5 mt-1 list-disc">{errors.map((error) => <li key={error}>{error}</li>)}</ul>
            </details>
          )}
          {fields ? (
            <>
              <Field label="Title"><input className={INPUT} value={fields.title} onChange={(e) => set({ title: e.target.value })} /></Field>
              <div className="text-sm">
                <span className="mb-1 block font-medium">
                  Address
                  <span className="font-normal text-dr-text-muted">{state.base.file || moved ? " · can't change once published" : canMove ? "" : " · save the draft to change it"}</span>
                </span>
                <span className="flex flex-wrap items-center gap-3">
                  <span className="break-all font-mono">/{kind}/{name}/</span>
                  {!state.base.file && !moved && (
                    <button className={BUTTON} disabled={!canMove || busy} onClick={() => setAddress(suggestSlug(fields.title) || name)}>Change address</button>
                  )}
                </span>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Type" hint={canMove ? undefined : "save the draft to change it"}>
                  <select className={`${INPUT} bg-dr-cream disabled:opacity-60`} value={kind} disabled={!canMove || busy} onChange={startMove}>
                    <option value="article">Article</option>
                    <option value="note">Note</option>
                  </select>
                </Field>
                <Field label="Date" hint="2026-12-31 or December 31, 2026">
                  <input className={INPUT} value={fields.date} onChange={(e) => set({ date: e.target.value })} />
                </Field>
                <TagsField tags={fields.tags} onChange={(tags) => set({ tags })} />
              </div>
              <Field label="Description" hint="One or two sentences for the listing page">
                <textarea rows={2} className={INPUT} value={fields.description} onChange={(e) => set({ description: e.target.value })} />
              </Field>
              <div className="flex items-end gap-3">
                {fields.image.name && (
                  <img src={local[fields.image.name] ?? new URL(`/assets/${fields.image.name}`, content.siteUrl).href} alt="" className="h-16 w-16 rounded-md border border-dr-border object-contain" />
                )}
                <div className="min-w-0 flex-1">
                  <Field label="Main image description"><input className={INPUT} value={fields.image.alt} onChange={(e) => set({ image: { ...fields.image, alt: e.target.value } })} /></Field>
                </div>
                <button className={BUTTON} onClick={() => setPicker("cover")}>{fields.image.name ? "Change image" : "Choose image"}</button>
              </div>
              {(fields.style || readFields(source)?.style) && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={fields.style === "plain"} onChange={(e) => set({ style: e.target.checked ? "plain" : null })} />
                  Plain styling, used by older entries
                </label>
              )}
              <WritingGuide />
              <div className="flex min-h-[24rem] flex-1 flex-col">
                <div className="mb-1 flex items-end justify-between gap-2">
                  <label htmlFor="body" className="text-sm font-medium">Text, in Markdown</label>
                  <span className="flex gap-2">
                    <button className={BUTTON} onClick={() => setPicker("video")}>Insert video</button>
                    <button className={BUTTON} onClick={() => setPicker("body")}>Insert image</button>
                  </span>
                </div>
                <textarea id="body" ref={bodyInput} spellCheck className={`${INPUT} flex-1 resize-none font-mono leading-relaxed`} value={fields.body} onChange={(e) => set({ body: e.target.value })} />
              </div>
              <button className={`self-start text-sm ${LINK}`} onClick={() => { setSource(text); setFields(null); }}>Edit the whole file instead</button>
            </>
          ) : (
            <div className="flex min-h-[24rem] flex-1 flex-col">
              <label htmlFor="file" className="mb-1 text-sm font-medium">Whole file</label>
              <textarea id="file" className={`${INPUT} flex-1 resize-none font-mono leading-relaxed`} value={source} onChange={(e) => { setSource(e.target.value); setStatus({ kind: "idle" }); }} />
              <button className={`mt-2 self-start text-sm ${LINK} disabled:opacity-50`} disabled={!readFields(source)} onClick={() => load(source)}>Back to the form</button>
            </div>
          )}
        </div>
        <div className={`${pane === "preview" ? "block" : "hidden xl:block"} min-w-0 flex-1 border-l border-dr-border`}>
          {article ? <PreviewFrame article={article} siteUrl={content.siteUrl} dark={dark} images={local} /> : <p className="p-4 text-sm">The preview needs a readable file. See what to fix.</p>}
        </div>
      </div>

      {deleting && (
        <ConfirmDialog danger title={`${deleteLabel}?`} confirm={deleteLabel} onConfirm={remove} onClose={() => setDeleting(false)}>
          <p className="font-semibold">{(fields ? fields.title : "") || name}</p>
          {moved && (
            <p><strong>This can't be undone.</strong> The change of type and every other change since the published version are lost. The published {otherKind} stays online.</p>
          )}
          {state.draft && !state.base.file && !moved && (
            <p><strong>This can't be undone.</strong> This {kind} was never published, so the draft is the only copy.{state.draft.images.length > 0 && " The images you uploaded for it are deleted too."}</p>
          )}
          {state.draft && state.base.file && (
            <p><strong>This can't be undone.</strong> Every change since the published version is lost. The published {kind} stays online. To delete that as well, choose Delete {kind} afterwards.</p>
          )}
          {!state.draft && (
            <p>This opens a pull request on GitHub. The {kind} stays online until you merge it. After that, its page is gone and links to it stop working. Images you uploaded for it stay in the repository.</p>
          )}
          {state.draft && state.review?.state === "open" && <p>Pull request #{state.review.number} will be closed.</p>}
          {dirty && <p>You also have unsaved changes here, which will be lost.</p>}
        </ConfirmDialog>
      )}

      {address !== null && (
        <ConfirmDialog
          title="Change address?" confirm="Change address" blocked={!address || address === name || !!slugProblem(address, content)}
          onConfirm={rename} onClose={() => setAddress(null)}
        >
          <label className="block">
            <span className="mb-1 block font-medium">New address</span>
            <input className={`${INPUT} font-mono`} value={address} onChange={(e) => setAddress(e.target.value)} aria-describedby="address-help" />
          </label>
          <p id="address-help">
            {address === name ? "This is the address it has now." : slugProblem(address, content) ? (
              <strong className="text-red-700 dark:text-red-400">{slugProblem(address, content)}</strong>
            ) : (
              <>It changes from <span className="break-all font-mono">/{kind}/{name}/</span> to <span className="break-all font-mono">/{kind}/{address || "…"}/</span>. The title stays as it is.</>
            )}
          </p>
          {state.review?.state === "open" && <p>Pull request #{state.review.number} will be closed. Open a new one afterwards.</p>}
        </ConfirmDialog>
      )}

      {moving && (
        <ConfirmDialog title={`Change to ${otherKind}?`} confirm={`Change to ${otherKind}`} onConfirm={move} onClose={() => setMoving(false)}>
          <p className="font-semibold">{(fields ? fields.title : "") || name}</p>
          {moved ? (
            <p>It stays {otherKind === "note" ? "a note" : "an article"} at its current address, <span className="break-all font-mono">/{otherKind}/{name}/</span>. Other changes you saved are kept.</p>
          ) : (
            <p>Its address changes from <span className="break-all font-mono">/{kind}/{name}/</span> to <span className="break-all font-mono">/{otherKind}/{name}/</span>.</p>
          )}
          {state.base.file && <p>Nothing changes on your site until you open a pull request and merge it. After that, <strong>links to the old address stop working.</strong></p>}
          {state.draft && state.review?.state === "open" && <p>Pull request #{state.review.number} will be closed. Open a new one afterwards.</p>}
        </ConfirmDialog>
      )}

      {picker === "video" && <VideoPicker onPick={insert} onClose={() => setPicker(null)} />}
      {picker && picker !== "video" && (
        <ImagePicker
          purpose={picker} folder={folder} name={name} assets={assets} texts={texts} siteUrl={content.siteUrl} local={local}
          onUpload={(image) => setNewImages((current) => [...current, image])}
          onPick={pick} onClose={() => setPicker(null)}
        />
      )}
    </>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium">{label}{hint && <span className="font-normal text-dr-text-muted"> · {hint}</span>}</span>
      {children}
    </label>
  );
}

/** Keeps the typed text as it is; the tags only change when it does. */
function TagsField({ tags, onChange }: { tags: string[]; onChange: (tags: string[]) => void }) {
  const [typed, setTyped] = useState(() => tags.join(", "));
  const parse = (value: string) => [...new Set(value.split(",").map((tag) => tag.trim()).filter(Boolean))];
  useEffect(() => {
    // Replaced from outside, for example by the version on GitHub
    setTyped((current) => (JSON.stringify(parse(current)) === JSON.stringify(tags) ? current : tags.join(", ")));
  }, [tags]);
  return (
    <Field label="Tags" hint="separated by commas">
      <input className={INPUT} value={typed} onChange={(e) => { setTyped(e.target.value); onChange(parse(e.target.value)); }} />
    </Field>
  );
}
