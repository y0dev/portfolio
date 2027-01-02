import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { createEntry, editEntry } from "../../scripts/content/edit.mjs";
import { readEntries } from "../src/entries.ts";
import { setup } from "./helpers.mjs";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const FROM_PAGE = { "Sec-Fetch-Site": "same-origin" };

let fakes, call, token, repo;
before(async () => {
  ({ fakes, call } = await setup());
  repo = fakes.repo;
  token = await fakes.signIn();
  // Not a real entry: those can be deleted
  repo.push("master", { [NOTE_FILE]: newNote(NOTE.name) });
  console.warn = console.error = () => {};
});
after(() => fakes.close());
beforeEach(() => {
  fakes.hooks.before = undefined;
  for (const ref of refs().filter((ref) => ref !== "refs/heads/master")) repo.git("update-ref", "-d", ref);
});

const refs = () => repo.git("for-each-ref", "--format=%(refname)").split("\n");
const show = (ref, file) => repo.raw(["cat-file", "blob", `${ref}:${file}`]).toString("utf8");
const open = async (folder, name) => (await call(`/api/entry?folder=${folder}&name=${name}`, { token })).json();
const post = (path, body, options = {}) => call(path, { token, method: "POST", headers: FROM_PAGE, body, ...options });

async function save(draft, options) {
  const response = await post("/api/draft", JSON.stringify({ head: null, baseOid: null, images: [], ...draft }), options);
  return { status: response.status, ...(await response.json()) };
}
const newNote = (name, overrides = {}) =>
  createEntry(
    {
      title: "New", slug: name, type: "note", date: "2026-12-31", description: "About", tags: ["Test"],
      image: { name: "images/icons/docker.png", alt: "Docker" }, ...overrides,
    },
    "## Hi\n\nText",
  );
const upload = async () => (await (await post("/api/image", PNG)).json()).sha;

const NOTE = { folder: "notes", name: "sample-note" };
const NOTE_FILE = "content/notes/sample-note.md";
const NOTE_REF = "refs/heads/content/notes/sample-note";

test("saves an edit to its own branch and leaves master alone", async () => {
  const master = repo.git("rev-parse", "master");
  const { base, draft } = await open(NOTE.folder, NOTE.name);
  assert.equal(draft, null);
  const text = editEntry(base.file.text, { title: "Ünïcode 🎉" });
  const first = await save({ ...NOTE, text, baseOid: base.file.oid });
  assert.equal(first.outcome, "saved");
  assert.deepEqual(refs(), [NOTE_REF, "refs/heads/master"]);
  assert.equal(repo.git("rev-parse", "master"), master);
  assert.equal(show(NOTE_REF, NOTE_FILE), text);
  assert.equal(repo.git("diff", "--name-only", "master", NOTE_REF), NOTE_FILE);

  const second = await save({ ...NOTE, text: `${text}\nMore\n`, baseOid: base.file.oid, head: first.state.draft.head });
  assert.equal(second.outcome, "saved");
  assert.equal(repo.git("rev-list", "--count", `master..${NOTE_REF}`), "2");
  const { drafts } = await (await call("/api/content", { token })).json();
  assert.deepEqual(drafts, ["notes/sample-note"]);
});

test("lists drafts with their own title, date and tags", async () => {
  const { base } = await open(NOTE.folder, NOTE.name);
  await save({ ...NOTE, text: editEntry(base.file.text, { title: "Changed title", tags: ["Changed"] }), baseOid: base.file.oid });
  await save({ folder: "notes", name: "brand-new", text: newNote("brand-new", { title: "Covenants: part 1", tags: ["Theology"] }) });
  // A branch without the file it is named after
  repo.git("update-ref", "refs/heads/content/notes/no-file", NOTE_REF);

  const content = await (await call("/api/content", { token })).json();
  assert.deepEqual(content.draftFiles.map((file) => file.name).sort(), ["brand-new", "sample-note"]);
  const row = (name) => readEntries(content).find((entry) => entry.name === name);
  assert.deepEqual([row("brand-new").title, row("brand-new").tags, row("brand-new").published], ["Covenants: part 1", ["Theology"], false]);
  assert.deepEqual([row(NOTE.name).title, row(NOTE.name).tags, row(NOTE.name).published], ["Changed title", ["Changed"], true]);
  assert.equal(row("no-file").title, "no-file");
  assert.equal(readEntries(content)[0].published, false);
});

