import assert from "node:assert/strict";
import { test } from "node:test";
import { contentImages, describeImage } from "../src/images.ts";

const assets = [
  "Resume.pdf", "icons/github.png", "images/logo.png", "images/arrow_left.png", "images/bible-icon.png",
  "images/system-design/rates.png", "images/articles/graph.png", "images/notes/mine/photo.jpg", "images/articles/notes.txt",
];
const texts = [
  '---\ntitle: "A"\nimage:\n  name: images/bible-icon.png\n  alt: "x"\n---\n\nText',
  "---\ntitle: B\n---\n\n![Rates](/assets/images/system-design/rates.png)",
  "---\nnot: [readable\n---\n",
];

test("offers images of articles and notes, not the site's own", () => {
  const stored = ["images/system-design/rates.png", "images/articles/graph.png", "images/notes/mine/photo.jpg"];
  assert.deepEqual(contentImages(assets, texts, "body"), stored);
  assert.deepEqual(contentImages(assets, texts, "cover"), ["images/bible-icon.png", ...stored]);
});

test("describes an image by its name", () => {
  assert.equal(describeImage("images/bible-icon.png"), "Bible icon");
  assert.equal(describeImage("images/articles/dfs_graph-traversal.png"), "Dfs graph traversal");
});
