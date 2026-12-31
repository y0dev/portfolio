import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

const read = (path) => JSON.parse(fs.readFileSync(new URL(path, import.meta.url), "utf8"));

test("shares the site's versions of everything that affects the preview", () => {
  const site = read("../../package-lock.json").packages;
  const dashboard = read("../package-lock.json").packages;
  for (const name of ["react", "react-dom", "marked", "cheerio", "yaml", "tailwindcss"]) {
    const key = `node_modules/${name}`;
    assert.equal(dashboard[key].version, site[key].version, name);
  }
});
