import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { formatYouTube, parseYouTube } from "./core.mjs";
import { loadContent, parseDate, renderSections } from "./lib.mjs";

const temp = [];
after(() => temp.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

const FIELDS = {
  title: '"A title"',
  slug: "sample",
  type: "note",
  date: '"2026-01-31"',
  description: '"About it"',
  tags: '["Docker"]',
  image: "{ name: images/a.png, alt: a }",
};

function markdown(overrides = {}, body = "## Heading\n\nText") {
  const lines = Object.entries({ ...FIELDS, ...overrides })
    .filter(([, value]) => value !== null)
    .map(([key, value]) => `${key}: ${value}`);
  return `---\n${lines.join("\n")}\n---\n\n${body}\n`;
}

function project(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "content-test-"));
  temp.push(root);
  for (const dir of ["content/articles", "content/notes", "public/assets/images"])
    fs.mkdirSync(path.join(root, dir), { recursive: true });
  fs.writeFileSync(path.join(root, "public/assets/images/a.png"), "");
  for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(root, "content", file), text);
  return root;
}

const problems = (files) => loadContent(project(files)).errors.map((e) => `${e.file}: ${e.message}`);

test("valid content loads, newest first", () => {
  const root = project({
    "notes/sample.md": markdown(),
    "notes/newer_one.md": markdown({ slug: "newer_one", date: '"February 1, 2026"' }),
    "articles/windows.md": "\uFEFF" + markdown({ slug: "windows", type: "article", date: '"2020-01-01"' }).replace(/\n/g, "\r\n"),
  });
  const { entries, errors } = loadContent(root);
  assert.deepEqual(errors, []);
  assert.deepEqual(entries.map((e) => e.id), ["newer_one", "sample", "windows"]);
  assert.equal(entries[0].date, "February 1, 2026");
});

