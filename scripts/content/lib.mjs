// Loads the Markdown in content/ from disk. Used by generate.mjs, migrate.mjs and the
// tests. The rules themselves are in core.mjs.
import fs from "node:fs";
import path from "node:path";
import { FOLDERS, parseDate, toArticle, validateEntry } from "./core.mjs";

export * from "./core.mjs";

/** Checks case too: Windows and macOS would accept a name that 404s once deployed. */
function assetExists(assetsDir, name) {
  let dir = assetsDir;
  for (const part of name.split("/")) {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return false;
    if (!fs.readdirSync(dir).includes(part)) return false;
    dir = path.join(dir, part);
  }
  return true;
}

/** Loads all content, newest first. Returns every problem found, not just the first. */
export function loadContent(root) {
  const errors = [];
  const entries = [];
  const seen = new Map();
  const assetsDir = path.join(root, "public", "assets");

  for (const folder of Object.keys(FOLDERS)) {
    const dir = path.join(root, "content", folder);
    if (!fs.existsSync(dir)) {
      errors.push({ file: `content/${folder}/`, message: "folder is missing" });
      continue;
    }
    for (const item of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const file = `content/${folder}/${item.name}`;
      if (!item.isFile() || !item.name.endsWith(".md")) {
        errors.push({ file, message: "only .md files belong here" });
        continue;
      }
      const filename = item.name.slice(0, -3);
      const source = fs.readFileSync(path.join(dir, item.name), "utf8");
      const { data, body, errors: problems } = validateEntry(source, {
        folder,
        filename,
        assetExists: (name) => assetExists(assetsDir, name),
        slugOwner: (slug) => seen.get(slug),
      });
      if (typeof data?.slug === "string" && !seen.has(data.slug)) seen.set(data.slug, file);
      if (problems.length) errors.push(...problems.map((message) => ({ file, message })));
      else entries.push(toArticle(data, body));
    }
  }

  entries.sort((a, b) => parseDate(b.date) - parseDate(a.date) || (a.id < b.id ? -1 : 1));
  return { entries, errors };
}
