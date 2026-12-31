// Validates content/ and writes src/data/generated/articles.ts.
// With --check it only validates.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadContent } from "./lib.mjs";

const args = process.argv.slice(2);
const rootArg = args.find((a) => !a.startsWith("--"));
const root = rootArg ? path.resolve(rootArg) : fileURLToPath(new URL("../..", import.meta.url));

const { entries, errors } = loadContent(root);

if (errors.length) {
  console.error(`\nContent check failed with ${errors.length} problem${errors.length > 1 ? "s" : ""}:\n`);
  for (const { file, message } of errors) {
    console.error(`  ${file}: ${message}`);
    if (process.env.GITHUB_ACTIONS) console.log(`::error file=${file}::${message}`);
  }
  console.error("");
  process.exit(1);
}

const count = (type) => entries.filter((e) => e.type === type).length;
const summary = `${count("article")} articles and ${count("note")} notes`;

if (args.includes("--check")) {
  console.log(`Content check passed: ${summary}.`);
} else {
  const outFile = path.join(root, "src", "data", "generated", "articles.ts");
  const output = `// GENERATED FILE - DO NOT EDIT.
// Built from the Markdown in content/ by scripts/content/generate.mjs.
// Change the Markdown instead, then run: npm run content:generate
import type { Article } from "@/types";

export const articles: Article[] = ${JSON.stringify(entries, null, 2)};
`;
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, output);
  console.log(`Generated src/data/generated/articles.ts from ${summary}.`);
}