const INVALID = [
  ["no frontmatter", "# Hello", /must start with a --- block/],
  ["broken YAML", '---\ntitle: "open\n---\ntext', /invalid frontmatter/],
  ...Object.keys(FIELDS).map((key) => [`missing ${key}`, markdown({ [key]: null }), new RegExp(`missing required field "${key}"`)]),
  ["unknown field", markdown({ tag: "x" }), /unknown field "tag"/],
  ["empty title", markdown({ title: '""' }), /"title" must be non-empty/],
  ["impossible date", markdown({ date: '"2026-02-30"' }), /not a valid date/],
  ["other date format", markdown({ date: '"01\/31\/2026"' }), /not a valid date/],
  ["tags as text", markdown({ tags: "Docker" }), /"tags" must be a list/],
  ["missing image file", markdown({ image: "{ name: images/b.png, alt: b }" }), /was not found/],
  ["image name in the wrong case", markdown({ image: "{ name: images/A.png, alt: a }" }), /was not found/],
  ["wrong type for folder", markdown({ type: "article" }), /does not match the folder/],
  ["slug differs from filename", markdown({ slug: "other" }), /does not match the filename "sample.md"/],
  ["unknown style", markdown({ style: "fancy" }), /"style" can only be/],
  ["a video block without a YouTube link", markdown({}, "Text\n\n:::youtube\nhttps://example.com/watch?v=6S4LCPI9wk4\n:::"), /video block .* can't be read/],
  ["a video block that isn't closed", markdown({}, ":::youtube\nhttps://youtu.be/6S4LCPI9wk4\n\nText"), /video block .* can't be read/],
  ["empty body", markdown({}, ""), /no content below/],
];
for (const [name, text, expected] of INVALID) {
  test(`rejects ${name} and names the file`, () => {
    const found = problems({ "notes/sample.md": text });
    assert.ok(found.some((p) => p.startsWith("content/notes/sample.md: ") && expected.test(p)), found.join("\n"));
  });
}

test("rejects slugs that are not URL-safe", () => {
  for (const slug of ["My-Post", "a b", "a--b", "-a", "caf\u00e9"]) {
    const found = problems({ [`notes/${slug}.md`]: markdown({ slug: JSON.stringify(slug) }) });
    assert.ok(found.some((p) => /not URL-safe/.test(p)), slug);
  }
});

test("rejects the same slug in both folders", () => {
  const found = problems({ "articles/sample.md": markdown({ type: "article" }), "notes/sample.md": markdown() });
  assert.deepEqual(found, ['content/notes/sample.md: duplicate slug "sample": already used by content/articles/sample.md']);
});

test("rejects stray files", () => {
  assert.match(problems({ "notes/sample.txt": "x" })[0], /only .md files/);
});

test("the command exits with an error and writes nothing", () => {
  const root = project({ "notes/sample.md": markdown({ title: null }) });
  const script = fileURLToPath(new URL("generate.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [script, root], { encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /content\/notes\/sample\.md: missing required field "title"/);
  assert.equal(fs.existsSync(path.join(root, "src")), false);
});

test("dates", () => {
  assert.equal(parseDate("2026-01-31"), parseDate("January 31, 2026"));
  assert.equal(parseDate("May 09, 2025"), parseDate("May 9, 2025"));
  assert.equal(parseDate("February 29, 2026"), null);
});

test("sections split on headings but not inside code", () => {
  const sections = renderSections("Intro\n\n## One & Two\n\n```bash\n## a comment\necho <x>\n```\n\n### One & Two\n\n##### Inner");
  assert.deepEqual(sections.map((s) => [s.id, s.title]), [[undefined, undefined], ["one-two", "One & Two"], ["one-two-2", "One & Two"]]);
  assert.match(sections[1].htmlContent, /## a comment\necho &lt;x&gt;/);
  assert.match(sections[2].htmlContent, /<h5[^>]*id="inner"/);
});

test("plain style leaves the HTML unstyled", () => {
  assert.equal(renderSections("Text", { plain: true })[0].htmlContent, "<p>Text</p>\n");
  assert.match(renderSections("Text")[0].htmlContent, /class=/);
});

test("reads every kind of YouTube link and nothing else", () => {
  const id = "6S4LCPI9wk4";
  for (const link of [
    `https://www.youtube.com/watch?v=${id}&list=PL1`, `https://youtu.be/${id}?si=x`, `youtube.com/watch?v=${id}`,
    `https://m.youtube.com/watch?v=${id}`, `https://www.youtube.com/shorts/${id}`, `https://www.youtube.com/live/${id}`,
    `https://www.youtube-nocookie.com/embed/${id}`,
  ]) assert.deepEqual(parseYouTube(link), { id, start: 0 }, link);
  for (const [time, start] of [["90", 90], ["90s", 90], ["1m30s", 90], ["1h2m3s", 3723], ["x", 0]])
    assert.equal(parseYouTube(`https://youtu.be/${id}?t=${time}`).start, start, time);
  for (const link of [
    "", id, "https://www.youtube.com/@channel", `https://youtube.com.example.com/watch?v=${id}`, `javascript:alert("${id}")`,
    `https://youtu.be/${id}x`, 'https://youtu.be/"onload="a',
  ]) assert.equal(parseYouTube(link), null, link);
});

test("videos show as a player or as a thumbnail that links to YouTube", () => {
  const video = { id: "6S4LCPI9wk4", start: 90 };
  const render = (options) => renderSections(`Before\n\n${formatYouTube(video, options)}\n\nAfter`)[0].htmlContent;
  const player = render({ title: 'A "title"\n<b>' });
  assert.match(player, /<iframe src="https:\/\/www\.youtube-nocookie\.com\/embed\/6S4LCPI9wk4\?start=90" title="A &quot;title&quot; /);
  assert.match(player, /article-video-caption">A "title" &lt;b&gt;</);
  const thumbnail = render({ thumbnail: true });
  assert.doesNotMatch(thumbnail, /iframe|caption/);
  assert.match(thumbnail, /<a href="https:\/\/youtu\.be\/6S4LCPI9wk4\?t=90"[^>]*><img src="https:\/\/i\.ytimg\.com\/vi\/6S4LCPI9wk4\//);
  for (const html of [player, thumbnail]) assert.match(html, /Before[\s\S]*6S4LCPI9wk4[\s\S]*After/);
  assert.deepEqual(problems({ "notes/sample.md": markdown({}, `${formatYouTube(video)}\n\n\`\`\`\n:::youtube\n\`\`\``) }), []);
});

test("carousels and label lines match the editor", () => {
  const [carousel] = renderSections(":::carousel\n![One](/a.png)\n*First*\n![Two](/b.png)\n:::");
  assert.match(carousel.htmlContent, /data-total="2"/);
  assert.match(carousel.htmlContent, /article-image-caption">First</);
  const [labels] = renderSections("**Date:** today\n**Topic:** x");
  assert.equal(labels.htmlContent.match(/<p /g).length, 2);
});
