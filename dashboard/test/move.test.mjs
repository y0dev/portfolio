import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { createEntry } from "../../scripts/content/edit.mjs";
import { checkEntry, readEntries } from "../src/entries.ts";
import { setup } from "./helpers.mjs";

const FROM_PAGE = { "Sec-Fetch-Site": "same-origin" };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const NAME = "move-me";
const ARTICLE = `content/articles/${NAME}.md`;
const NOTE = `content/notes/${NAME}.md`;
const ref = (folder) => `refs/heads/content/${folder}/${NAME}`;
const entry = (type, body = "## Hi\n\nText") =>
  createEntry(
    { title: "Move me", slug: NAME, type, date: "2026-12-31", description: "About", tags: ["Test"], image: { name: "images/icons/docker.png", alt: "Docker" } },
    body,
  );

let fakes, call, token, repo, reviews, empty, published;
before(async () => {
  ({ fakes, call } = await setup());
  ({ repo, reviews } = fakes);
  token = await fakes.signIn();
  empty = repo.git("rev-parse", "master");
  published = repo.push("master", { [ARTICLE]: entry("article") });
  console.warn = console.error = () => {};
});
after(() => fakes.close());
beforeEach(() => {
  fakes.hooks.before = undefined;
  reviews.pulls.length = 0;
  repo.git("update-ref", "refs/heads/master", published);
  for (const name of repo.git("for-each-ref", "--format=%(refname)", "refs/heads/content/").split("\n").filter(Boolean)) repo.git("update-ref", "-d", name);
});

const exists = (name) => repo.attempt("rev-parse", "--verify", "--quiet", name) !== null;
const oid = (file) => repo.git("rev-parse", `master:${file}`);
const open = async (folder) => (await call(`/api/entry?folder=${folder}&name=${NAME}`, { token })).json();
const list = async () => (await call("/api/content", { token })).json();
const post = async (path, body, options = {}) => {
  const response = await call(path, { token, method: "POST", headers: FROM_PAGE, body: JSON.stringify(body), ...options });
  return { status: response.status, ...(await response.json()) };
};
const save = (folder, draft) => post("/api/draft", { folder, name: NAME, head: null, baseOid: null, images: [], ...draft });
const move = (folder, head, baseOid) => post("/api/move", { folder, name: NAME, head, baseOid });
const publish = (folder, head) => post("/api/publish", { folder, name: NAME, head });
const rows = (content) => readEntries(content).filter((row) => row.name === NAME);

test("changes the type of a draft that was never published, with its images", async () => {
  repo.git("update-ref", "refs/heads/master", empty);
  const path = `images/articles/${NAME}/a.png`;
  const { sha } = await (await call("/api/image", { token, method: "POST", headers: FROM_PAGE, body: PNG })).json();
  const text = entry("article", `## Hi\n\n![A](/assets/${path})`);
  const { head } = (await save("articles", { text, images: [{ path, sha }] })).state.draft;
  await publish("articles", head);

  const result = await move("articles", head, null);
  assert.deepEqual([result.status, result.outcome], [200, "moved"]);
  assert.equal(exists(ref("articles")), false);
  assert.equal(reviews.pulls[0].state, "closed");
  const { draft, base } = await open("notes");
  assert.equal(draft.file.text, text.replace("type: article", "type: note"));
  assert.deepEqual([base.file, draft.moved, draft.images], [null, null, [{ path, sha }]]);
  assert.equal(repo.git("rev-parse", "master"), empty);
  const [row, ...more] = rows(await list());
  assert.deepEqual([row.folder, row.moved, more.length], ["notes", false, 0]);
  assert.equal((await publish("notes", draft.head)).outcome, "open");
});

