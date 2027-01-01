import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { install } from "../nas/update.mjs";
import { watchVersion } from "../server/update.ts";

function folder(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dashboard-update-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}
const built = { "dist/index.html": "new", "dist/preview.html": "new", "dist/assets/b.js": "new", "dist-server/main.mjs": "new" };

test("an update replaces the old files and names the version", (t) => {
  const to = folder(t, { "dist/index.html": "old", "dist/assets/a.js": "old", "version.txt": "1\n" });
  install(folder(t, built), to, "2");
  for (const name of Object.keys(built)) assert.equal(fs.readFileSync(path.join(to, name), "utf8"), "new");
  assert.equal(fs.existsSync(path.join(to, "dist/assets/a.js")), false);
  assert.equal(fs.readFileSync(path.join(to, "version.txt"), "utf8"), "2\n");
});

test("an update leaves folders alone that hold something else", (t) => {
  const to = folder(t, { "github-key.pem": "mine", "dist/index.html": "mine" });
  assert.throws(() => install(folder(t, built), to, "2"), /other files \(github-key\.pem\)/);
  assert.equal(fs.readFileSync(path.join(to, "dist/index.html"), "utf8"), "mine");
});

test("an incomplete build is not installed", (t) => {
  const to = folder(t, { "dist/index.html": "old" });
  assert.throws(() => install(folder(t, { "dist/index.html": "new" }), to, "2"), /wasn't built/);
  assert.equal(fs.readFileSync(path.join(to, "dist/index.html"), "utf8"), "old");
});

test("the program notices a new version once, and not a missing file", async (t) => {
  const file = path.join(folder(t, { "version.txt": "1\n" }), "version.txt");
  const seen = [];
  assert.equal(watchVersion(file, (version) => seen.push(version), 10), "1");
  fs.rmSync(file);
  await wait(60);
  assert.deepEqual(seen, []);
  fs.writeFileSync(file, "2\n");
  await wait(150);
  fs.writeFileSync(file, "3\n");
  await wait(60);
  assert.deepEqual(seen, ["2"]);
});

test("without a version file nothing is watched", (t) => {
  assert.equal(watchVersion(path.join(folder(t), "version.txt"), () => assert.fail(), 10), null);
});
