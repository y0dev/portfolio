import type { Article } from "@/types";
import { FOLDERS, parseDate, parseFile, toArticle, validateEntry } from "../../scripts/content/core.mjs";
import type { Content, Entry, Folder } from "./types";

const text = (value: unknown) => (typeof value === "string" ? value : "");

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
export function readEntries({ files, assets, drafts, draftFiles, removals, inReview }: Content): Entry[] {
  const names = new Set(assets);
  const hasDraft = new Set(drafts);
  const draftData = new Map(draftFiles.map((file) => [`${file.folder}/${file.name}`, parseFile(file.text).data]));
  const published = new Set(files.map((file) => `${file.folder}/${file.name}`));

  const rows = files.map(({ folder, name, text: source }): Entry => {
    const { data, errors } = checkEntry(source, folder, name, { files, drafts }, (image) => names.has(image));
    return {
      folder,
      name,
      ...summary(draftData.get(`${folder}/${name}`) ?? data, name),
      problems: errors.length,
      draft: hasDraft.has(`${folder}/${name}`),
      removal: removals.includes(`${folder}/${name}`),
      inReview: inReview.includes(`${folder}/${name}`),
      published: true,
    };
  });
  const unpublished = drafts
    .filter((id) => !published.has(id))
    .map((id): Entry => {
      const [folder, name] = id.split("/") as [Folder, string];
      return { folder, name, ...summary(draftData.get(id), name), time: Infinity, problems: 0, draft: true, removal: false, inReview: inReview.includes(id), published: false };
    });
  return [...unpublished, ...rows].sort(
    (a, b) => (a.time === b.time ? 0 : b.time - a.time) || a.name.localeCompare(b.name),
  );
}

/** The entry in the other folder that already uses this slug, if any. */
export function slugOwner(slug: string, folder: Folder, { files, drafts }: Pick<Content, "files" | "drafts">) {
  const other = folder === "notes" ? "articles" : "notes";
  if (files.some((file) => file.folder === other && file.name === slug)) return `content/${other}/${slug}.md`;
  return drafts.includes(`${other}/${slug}`) ? `a draft in ${other}` : undefined;
}

/** The site's own check: everything it reports would fail the build. */
export function checkEntry(
  source: string,
  folder: Folder,
  name: string,
  content: Pick<Content, "files" | "drafts">,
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
