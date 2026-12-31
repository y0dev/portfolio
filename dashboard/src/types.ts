import type { Article } from "@/types";

export type Folder = "articles" | "notes";

export interface ContentFile {
  folder: Folder;
  name: string;
  text: string;
}

/** GET /api/content */
export interface Content {
  email: string;
  siteUrl: string;
  commit: string;
  files: ContentFile[];
  assets: string[];
  /** For example "notes/my-note" */
  drafts: string[];
}

/** GET /api/entry. The Worker's github.ts explains the fields. */
export interface EntryState {
  base: { commit: string; file: { oid: string; text: string } | null };
  draft: {
    head: string;
    file: { oid: string; text: string };
    baseOid: string | null;
    images: { path: string }[];
  } | null;
}

/** One row in the list */
export interface Entry {
  folder: Folder;
  name: string;
  title: string;
  date?: string;
  time: number;
  tags: string[];
  problems: number;
  draft: boolean;
  published: boolean;
}

/** An image that hasn't been saved to GitHub yet */
export interface NewImage {
  path: string;
  blob: Blob;
  /** Data URL: the sandboxed preview can't read the dashboard's blob URLs */
  url: string;
}

export interface PreviewMessage {
  type: "preview";
  article: Article;
  siteUrl: string;
  dark: boolean;
  /** Where to find images that aren't on the public site yet, by path inside assets/ */
  images: Record<string, string>;
}