for (const squash of [false, true]) {
  test(`moves a published entry once its pull request is ${squash ? "squashed" : "merged"}`, async () => {
    assert.equal((await move("articles", null, oid(ARTICLE))).outcome, "moved");
    assert.equal(repo.git("rev-parse", "master"), published);
    assert.equal(repo.git("diff", "--name-status", "--no-renames", "master", ref("notes")), `D\t${ARTICLE}\nA\t${NOTE}`);
    const { draft } = await open("notes");
    assert.deepEqual(draft.moved, { from: oid(ARTICLE), now: oid(ARTICLE) });

    // One row, and its own old version isn't a duplicate
    const content = await list();
    assert.deepEqual([content.moves, content.removals], [[`notes/${NAME}`], []]);
    assert.deepEqual(rows(content).map((row) => [row.folder, row.moved, row.draft]), [["notes", true, true]]);
    assert.deepEqual(checkEntry(draft.file.text, "notes", NAME, content, () => true).errors, []);

    // It can still be edited, also when much of it changes
    const edited = await save("notes", { text: entry("note", "Completely different text. ".repeat(40)), head: draft.head });
    assert.equal(edited.outcome, "saved");
    assert.ok(edited.state.draft.moved);

    const result = await publish("notes", edited.state.draft.head);
    assert.equal(result.outcome, "open");
    const pull = fakes.requests.find((r) => r.method === "POST" && r.path.endsWith("/pulls")).body;
    assert.equal(pull.title, "Change to note: Move me");
    assert.match(pull.body, /\/article\/move-me\/ offline/);
    reviews.merge(result.state.review.number, { squash });
    assert.deepEqual([exists(`master:${ARTICLE}`), exists(`master:${NOTE}`)], [false, true]);
    assert.deepEqual(rows(await list()).map((row) => [row.folder, row.published, row.draft]), [["notes", true, false]]);

    // And back again, although the branches may still be there
    assert.equal((await move("notes", null, oid(NOTE))).outcome, "moved");
    const back = (await open("articles")).draft;
    assert.match(back.file.text, /\ntype: article\n/);
    assert.ok(!fakes.requests.some((r) => r.body?.force));
  });
}

test("keeps saved changes of a published entry, and can go back", async () => {
  const text = entry("article", "## Hi\n\nBetter text");
  const { head } = (await save("articles", { text, baseOid: oid(ARTICLE) })).state.draft;
  assert.equal((await move("articles", head, oid(ARTICLE))).outcome, "moved");
  const { draft } = await open("notes");
  assert.match(draft.file.text, /Better text/);

  assert.equal((await move("notes", draft.head, null)).outcome, "moved");
  assert.equal(exists(ref("notes")), false);
  const now = await open("articles");
  assert.deepEqual([now.draft.file.text, now.draft.moved, now.draft.baseOid], [text, null, oid(ARTICLE)]);
});

test("going back without other changes leaves no draft behind", async () => {
  await move("articles", null, oid(ARTICLE));
  const { draft } = await open("notes");
  assert.equal((await move("notes", draft.head, null)).outcome, "moved");
  assert.deepEqual([exists(ref("notes")), exists(ref("articles"))], [false, false]);
  assert.deepEqual((await list()).drafts, []);
});

test("discarding the draft keeps the published entry as it was", async () => {
  await move("articles", null, oid(ARTICLE));
  const { draft } = await open("notes");
  assert.equal((await post("/api/discard", { folder: "notes", name: NAME, head: draft.head })).outcome, "discarded");
  assert.deepEqual(rows(await list()).map((row) => [row.folder, row.published, row.draft]), [["articles", true, false]]);
});

test("refuses when the address is taken, or something changed", async () => {
  const before = oid(ARTICLE);
  assert.equal((await move("articles", "a".repeat(40), before)).reason, "draft");
  assert.equal((await move("articles", null, "a".repeat(40))).reason, "published");

  await save("notes", { text: entry("note") });
  assert.match((await move("articles", null, before)).error, /already is a draft of a note/);
  repo.git("update-ref", "-d", ref("notes"));
  repo.push("master", { [NOTE]: entry("note") });
  assert.match((await move("articles", null, before)).error, /already is a note/);
  assert.equal(exists(ref("notes")), false);
});

test("doesn't lose changes that are made to the published entry meanwhile", async () => {
  await move("articles", null, oid(ARTICLE));
  const { draft } = await open("notes");
  repo.push("master", { [ARTICLE]: entry("article", "Edited on GitHub") });
  const result = await publish("notes", draft.head);
  assert.deepEqual([result.status, reviews.pulls.length], [422, 0]);
  assert.match(result.error, /changed on GitHub/);
  assert.match((await move("notes", draft.head, null)).error, /changed on GitHub/);
  assert.ok(exists(ref("notes")));
});

test("keeps the old draft if the new one can't be saved", async () => {
  repo.git("update-ref", "refs/heads/master", empty);
  const { head } = (await save("articles", { text: entry("article") })).state.draft;
  fakes.hooks.before = (method, path) => {
    if (method === "POST" && path.endsWith("/git/refs")) throw new Error("GitHub is down");
  };
  assert.equal((await move("articles", head, null)).status, 500);
  assert.equal(repo.git("rev-parse", ref("articles")), head);
});

