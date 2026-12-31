// One-time conversion of src/data/articles.legacy.ts to Markdown in content/.
// Repeatable: the same input always writes the same files. It refuses to replace
// files that differ from its output unless run with --force.
//
//   npm run content:migrate              write content/ and the report
//   npm run content:migrate -- --force   also overwrite edited files
//
// Every block is converted, rendered again and compared with the original. A block
// that would change is kept as HTML in the Markdown file and listed in the report.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as cheerio from "cheerio";
import TurndownService from "turndown";
import ts from "typescript";
import { FOLDERS, loadContent, renderSections } from "./lib.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const force = process.argv.includes("--force");

function loadLegacy() {
  const source = fs.readFileSync(path.join(root, "src/data/articles.legacy.ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("module", "exports", "require", outputText)(module, module.exports, () => ({}));
  return module.exports.articles;
}

// --------------------------------------------------------------- comparing

const BLOCK = "p|li|ul|ol|h[1-6]|table|thead|tbody|tr|th|td|pre|blockquote|div|hr";

/** HTML reduced to structure, text, links, images and code. Styling is left out. */
export function normalize(html) {
  const $ = cheerio.load(html, null, false);
  $("div.overflow-x-auto").each((_, el) => void $(el).replaceWith($(el).contents()));
  const visit = (node, inPre) => {
    if (node.type === "text") return $.text([node]).replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`).replace(/\s+/g, inPre ? "$&" : " ");
    if (node.type !== "tag") return "";
    const attrs = { ...node.attribs };
    if (["th", "td"].includes(node.name)) {
      const align = attrs.align ?? /text-(center|right)/.exec(attrs.class ?? "")?.[1] ?? /text-align:\s*(center|right)/.exec(attrs.style ?? "")?.[1];
      if (align && align !== "left") attrs.align = align;
      else delete attrs.align;
    }
    const language = /language-(\w+)/.exec(attrs.class ?? "")?.[1];
    const carousel = /article-carousel[\w-]*/.exec(attrs.class ?? "")?.[0];
    for (const key of ["class", "style", "id"]) delete attrs[key];
    if (language && language !== "text") attrs.language = language;
    if (carousel) attrs.carousel = carousel;
    const open = Object.entries(attrs).sort().map(([k, v]) => ` ${k}=${JSON.stringify(v)}`).join("");
    const pre = inPre || node.name === "pre";
    return `<${node.name}${open}>${node.children.map((c) => visit(c, pre)).join("")}</${node.name}>`;
  };
  return $.root().contents().toArray().map((n) => visit(n, false)).join("")
    .split(/(<pre>[\s\S]*?<\/pre>)/)
    .map((part, i) =>
      i % 2 ? part : part.replace(new RegExp(` *(</?(?:${BLOCK})(?: [^>]*)?>) *`, "g"), "$1"))
    .join("")
    .replace(/<br><\/br><\/p>/g, "</p>")
    .trim();
}

// -------------------------------------------------------------- converting

/** Markup without the classes and styles that the build adds again. */
function bareHtml(html, plain) {
  const $ = cheerio.load(html, null, false);
  if (!plain) {
    $("*").each((_, el) => {
      const $el = $(el);
      const language = /language-\w+/.exec($el.attr("class") ?? "")?.[0];
      $el.removeAttr("class").removeAttr("style");
      if (/^h[1-6]$/.test(el.name)) $el.removeAttr("id");
      if (language && language !== "language-text") $el.attr("class", language);
    });
    $("div").each((_, el) => {
      if (!Object.keys(el.attribs).length) $(el).replaceWith($(el).contents());
    });
  }
  // A blank line would end an HTML block in Markdown.
  return $.html().trim().split(/(<pre[\s\S]*?<\/pre>)/)
    .map((part, i) => (i % 2 ? part.replace(/\n(?=[ \t]*\n)/g, "&#10;") : part.replace(/\n\s*\n/g, "\n")))
    .join("");
}

function createConverter(plain) {
  const td = new TurndownService({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
    bulletListMarker: "-",
    emDelimiter: "*",
    hr: "---",
  });
  const inline = (content) => content.trim().replace(/\s*\n\s*/g, " ").replace(/\|/g, "\\|");

  td.addRule("listItem", {
    filter: "li",
    replacement(content, node) {
      const parent = node.parentNode;
      let prefix = "- ";
      if (parent.nodeName === "OL") {
        const start = Number(parent.getAttribute("start") || 1);
        prefix = `${start + Array.prototype.indexOf.call(parent.children, node)}. `;
      }
      const text = content.replace(/^\n+/, "").replace(/\n+$/, "").replace(/\n(?=.)/g, `\n${" ".repeat(prefix.length)}`);
      // Paragraphs inside items need a blank line between the items.
      const gap = Array.from(node.children).some((child) => child.nodeName === "P") ? "\n\n" : "\n";
      return prefix + text + (node.nextElementSibling ? gap : "");
    },
  });
  td.addRule("checkbox", {
    filter: (node) => node.nodeName === "INPUT" && node.getAttribute("type") === "checkbox",
    replacement: (_, node) => (node.hasAttribute("checked") ? "[x] " : "[ ] "),
  });
  td.addRule("strikethrough", { filter: ["del", "s"], replacement: (c) => `~~${c}~~` });
  td.addRule("codeBlock", {
    filter: (node) => node.nodeName === "PRE" && node.children.length === 1 && node.firstChild.nodeName === "CODE" && !node.firstChild.children.length,
    replacement(_, node) {
      const language = /language-(\w+)/.exec(node.firstChild.getAttribute("class") || "")?.[1] ?? "";
      const code = node.textContent.replace(/\n$/, "");
      const longest = Math.max(2, ...[...code.matchAll(/^ *(`{3,})/gm)].map((m) => m[1].length));
      const fence = "`".repeat(longest + 1);
      return `\n\n${fence}${language}\n${code}\n${fence}\n\n`;
    },
  });
  // As Markdown headings these would start a new section.
  td.addRule("bodyHeading", {
    filter: ["h2", "h3", "h4"],
    replacement: (_, node) => `\n\n${bareHtml(node.outerHTML, plain)}\n\n`,
  });
  // Consecutive "**Label:** value" lines, which the build turns back into this wrapper.
  td.addRule("labelLines", {
    filter: (node) => node.nodeName === "DIV" && /space-y-2/.test(node.className),
    replacement: (content) => `\n\n${content.trim().replace(/\n{2,}/g, "\n")}\n\n`,
  });
  td.addRule("tableCell", { filter: ["th", "td"], replacement: (content) => ` ${inline(content)} |` });
  td.addRule("tableRow", {
    filter: "tr",
    replacement(content, node) {
      const row = `|${content}\n`;
      if (node.parentNode.nodeName !== "THEAD") return row;
      const rule = Array.from(node.children, (cell) => {
        const align = cell.getAttribute("align") || /text-(center|right)/.exec(cell.className)?.[1];
        return align === "center" ? " :---: |" : align === "right" ? " ---: |" : " --- |";
      });
      return `${row}|${rule.join("")}\n`;
    },
  });
  td.addRule("tableGroup", { filter: ["thead", "tbody"], replacement: (content) => content });
  td.addRule("table", { filter: "table", replacement: (content) => `\n\n${content.trim()}\n\n` });
  return td;
}