test("opens an entry that isn't on GitHub yet", async () => {
  const response = await call("/api/entry?folder=articles&name=brand-new", { token });
  assert.equal(response.status, 200);
  const { base, draft, review, build } = await response.json();
  assert.deepEqual([base.file, draft, review, build], [null, null, null, null]);
});

test("other query errors are still reported, in a form that Cloudflare passes on", async () => {
  const errors = [{ type: "FORBIDDEN", path: ["repository", "base"], message: "secret detail" }];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const reply = await original(url, init);
    return String(url).endsWith("/graphql") ? Response.json({ ...(await reply.json()), errors }) : reply;
  };
  try {
    const response = await call("/api/entry?folder=notes&name=sample-note", { token });
    assert.equal(response.status, 500);
    assert.ok(!(await response.text()).includes("secret detail"));
  } finally {
    globalThis.fetch = original;
  }
});

test("saving without edits commits nothing", async () => {
  const { base } = await open(NOTE.folder, NOTE.name);
  const result = await save({ ...NOTE, text: base.file.text, baseOid: base.file.oid });
  assert.equal(result.outcome, "unchanged");
  assert.deepEqual(refs(), ["refs/heads/master"]);
  assert.ok(!fakes.requests.some((r) => r.method !== "GET" && /\/git\//.test(r.path)));
});

test("saves a new entry with an image in one commit", async () => {
  const path = "images/notes/brand-new/photo.png";
  const text = newNote("brand-new");
  const result = await save({ folder: "notes", name: "brand-new", text, images: [{ path, sha: await upload() }] });
  assert.equal(result.outcome, "saved");
  assert.deepEqual(result.state.draft.images.map((image) => image.path), [path]);
  const ref = "refs/heads/content/notes/brand-new";
  assert.equal(repo.git("rev-list", "--count", `master..${ref}`), "1");
  assert.deepEqual(repo.raw(["cat-file", "blob", `${ref}:public/assets/${path}`]), PNG);

  const image = await call(`/api/image?folder=notes&name=brand-new&path=${path}`, { token });
  assert.equal(image.headers.get("Content-Type"), "image/png");
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), PNG);
  assert.equal((await call(`/api/image?folder=notes&name=brand-new&path=images/none.png`, { token })).status, 404);

  const again = await save({
    folder: "notes", name: "brand-new", text: `${text}x\n`, head: result.state.draft.head, images: [{ path, sha: await upload() }],
  });
  assert.equal(again.status, 409);
  assert.match(again.error, /already is an image/);
});

test("doesn't overwrite a published file that changed since it was opened", async () => {
  const { base } = await open(NOTE.folder, NOTE.name);
  const theirs = `${base.file.text}\nFrom GitHub\n`;
  repo.push("master", { [NOTE_FILE]: theirs });
  const text = `${base.file.text}\nMine\n`;
  const result = await save({ ...NOTE, text, baseOid: base.file.oid });
  assert.deepEqual([result.status, result.outcome, result.reason], [409, "conflict", "published"]);
  assert.equal(result.state.base.file.text, theirs);
  assert.deepEqual(refs(), ["refs/heads/master"]);
});

test("doesn't replace a published entry with a new one of the same name", async () => {
  const result = await save({ ...NOTE, text: newNote(NOTE.name) });
  assert.deepEqual([result.status, result.reason], [409, "published"]);
});

test("doesn't overwrite a draft that changed elsewhere", async () => {
  const { base } = await open(NOTE.folder, NOTE.name);
  const first = await save({ ...NOTE, text: `${base.file.text}1\n`, baseOid: base.file.oid });
  const theirs = `${base.file.text}theirs\n`;
  const head = repo.push("content/notes/sample-note", { [NOTE_FILE]: theirs });
  const mine = { ...NOTE, text: `${base.file.text}2\n`, baseOid: base.file.oid };
  for (const seen of [first.state.draft.head, null]) {
    const result = await save({ ...mine, head: seen });
    assert.deepEqual([result.status, result.reason, result.state.draft.file.text], [409, "draft", theirs]);
  }
  assert.equal(repo.git("rev-parse", NOTE_REF), head);
  assert.equal((await save({ ...mine, head })).outcome, "saved");
});

