import type { Article } from "@/types";
import { FOLDERS, SLUG, parseDate, parseFile, slugifyTitle, toArticle, validateEntry } from "../../scripts/content/core.mjs";
import type { Content, Entry, EntryState, Folder } from "./types";

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** The same name in the other folder. */
const otherId = (id: string) => (id.startsWith("notes/") ? id.replace("notes/", "articles/") : id.replace("articles/", "notes/"));

/** What a row shows of a file. */
function summary(data: any, name: string) {
  return {
    title: text(data?.title) || name,
    date: text(data?.date) || undefined,
    time: parseDate(text(data?.date)) ?? 0,
    tags: Array.isArray(data?.tags) ? data.tags.map(String) : [],
  };
}

/**
 * One row per entry, newest first. Entries that only exist as a draft come before them.
 * A draft's title, date and tags are shown instead of the published ones.
 */
export function readEntries({ files, assets, drafts, draftFiles, removals, moves, inReview }: Content): Entry[] {
  const names = new Set(assets);
  const hasDraft = new Set(drafts);
  const draftData = new Map(draftFiles.map((file) => [`${file.folder}/${file.name}`, parseFile(file.text).data]));
  const published = new Set(files.map((file) => `${file.folder}/${file.name}`));

  // Shown as the draft only, not under both types
  const leaving = new Set(moves.map((id) => otherId(id)));
  const rows = files.filter((file) => !leaving.has(`${file.folder}/${file.name}`)).map(({ folder, name, text: source }): Entry => {
    const { data, errors } = checkEntry(source, folder, name, { files, drafts, moves }, (image) => names.has(image));
    return {
      folder,
      name,
      ...summary(draftData.get(`${folder}/${name}`) ?? data, name),
      problems: errors.length,
      draft: hasDraft.has(`${folder}/${name}`),
      moved: false,
      removal: removals.includes(`${folder}/${name}`),
      inReview: inReview.includes(`${folder}/${name}`),
      published: true,
    };
  });
  const unpublished = drafts
    .filter((id) => !published.has(id))
    .map((id): Entry => {
      const [folder, name] = id.split("/") as [Folder, string];
      return { folder, name, ...summary(draftData.get(id), name), time: Infinity, problems: 0, draft: true, moved: moves.includes(id), removal: false, inReview: inReview.includes(id), published: false };
    });
  return [...unpublished, ...rows].sort(
    (a, b) => (a.time === b.time ? 0 : b.time - a.time) || a.name.localeCompare(b.name),
  );
}

/**
 * The list after an entry became `state`, or after its draft was deleted if that is null. GitHub's
 * own list may take a moment to show a change, so the dashboard doesn't wait for it.
 */
export function applyChange(content: Content, id: string, state: EntryState | null): Content {
  const [folder, name] = id.split("/") as [Folder, string];
  const withId = (ids: string[], add: boolean) => [...ids.filter((other) => other !== id), ...(add ? [id] : [])];
  const withFile = (files: Content["files"], file: { text: string } | null | undefined) => [
    ...files.filter((other) => other.folder !== folder || other.name !== name),
    ...(file ? [{ folder, name, text: file.text }] : []),
  ];
  const { draft, removal, review } = state ?? {};
  return {
    ...content,
    files: state ? withFile(content.files, state.base.file) : content.files,
    drafts: withId(content.drafts, !!draft),
    draftFiles: withFile(content.draftFiles, draft?.file),
    removals: withId(content.removals, !!removal),
    moves: withId(content.moves, !!draft?.moved),
    inReview: withId(content.inReview, !!(draft || removal) && review?.state === "open"),
  };
}

/** Why a new entry can't have this address, or "" if it can. */
export function slugProblem(slug: string, { files, drafts }: Pick<Content, "files" | "drafts">) {
  if (!slug) return "";
  if (files.some((file) => file.name === slug) || drafts.some((draft) => draft.split("/")[1] === slug)) {
    return "Another article or note already uses this address.";
  }
  return SLUG.test(slug) && slug.length <= 100 ? "" : "Use lowercase letters and numbers, separated by single dashes.";
}

/** The address that a title suggests. */
export const suggestSlug = (title: string): string => slugifyTitle(title).slice(0, 100).replace(/-$/, "");

/** The entry in the other folder that already uses this slug, if any. */
export function slugOwner(slug: string, folder: Folder, { files, drafts, moves }: Pick<Content, "files" | "drafts" | "moves">) {
  // Its own draft takes the other one away
  if (moves.includes(`${folder}/${slug}`)) return undefined;
  const other = folder === "notes" ? "articles" : "notes";
  if (files.some((file) => file.folder === other && file.name === slug)) return `content/${other}/${slug}.md`;
  return drafts.includes(`${other}/${slug}`) ? `a draft in ${other}` : undefined;
}

/** The site's own check: everything it reports would fail the build. */
export function checkEntry(
  source: string,
  folder: Folder,
  name: string,
  content: Pick<Content, "files" | "drafts" | "moves">,
  assetExists: (name: string) => boolean,
) {
  return validateEntry(source, { folder, filename: name, assetExists, slugOwner: (slug) => slugOwner(slug, folder, content) });
}

/** Renders like the site, but fills gaps so an unfinished entry can be previewed. Null if it can't be read. */
export function renderEntry(source: string, folder: Folder, name: string): Article | null {
  const { data, body } = parseFile(source);
  if (!data) return null;
  return toArticle(
    {
      ...data,
      slug: name,
      type: FOLDERS[folder],
      title: text(data.title) || "Untitled",
      description: text(data.description),
      date: text(data.date),
      tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
      image: { name: text(data.image?.name), alt: text(data.image?.alt) },
    },
    body,
  ) as Article;
}