function convertSection(html, plain, note) {
  const td = createConverter(plain);
  const render = (md) => renderSections(md, { plain }).map((s) => s.htmlContent).join("");
  const $ = cheerio.load(html, null, false);
  // A <br> that ends a paragraph has no visible effect and no Markdown form.
  $("p > br:last-child").each((_, br) => {
    if (br.next) return;
    note("trailing `<br>` removed", $(br).parent().text());
    $(br).remove();
  });
  // Code holding <name> placeholders that browsers read as tags, and empty bold text.
  // Turndown can't express these, so they pass through it as markers.
  const kept = [];
  const toMarkdown = (original) => {
    const $block = cheerio.load(original, null, false);
    $block("code:has(*), strong").each((_, el) => {
      const $el = $block(el);
      if ($el.closest("pre").length || (el.name === "strong" && $el.text().trim())) return;
      $el.replaceWith(`KEPTHTML${kept.push(bareHtml($block.html(el), plain)) - 1}END`);
    });
    return td.turndown($block.html()).trim().replace(/KEPTHTML(\d+)END/g, (_, i) => kept[i]);
  };
  const parts = [];
  let previous = null;
  for (const node of $.root().contents().toArray()) {
    const original = $.html(node);
    if (!original.trim()) continue;
    kept.length = 0;
    let md = toMarkdown(original);
    if (normalize(render(md)) !== normalize(original)) {
      md = bareHtml(original, plain);
      note("block kept as HTML", md);
      if (normalize(render(md)) !== normalize(original)) note("NOT REPRODUCED", original);
    } else {
      for (const html of [...kept, ...(/^<h[2-4]>/.test(md) ? [md] : [])]) note("kept as inline HTML", html);
    }
    // Markdown joins neighbouring lists of the same kind.
    if (previous && previous === node.name && /^[uo]l$/.test(node.name)) parts.push("<!-- -->");
    parts.push(md);
    previous = node.name;
  }
  const result = parts.join("\n\n");
  if (normalize(render(result)) !== normalize($.html())) note("NOT REPRODUCED", "section as a whole");
  return result;
}

const quote = (value) => JSON.stringify(value);