test("doesn't overwrite a change made during the save", async () => {
  const { base } = await open(NOTE.folder, NOTE.name);
  const mine = { ...NOTE, text: `${base.file.text}mine\n`, baseOid: base.file.oid };
  const theirs = `${base.file.text}theirs\n`;

  // While the branch is being created
  fakes.hooks.before = (method, path) => {
    if (!path.endsWith("/git/refs")) return;
    fakes.hooks.before = undefined;
    repo.git("update-ref", NOTE_REF, "master");
    repo.push("content/notes/sample-note", { [NOTE_FILE]: theirs });
  };
  let result = await save(mine);
  assert.deepEqual([result.status, result.reason], [409, "draft"]);
  assert.equal(show(NOTE_REF, NOTE_FILE), theirs);

  // While an existing one is being updated
  fakes.hooks.before = (method) => {
    if (method !== "PATCH") return;
    fakes.hooks.before = undefined;
    repo.push("content/notes/sample-note", { [NOTE_FILE]: `${theirs}again\n` });
  };
  result = await save({ ...mine, head: result.state.draft.head });
  assert.deepEqual([result.status, result.reason], [409, "draft"]);
  assert.equal(show(NOTE_REF, NOTE_FILE), `${theirs}again\n`);
});

test("an uploaded icon goes to the other icons, but never replaces one", async () => {
  const { base } = await open(NOTE.folder, NOTE.name);
  const draft = { ...NOTE, text: `${base.file.text}icon\n`, baseOid: base.file.oid };
  const sha = await upload();
  const taken = await save({ ...draft, images: [{ path: "images/icons/docker.png", sha }] });
  assert.deepEqual([taken.status, taken.error], [409, "There already is an image called images/icons/docker.png"]);
  assert.equal((await save({ ...draft, images: [{ path: "images/icons/brand-new.png", sha }] })).outcome, "saved");
  assert.deepEqual(repo.git("diff", "--name-only", "master", NOTE_REF).split("\n"), [NOTE_FILE, "public/assets/images/icons/brand-new.png"]);
});

test("a draft catches up when the published file changed after it began", async () => {
  const { base } = await open(NOTE.folder, NOTE.name);
  const path = "images/notes/sample-note/a.png";
  const start = { ...NOTE, text: `${base.file.text}draft\n`, baseOid: base.file.oid };
  const first = await save({ ...start, images: [{ path, sha: await upload() }] });
  repo.push("master", { [NOTE_FILE]: `${base.file.text}published\n`, "public/other.txt": "other" });

  const now = await open(NOTE.folder, NOTE.name);
  assert.equal(now.draft.baseOid, base.file.oid);
  assert.notEqual(now.base.file.oid, base.file.oid);
  const { head } = first.state.draft;
  assert.equal((await save({ ...start, head })).reason, "published");

  const merged = `${base.file.text}published\ndraft\n`;
  const result = await save({ ...NOTE, text: merged, head, baseOid: now.base.file.oid });
  assert.equal(result.outcome, "saved");
  assert.equal(result.state.draft.baseOid, now.base.file.oid);
  assert.equal(show(NOTE_REF, "public/other.txt"), "other");
  assert.deepEqual(repo.git("diff", "--name-only", "master", NOTE_REF).split("\n"), [NOTE_FILE, `public/assets/${path}`]);
  // Merging it on GitHub now has nothing to resolve
  assert.equal(repo.git("merge-base", "master", NOTE_REF), repo.git("rev-parse", "master"));
});

test("other changes on master don't count as a conflict", async () => {
  const { base } = await open(NOTE.folder, NOTE.name);
  const first = await save({ ...NOTE, text: `${base.file.text}1\n`, baseOid: base.file.oid });
  repo.push("master", { "public/unrelated.txt": "x" });
  const result = await save({ ...NOTE, text: `${base.file.text}2\n`, baseOid: base.file.oid, head: first.state.draft.head });
  assert.equal(result.outcome, "saved");
});

