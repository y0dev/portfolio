import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { FOLDERS, validateEntry } from "./core.mjs";
import { changeSlug, changeType, createEntry, editEntry, openEntry } from "./edit.mjs";

const root = new URL("../../", import.meta.url);
const files = Object.keys(FOLDERS).flatMap((folder) =>
  fs.readdirSync(new URL(`content/${folder}/`, root)).map((name) => ({
    folder,
    filename: name.slice(0, -3),
    source: fs.readFileSync(new URL(`content/${folder}/${name}`, root), "utf8"),
  })),
);

const SAMPLE = `---
# keep this comment
title: 'Old title'   # and this one
slug: sample
type: note
date: 2026-01-31
description: >-
  Folded
  text
tags:
  - Docker
  - "C#"
image: { name: images/a.png, alt: a }
---


## Heading

Text\x20\x20
more
`;

/** Lines that differ, as [removed, added]. */
function changedLines(before, after) {
  const a = before.split("\n");
  const b = after.split("\n");
  return [a.filter((line) => !b.includes(line)), b.filter((line) => !a.includes(line))];
}

test("changing the type of any existing file changes only that line, and back again nothing", () => {
  for (const { folder, filename, source } of files) {
    const [other, type] = Object.entries(FOLDERS).find(([name]) => name !== folder);
    const changed = changeType(source, type);
    const [removed, added] = changedLines(source, changed);
    assert.deepEqual([removed.length, added.map((line) => line.trim())], [1, [`type: ${type}`]], filename);
    assert.deepEqual(validateEntry(changed, { folder: other, filename, assetExists: () => true }).errors, [], filename);
    assert.equal(changeType(changed, FOLDERS[folder]), source, filename);
  }
  assert.throws(() => changeType(SAMPLE, "page"), /unknown type/);
});

