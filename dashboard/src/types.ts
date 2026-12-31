import type { Article } from "@/types";

export interface ContentFile {
  folder: "articles" | "notes";
  name: string;
  oid: string;
  text: string;
}

/** GET /api/content */
export interface Content {
  email: string;
  siteUrl: string;
  commit: string;
  files: ContentFile[];
  assets: string[];
}

export interface Entry {
  file: ContentFile;
  path: string;
  title: string;
  date?: string;
  time: number;
  tags: string[];
  errors: string[];
  /** Missing when the file has errors */
  article?: Article;
}

export interface PreviewMessage {
  type: "preview";
  article: Article;
  siteUrl: string;
  dark: boolean;
}
