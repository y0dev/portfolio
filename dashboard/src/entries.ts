import type { Article } from "@/types";
import { parseDate, toArticle, validateEntry } from "../../scripts/content/core.mjs";
import type { Content, Entry } from "./types";

/** Checks and renders every file with the site's own rules, newest first. */
export function readEntries({ files, assets }: Content): Entry[] {
  const names = new Set(assets);
  const owners = new Map<string, string>();

  return files
    .map((file): Entry => {
      const path = `content/${file.folder}/${file.name}.md`;
      const { data, body, errors } = validateEntry(file.text, {
        folder: file.folder,
        filename: file.name,
        assetExists: (name) => names.has(name),
        slugOwner: (slug) => owners.get(slug),
      });
      if (typeof data?.slug === "string" && !owners.has(data.slug)) owners.set(data.slug, path);
      const valid = errors.length === 0;
      return {
        file,
        path,
        errors,
        title: typeof data?.title === "string" && data.title ? data.title : file.name,
        date: typeof data?.date === "string" ? data.date : undefined,
        time: (typeof data?.date === "string" && parseDate(data.date)) || 0,
        tags: valid ? data.tags : [],
        article: valid ? (toArticle(data, body) as Article) : undefined,
      };
    })
    .sort((a, b) => b.time - a.time || a.path.localeCompare(b.path));
}