test("saving an older draft brings it up to date with the site, and keeps its images", async () => {
  const id = { folder: "notes", name: "older-draft" };
  const ref = "refs/heads/content/notes/older-draft";
  const image = { path: "images/notes/older-draft/a.png", sha: await upload() };
  const text = `${newNote(id.name)}\n![A](/assets/${image.path})\n`;
  const first = await save({ ...id, text, images: [image] });
  const master = repo.push("master", { "public/assets/images/icons/brand-new.png": PNG });

  // Opening it changes nothing, and neither does saving without edits
  assert.equal((await save({ ...id, text, head: first.state.draft.head })).outcome, "unchanged");
  const second = await save({ ...id, text: `${text}\nMore\n`, head: first.state.draft.head });
  assert.equal(second.outcome, "saved");
  assert.equal(repo.git("merge-base", "master", ref), master);
  assert.equal(repo.git("diff", "--name-only", "master", ref), `content/notes/older-draft.md\npublic/assets/${image.path}`);
  assert.deepEqual(second.state.draft.images, [image]);
  assert.ok(repo.attempt("merge-base", "--is-ancestor", first.state.draft.head, ref) !== null);

  const third = await save({ ...id, text: `${text}\nEven more\n`, head: second.state.draft.head });
  assert.equal(repo.git("rev-list", "--count", "--parents", "--min-parents=2", `${second.state.draft.head}..${third.state.draft.head}`), "0");
});

test("an older draft isn't renewed when that could overwrite something", async () => {
  const id = { folder: "notes", name: "older-draft" };
  const ref = "refs/heads/content/notes/older-draft";
  const text = newNote(id.name);
  // Someone also changed another file on its branch
  await save({ ...id, text });
  const head = repo.push("content/notes/older-draft", { "README.md": "Changed on the branch" });
  repo.push("master", { "public/assets/images/icons/other.png": PNG });
  assert.equal((await save({ ...id, text: `${text}\nMore\n`, head })).outcome, "saved");
  assert.equal(show(ref, "README.md"), "Changed on the branch");
  repo.git("update-ref", "-d", ref);

  // The site got an icon with the same name
  const icon = { path: "images/icons/same-name.png", sha: await upload() };
  const first = await save({ ...id, text, images: [icon] });
  const master = repo.push("master", { [`public/assets/${icon.path}`]: "another picture" });
  assert.equal((await save({ ...id, text: `${text}\nMore\n`, head: first.state.draft.head })).outcome, "saved");
  assert.notEqual(repo.git("merge-base", "master", ref), master);
});

test("a merged branch no longer counts as a draft and can be used again", async () => {
  const { base } = await open(NOTE.folder, NOTE.name);
  await save({ ...NOTE, text: `${base.file.text}1\n`, baseOid: base.file.oid });
  repo.git("update-ref", "refs/heads/master", NOTE_REF);
  assert.deepEqual((await (await call("/api/content", { token })).json()).drafts, []);
  const now = await open(NOTE.folder, NOTE.name);
  assert.equal(now.draft, null);
  const result = await save({ ...NOTE, text: `${now.base.file.text}2\n`, baseOid: now.base.file.oid });
  assert.equal(result.outcome, "saved");
});

test("unfinished drafts can be saved", async () => {
  const text = newNote("unfinished", { image: { name: "", alt: "" }, tags: [], title: "" });
  assert.equal((await save({ folder: "notes", name: "unfinished", text })).outcome, "saved");
});