function toMarkdown(article, note) {
  const plain = !/ style=| class="(?!language)/.test(article.content.map((s) => s.htmlContent).join(""));
  const lines = [
    "---",
    `title: ${quote(article.title)}`,
    `slug: ${article.id}`,
    `type: ${article.type}`,
    `date: ${quote(article.date)}`,
    `description: ${quote(article.description)}`,
    `tags: [${article.tags.map(quote).join(", ")}]`,
    "image:",
    `  name: ${article.image.name}`,
    `  alt: ${quote(article.image.alt)}`,
    ...(plain ? ["style: plain"] : []),
    "---",
  ];
  const sections = article.content.map((section, i) => {
    const body = convertSection(section.htmlContent, plain, (kind, detail) =>
      note(kind, section.title ?? `section ${i + 1} (untitled)`, detail));
    return [section.title && `## ${section.title}`, body].filter(Boolean).join("\n\n");
  });
  return `${lines.join("\n")}\n\n${sections.join("\n\n")}\n`;
}

// ----------------------------------------------------------------- running

const articles = loadLegacy();
const notes = [];
const files = articles.map((article) => {
  const folder = Object.keys(FOLDERS).find((f) => FOLDERS[f] === article.type);
  const file = `content/${folder}/${article.id}.md`;
  const text = toMarkdown(article, (kind, section, detail) => notes.push({ file, kind, section, detail }));
  return { file, text };
});

const read = (file) => {
  const full = path.join(root, file);
  return fs.existsSync(full) ? fs.readFileSync(full, "utf8").replace(/\r\n/g, "\n") : null;
};
const edited = files.filter(({ file, text }) => read(file) !== null && read(file) !== text);
if (edited.length && !force) {
  console.error("These files differ from the migration output, so nothing was written:");
  for (const { file } of edited) console.error(`  ${file}`);
  console.error("Run again with --force to overwrite them.");
  process.exit(1);
}
for (const { file, text } of files) {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
}

// Compare what the site will use with the original data, field by field.
const { entries, errors } = loadContent(root);
for (const { file, message } of errors) notes.push({ file, kind: "NOT REPRODUCED", section: "validation", detail: message });
let sectionCount = 0;
for (const article of articles) {
  const file = files[articles.indexOf(article)].file;
  const entry = entries.find((e) => e.id === article.id);
  const differs = (section, detail) => notes.push({ file, kind: "NOT REPRODUCED", section, detail });
  if (!entry) {
    differs("entry", "missing from the generated data");
    continue;
  }
  for (const key of ["title", "description", "date", "type"]) if (entry[key] !== article[key]) differs(key, article[key]);
  for (const key of ["tags", "image"]) {
    const flat = (v) => JSON.stringify(Object.entries(v).sort());
    if (flat(entry[key]) !== flat(article[key])) differs(key, JSON.stringify(article[key]));
  }
  if (entry.content.length !== article.content.length) differs("sections", `${article.content.length} became ${entry.content.length}`);
  article.content.forEach((section, i) => {
    sectionCount++;
    const now = entry.content[i] ?? { htmlContent: "" };
    if (now.title !== section.title) differs(`section ${i + 1} title`, section.title);
    if (section.id && now.id !== section.id) differs(`section ${i + 1} id`, section.id);
    if (normalize(now.htmlContent) !== normalize(section.htmlContent)) differs(section.title ?? `section ${i + 1}`, "body");
  });
}

const failed = notes.filter((n) => n.kind === "NOT REPRODUCED");
const removed = notes.filter((n) => n.kind.endsWith("removed"));
const kept = notes.filter((n) => !failed.includes(n) && !removed.includes(n));
const fence = (s) => "```html\n" + s + "\n```";
const report = [
  "# Migration report",
  "",
  "Written by `npm run content:migrate`. Styling is not compared here.",
  "",
  `- Entries: ${articles.length}`,
  `- Sections: ${sectionCount}`,
  `- Parts kept as HTML: ${kept.length}`,
  `- Removed (no visible effect): ${removed.length}`,
  `- Not reproduced: ${failed.length}`,
  "",
  "## Kept as HTML",
  "",
  ...kept.map((n) => `**${n.file}**, "${n.section}" (${n.kind})\n\n${fence(n.detail)}\n`),
  "## Removed",
  "",
  ...removed.map((n) => `- **${n.file}**, "${n.section}": ${n.kind} after "${n.detail}"`),
  "",
  "## Not reproduced",
  "",
  ...(failed.length ? failed.map((n) => `**${n.file}**, "${n.section}"\n\n${fence(String(n.detail))}\n`) : ["Nothing."]),
];
fs.writeFileSync(path.join(root, "content", "MIGRATION_REPORT.md"), report.join("\n").trimEnd() + "\n");
console.log(`Migrated ${articles.length} entries (${sectionCount} sections). Kept as HTML: ${kept.length}. Not reproduced: ${failed.length}.`);
console.log("Details: content/MIGRATION_REPORT.md");
if (failed.length) process.exit(1);