test("changing the address changes only that line", () => {
  assert.deepEqual(changedLines(SAMPLE, changeSlug(SAMPLE, "new-name")), [["slug: sample"], ["slug: new-name"]]);
  // Would be read as a number without quotes
  assert.equal(openEntry(changeSlug(SAMPLE, "2027")).data.slug, "2027");
  for (const bad of ["", "../x", "Upper", "a b", "a\nb: c"]) assert.throws(() => changeSlug(SAMPLE, bad), /can't be used/);
});

test("saving any existing file without edits returns it unchanged", () => {
  assert.ok(files.length > 0);
  for (const { filename, source } of files) {
    const { data, body } = openEntry(source);
    const { slug, type, ...fields } = data;
    assert.equal(editEntry(source, { ...fields, body }), source, filename);
    assert.equal(editEntry(source, {}), source, filename);
  }
});

test("editing one field of any existing file changes only that line", () => {
  for (const { folder, filename, source } of files) {
    const result = editEntry(source, { title: 'New: "title" # 1' });
    assert.deepEqual(changedLines(source, result)[1], ['title: "New: \\"title\\" # 1"'], filename);
    const checked = validateEntry(result, { folder, filename, assetExists: () => true });
    assert.deepEqual(checked.errors, [], filename);
    assert.equal(checked.data.title, 'New: "title" # 1');
  }
});

test("editing the body of any existing file leaves the frontmatter alone", () => {
  for (const { filename, source } of files) {
    const { body } = openEntry(source);
    assert.equal(editEntry(source, { body: `${body}\nAdded\n` }), `${source}\nAdded\n`, filename);
  }
});

test("keeps comments, quoting and layout around a change", () => {
  assert.equal(editEntry(SAMPLE, { title: "New" }), SAMPLE.replace("'Old title'", '"New"'));
  assert.equal(editEntry(SAMPLE, { date: "2026-02-01" }), SAMPLE.replace("2026-01-31", '"2026-02-01"'));
  assert.equal(editEntry(SAMPLE, { description: "New" }), SAMPLE.replace(">-\n  Folded\n  text", '"New"'));
  assert.equal(
    editEntry(SAMPLE, { image: { name: "images/b.png", alt: "a" } }),
    SAMPLE.replace("images/a.png", '"images/b.png"'),
  );
  assert.deepEqual(openEntry(editEntry(SAMPLE, { tags: ["Git", "C#"] })).data.tags, ["Git", "C#"]);
});

test("adds and removes the style", () => {
  const plain = editEntry(SAMPLE, { style: "plain" });
  assert.equal(openEntry(plain).data.style, "plain");
  assert.equal(editEntry(plain, { style: null }), SAMPLE);
  const first = SAMPLE.replace("title:", "style: plain\ntitle:");
  assert.equal(editEntry(first, { style: null }), SAMPLE);
});

test("keeps Windows line endings and a byte order mark", () => {
  const windows = "\uFEFF" + SAMPLE.replace(/\n/g, "\r\n");
  const { data, body } = openEntry(windows);
  const { slug, type, ...fields } = data;
  assert.equal(editEntry(windows, { ...fields, body }), windows);
  assert.equal(
    editEntry(windows, { title: "New", style: "plain", body: "One\nTwo" }),
    "\uFEFF" + editEntry(SAMPLE, { title: "New", style: "plain", body: "One\nTwo" }).replace(/\n/g, "\r\n"),
  );
});

test("text can't break out of its field", () => {
  const nasty = 'a"\n---\nslug: other\n# \\ \u2028 é 🎉';
  const result = editEntry(SAMPLE, { title: nasty, tags: [nasty], description: nasty });
  const { data, body } = openEntry(result);
  assert.deepEqual([data.title, data.tags[0], data.description, data.slug], [nasty, nasty, nasty, "sample"]);
  assert.equal(body, openEntry(SAMPLE).body);
});

test("a body that looks like frontmatter stays in the body", () => {
  const body = "---\ntitle: x\n---\n";
  assert.equal(openEntry(editEntry(SAMPLE, { body })).body, body);
});

test("refuses changes it can't make safely", () => {
  assert.throws(() => editEntry(SAMPLE, { slug: "other" }), /"slug" can't be changed/);
  assert.throws(() => editEntry(SAMPLE, { type: "article" }), /"type" can't be changed/);
  assert.throws(() => editEntry(SAMPLE, { title: null }), /can't be removed/);
  assert.throws(() => editEntry("no frontmatter", { title: "x" }), /missing frontmatter/);
  const anchored = SAMPLE.replace("'Old title'", "&t Old").replace("alt: a }", "alt: *t }");
  assert.throws(() => editEntry(anchored, { title: "New" }), /can't be edited safely/);
});

test("an emptied body is left for validation to reject", () => {
  const result = editEntry(SAMPLE, { body: " \n" });
  const { errors } = validateEntry(result, { folder: "notes", filename: "sample", assetExists: () => true });
  assert.deepEqual(errors, ["the file has no content below the frontmatter"]);
});

test("new entries pass validation and can be edited", () => {
  const fields = {
    title: "It's: new",
    slug: "2026",
    type: "article",
    date: "2026-12-31",
    description: "About",
    tags: ["C#", "a, b"],
    image: { name: "images/a.png", alt: "A" },
  };
  const source = createEntry(fields, "\n## Hi\r\n\r\nText");
  const { data, body, errors } = validateEntry(source, {
    folder: "articles",
    filename: "2026",
    assetExists: (name) => name === "images/a.png",
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(data, fields);
  assert.equal(body, "\n## Hi\n\nText\n");
  assert.equal(editEntry(source, {}), source);
  assert.throws(() => createEntry({ ...fields, type: "page" }, "x"), /unknown type/);
});

test("the shared rules don't depend on Node", () => {
  for (const name of ["core.mjs", "edit.mjs"]) {
    const source = fs.readFileSync(new URL(name, import.meta.url), "utf8");
    assert.doesNotMatch(source, /from "node:|require\(|process\.|\bBuffer\b/, name);
  }
});