const rename = (head, to, folder = "articles") => post("/api/rename", { folder, name: NAME, head, to });
const drafts = () => repo.git("for-each-ref", "--format=%(refname:lstrip=3)", "refs/heads/content/").split("\n").filter(Boolean);

test("gives a draft another address, with its images", async () => {
  repo.git("update-ref", "refs/heads/master", empty);
  const path = `images/articles/${NAME}/a.png`;
  const { sha } = await (await call("/api/image", { token, method: "POST", headers: FROM_PAGE, body: PNG })).json();
  const text = entry("article", `## Hi\n\n![A](/assets/${path})`);
  const { head } = (await save("articles", { text, images: [{ path, sha }] })).state.draft;
  await publish("articles", head);

  const result = await rename(head, "better-name");
  assert.deepEqual([result.status, result.outcome], [200, "moved"]);
  assert.deepEqual(drafts(), ["articles/better-name"]);
  assert.equal(reviews.pulls[0].state, "closed");
  assert.equal(repo.git("rev-parse", "master"), empty);
  const { draft } = await (await call("/api/entry?folder=articles&name=better-name", { token })).json();
  assert.equal(draft.file.text, text.replace("slug: move-me", "slug: better-name"));
  assert.deepEqual(draft.images, [{ path, sha }]);
  assert.equal((await post("/api/publish", { folder: "articles", name: "better-name", head: draft.head })).outcome, "open");
  // Nothing is left at the old address
  assert.deepEqual(rows(await list()), []);
});

test("doesn't change the address of anything published", async () => {
  const { head } = (await save("articles", { text: entry("article", "More"), baseOid: oid(ARTICLE) })).state.draft;
  assert.match((await rename(head, "better-name")).error, /published already/);
  await move("articles", head, oid(ARTICLE));
  assert.match((await rename((await open("notes")).draft.head, "better-name", "notes")).error, /published already/);
  assert.deepEqual(drafts(), [`notes/${NAME}`]);
});

test("doesn't take an address that is in use, or rename a draft that changed", async () => {
  repo.push("master", { "content/notes/used-note.md": entry("note"), "content/articles/used-article.md": entry("article") });
  const fresh = { folder: "articles", name: "fresh", head: null, baseOid: null, images: [], text: entry("article").replace("slug: move-me", "slug: fresh") };
  const { head } = (await post("/api/draft", fresh)).state.draft;
  await post("/api/draft", { ...fresh, folder: "notes", name: "used-draft", text: entry("note").replace("slug: move-me", "slug: used-draft") });
  const change = (to, from = head) => post("/api/rename", { folder: "articles", name: "fresh", head: from, to });
  for (const to of ["used-note", "used-article", "used-draft"]) {
    const result = await change(to);
    assert.deepEqual([result.status, /already uses/.test(result.error)], [409, true], to);
  }
  assert.equal((await change("free", "a".repeat(40))).reason, "draft");

  fakes.hooks.before = (method, path) => {
    if (method === "POST" && path.endsWith("/git/refs")) throw new Error("GitHub is down");
  };
  assert.equal((await change("free")).status, 500);
  assert.deepEqual(drafts(), ["articles/fresh", "notes/used-draft"]);

  fakes.hooks.before = undefined;
  for (const to of ["../x", "fresh", "", null, "a".repeat(101)]) assert.equal((await change(to)).status, 400, to);
  assert.equal((await change("free", "master")).status, 400);
});

test("rejects bad, foreign and too many requests before they reach GitHub", async () => {
  const good = { folder: "notes", name: NAME, head: null, baseOid: "a".repeat(40) };
  const send = (change = {}, options) => post("/api/move", { ...good, ...change }, options);
  for (const change of [{ folder: "../x" }, { name: "../x" }, { head: "master" }, { head: undefined }, { baseOid: 1 }]) {
    assert.equal((await send(change)).status, 400, JSON.stringify(change));
    assert.deepEqual(fakes.requests, []);
  }
  assert.equal((await send({}, { headers: { "Sec-Fetch-Site": "cross-site" } })).status, 403);
  assert.equal((await send({}, { token: undefined })).status, 401);
  assert.equal((await send({}, { vars: { WRITE_LIMIT: { limit: async () => ({ success: false }) } } })).status, 429);
  assert.deepEqual(fakes.requests, []);
});
