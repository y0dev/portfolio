// Changes an article or note without touching anything else in the file. Rewriting the
// frontmatter with a YAML writer would reformat every existing file, so this replaces
// only the values that changed. Runs in a browser too: no node: imports.
import YAML from "yaml";
import { FOLDERS, SLUG, parseFile } from "./core.mjs";

// The slug is the filename and the type is the folder, so changing them means moving the file.
const EDITABLE = ["title", "date", "description", "tags", "image", "style"];
const FRONTMATTER = /^(\uFEFF?---\r?\n)([\s\S]*?)(\r?\n---[ \t]*(?:\r?\n|$))/;

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const toLF = (text) => text.replace(/\r\n/g, "\n");
const withoutLeadingBlankLines = (body) => body.replace(/^\n+/, "");
const isMissing = (value) => value === undefined || value === null;

// JSON strings are valid YAML, whatever they contain.
const quote = (value) => JSON.stringify(value);
const quoteList = (values) => `[${values.map(quote).join(", ")}]`;

/** The fields and Markdown to show in an editor. */
export function openEntry(source) {
  const { data, body, errors } = parseFile(source);
  if (errors.length) throw new Error(errors.join("; "));
  return { data, body: withoutLeadingBlankLines(body) };
}

/** Text for a new file. */
export function createEntry({ title, slug, type, date, description, tags, image }, body) {
  if (!Object.values(FOLDERS).includes(type)) throw new Error(`unknown type "${type}"`);
  return `---
title: ${quote(title)}
slug: ${YAML.stringify(slug).trim()}
type: ${type}
date: ${quote(date)}
description: ${quote(description)}
tags: ${quoteList(tags)}
image:
  name: ${quote(image.name)}
  alt: ${quote(image.alt)}
---

${toLF(body).trim()}
`;
}

/**
 * Applies changes to a file and returns its new text. Without real changes the text comes
 * back exactly as it was. The result still has to pass validateEntry before it is saved.
 * @param {string} source
 * @param {object} changes New values for any EDITABLE field, and `body`. `style: null` removes the style.
 */
export function editEntry(source, changes) {
  return applyChanges(source, changes, EDITABLE);
}

/** The text for the same entry in the other folder. The file has to move along with it. */
export function changeType(source, type) {
  if (!Object.values(FOLDERS).includes(type)) throw new Error(`unknown type "${type}"`);
  return applyChanges(source, { type }, ["type"]);
}

/** The text for the same entry at another address. The file has to be renamed along with it. */
export function changeSlug(source, slug) {
  if (!SLUG.test(slug)) throw new Error(`"${slug}" can't be used as an address`);
  return applyChanges(source, { slug }, ["slug"]);
}

function applyChanges(source, { body, ...fields }, editable) {
  for (const key of Object.keys(fields)) {
    if (!editable.includes(key)) throw new Error(`"${key}" can't be changed here`);
    if (isMissing(fields[key]) && key !== "style") throw new Error(`"${key}" can't be removed`);
  }

  const { data, body: currentBody } = openEntry(source);
  const [whole, open, yaml, close] = FRONTMATTER.exec(source);
  const eol = open.endsWith("\r\n") ? "\r\n" : "\n";
  const map = YAML.parseDocument(yaml).contents;
  const expected = { ...data };
  const replacements = []; // [start, end, text] within the frontmatter
  const additions = []; // new lines at its end

  const find = (parent, key) => parent.items.find((pair) => pair.key.value === key);
  const replaceValue = (node, text) => {
    // Block values include their final line break; keep it.
    const [start, end] = node.range;
    replacements.push([start, start + yaml.slice(start, end).trimEnd().length, text]);
  };

  for (const [key, value] of Object.entries(fields)) {
    if (same(value, data[key]) || (isMissing(value) && isMissing(data[key]))) continue;
    const pair = find(map, key);

    if (isMissing(value)) {
      const start = yaml.lastIndexOf("\n", pair.key.range[0]) + 1;
      const next = yaml.indexOf("\n", pair.value.range[0]);
      // Remove the line with one of its line breaks, so no blank line is left behind
      replacements.push(next < 0 ? [Math.max(0, start - eol.length), yaml.length, ""] : [start, next + 1, ""]);
      delete expected[key];
      continue;
    }

    expected[key] = value;
    if (key === "image" && YAML.isMap(pair?.value)) {
      // Name and alt separately, so an unchanged one keeps its formatting
      expected.image = { ...data.image };
      for (const part of ["name", "alt"]) {
        if (value[part] === data.image[part]) continue;
        expected.image[part] = value[part];
        const node = find(pair.value, part)?.value;
        if (!node) throw new Error(`the file has no image ${part} to change: edit it on GitHub`);
        replaceValue(node, quote(value[part]));
      }
    } else {
      const text = Array.isArray(value)
        ? quoteList(value)
        : typeof value === "object"
          ? `{ name: ${quote(value.name)}, alt: ${quote(value.alt)} }`
          : key === "type"
            ? value
            : key === "slug"
              ? YAML.stringify(value).trim()
              : quote(value);
      if (pair?.value?.range) replaceValue(pair.value, text);
      else if (!pair) additions.push(`${key}: ${text}`);
      else throw new Error(`"${key}" is empty in the file: edit it on GitHub`);
    }
  }

  let newYaml = yaml;
  for (const [start, end, text] of replacements.sort((a, b) => b[0] - a[0])) {
    newYaml = newYaml.slice(0, start) + text + newYaml.slice(end);
  }
  newYaml = [newYaml, ...additions].join(eol);

  let rest = source.slice(whole.length);
  let expectedBody = currentBody;
  if (body !== undefined && toLF(body) !== currentBody) {
    expectedBody = toLF(body).trim() ? withoutLeadingBlankLines(toLF(body)).replace(/\n*$/, "\n") : "";
    const blankLines = /^(?:\r?\n)*/.exec(rest)[0];
    rest = blankLines + expectedBody.replace(/\n/g, eol);
  }

  const result = open + newYaml + close + rest;
  // Unusual YAML (anchors, several fields on a line) could be edited wrongly. Never return that.
  const check = parseFile(result);
  const sorted = (object) => Object.entries(object).sort(([a], [b]) => (a < b ? -1 : 1));
  if (
    check.errors.length ||
    !same(sorted(check.data), sorted(expected)) ||
    withoutLeadingBlankLines(check.body) !== expectedBody
  ) {
    throw new Error("this file's formatting can't be edited safely here: edit it on GitHub");
  }
  return result;
}