test("rejects bad input before it reaches GitHub", async () => {
  const sha = "a".repeat(40);
  const good = { folder: "notes", name: "sample", text: newNote("sample") };
  const image = (path, id = sha) => ({ ...good, images: [{ path, sha: id }] });
  const bad = {
    folder: { ...good, folder: "../src" },
    prototype: { ...good, folder: "constructor" },
    traversal: { ...good, name: "../../src/app/page" },
    "encoded traversal": { ...good, name: "..%2f..%2fx" },
    "branch trick": { ...good, name: "x.lock" },
    "long name": { ...good, name: "a".repeat(101) },
    "name mismatch": { ...good, name: "other" },
    "type mismatch": { ...good, folder: "articles" },
    "no frontmatter": { ...good, text: "hello" },
    "not text": { ...good, text: 5 },
    "null byte": { ...good, text: `${good.text}\0` },
    head: { ...good, head: "master" },
    base: { ...good, baseOid: "../x" },
    "missing versions": { ...good, head: undefined, baseOid: undefined },
    "image outside": image("../../.github/workflows/x.png"),
    "image of another entry": image("images/notes/other/x.png"),
    "image in a subfolder": image("images/notes/sample/../x.png"),
    "image in a folder of icons": image("images/icons/theology/x.png"),
    "image next to the icons": image("images/icons/../x.png"),
    svg: image("images/notes/sample/x.svg"),
    "double extension": image("images/notes/sample/x.html.png"),
    "image id": image("images/notes/sample/x.png", "HEAD"),
    "same image twice": { ...good, images: [1, 2].map(() => ({ path: "images/notes/sample/x.png", sha })) },
    "too many images": { ...good, images: Array.from({ length: 11 }, (_, i) => ({ path: `images/notes/sample/${i}.png`, sha })) },
  };
  for (const [label, draft] of Object.entries(bad)) {
    const result = await save(draft);
    assert.equal(result.status, 400, label);
    assert.deepEqual(fakes.requests, [], label);
  }
  assert.equal((await post("/api/draft", "{")).status, 400);
  assert.equal((await post("/api/draft", "null")).status, 400);
  assert.equal((await save({ ...good, text: "x".repeat(300_001) })).status, 413);
  for (const query of ["folder=../x&name=a", "folder=notes&name=../a", "folder=notes", "name=a"]) {
    assert.equal((await call(`/api/entry?${query}`, { token })).status, 400, query);
  }
  for (const path of ["../../package.json", "images/../../x.png", "images/.hidden.png", "images/x.svg", "/etc/x.png", ""]) {
    const response = await call(`/api/image?folder=notes&name=a&path=${encodeURIComponent(path)}`, { token });
    assert.equal(response.status, 400, path);
  }
  assert.deepEqual(refs(), ["refs/heads/master"]);
});

test("accepts images by their contents, not their name", async () => {
  const padded = (start) => Buffer.concat([Buffer.from(start, "latin1"), Buffer.alloc(32)]);
  const types = { png: PNG, jpg: padded("\xff\xd8\xff\xe0"), gif: padded("GIF89a"), webp: padded("RIFF\0\0\0\0WEBP") };
  for (const [type, body] of Object.entries(types)) {
    const response = await post("/api/image", body);
    assert.equal(response.status, 200, type);
    const result = await response.json();
    assert.equal(result.type, type);
    assert.deepEqual(repo.raw(["cat-file", "blob", result.sha]), body);
  }
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
  for (const body of [svg, "<!doctype html><p>GIF89a</p>", "", PNG.subarray(0, 10)]) {
    const response = await post("/api/image", body, { headers: { ...FROM_PAGE, "Content-Type": "image/png" } });
    assert.equal(response.status, 415);
    assert.deepEqual(fakes.requests, []);
  }
});

test("limits image size, even without a length header", async () => {
  const large = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]);
  assert.equal((await post("/api/image", large)).status, 413);
  assert.equal((await post("/api/image", large, { headers: { ...FROM_PAGE, "Content-Length": "10" } })).status, 413);
  assert.deepEqual(fakes.requests, []);
});

test("refuses writes that other sites start", async () => {
  const body = JSON.stringify({ folder: "notes", name: "sample", text: newNote("sample"), head: null, baseOid: null });
  for (const site of ["cross-site", "same-site", "none", undefined]) {
    for (const path of ["/api/draft", "/api/image"]) {
      const response = await post(path, body, { headers: site ? { "Sec-Fetch-Site": site } : {} });
      assert.equal(response.status, 403, `${site} ${path}`);
      assert.deepEqual(fakes.requests, []);
    }
  }
});

test("limits how often one account can write", async () => {
  const keys = [];
  const vars = { WRITE_LIMIT: { limit: async ({ key }) => (keys.push(key), { success: false }) } };
  for (const path of ["/api/draft", "/api/image"]) {
    assert.equal((await post(path, "{}", { vars })).status, 429);
    assert.deepEqual(fakes.requests, []);
  }
  assert.deepEqual(keys, ["me@example.com", "me@example.com"]);
});
