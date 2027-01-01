import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { createEntry } from "../../scripts/content/edit.mjs";
import { readEntries } from "../src/entries.ts";
import { setup } from "./helpers.mjs";

const FROM_PAGE = { "Sec-Fetch-Site": "same-origin" };
const ENTRY = { folder: "notes", name: "delete-me" };
const FILE = "content/notes/delete-me.md";
const BRANCH = "content/notes/delete-me";
const REF = `refs/heads/${BRANCH}`;
const TEXT = createEntry(
  {
    title: "Delete me", slug: ENTRY.name, type: "note", date: "2026-12-31", description: "About", tags: ["Test"],
    image: { name: "images/icons/docker.png", alt: "Docker" },
  },
  "## Hi\n\nText",
);

let fakes, call, token, repo, reviews, empty, published;
before(async () => {
  ({ fakes, call } = await setup());
  ({ repo, reviews } = fakes);
  token = await fakes.signIn();
  empty = repo.git("rev-parse", "master");
  published = repo.push("master", { [FILE]: TEXT });
  console.warn = console.error = () => {};
});
after(() => fakes.close());
beforeEach(() => {
  fakes.hooks.before = undefined;
  reviews.pulls.length = 0;
  repo.git("update-ref", "refs/heads/master", published);
  for (const ref of repo.git("for-each-ref", "--format=%(refname)", "refs/heads/content/").split("\n").filter(Boolean)) repo.git("update-ref", "-d", ref);
});

const exists = (ref) => repo.attempt("rev-parse", "--verify", "--quiet", ref) !== null;
const open = async () => (await call("/api/entry?folder=notes&name=delete-me", { token })).json();
const list = async () => (await call("/api/content", { token })).json();
const post = async (path, body, options = {}) => {
  const response = await call(path, { token, method: "POST", headers: FROM_PAGE, body: JSON.stringify(body), ...options });
  return { status: response.status, ...(await response.json()) };
};
const save = (draft) => post("/api/draft", { ...ENTRY, head: null, baseOid: null, images: [], ...draft });
const discard = (head, options) => post("/api/discard", { ...ENTRY, head }, options);
const remove = (baseOid, options) => post("/api/remove", { ...ENTRY, baseOid }, options);
const oid = () => repo.git("rev-parse", `master:${FILE}`);

test("deletes a draft that was never published, and closes its pull request", async () => {
  repo.git("update-ref", "refs/heads/master", empty);
  const { head } = (await save({ text: TEXT })).state.draft;
  await post("/api/publish", { ...ENTRY, head });
  assert.equal(reviews.pulls[0].state, "open");

  assert.deepEqual(await discard(head), { status: 200, outcome: "discarded" });
  assert.equal(exists(REF), false);
  assert.equal(reviews.pulls[0].state, "closed");
  assert.equal(repo.git("rev-parse", "master"), empty);
  const now = await open();
  assert.deepEqual([now.base.file, now.draft, now.review], [null, null, null]);
  assert.deepEqual((await list()).drafts, []);
  // The address is free again
  assert.equal((await save({ text: TEXT })).outcome, "saved");
});

test("discarding a draft leaves the published version and other branches alone", async () => {
  repo.git("update-ref", "refs/heads/content/notes/delete-me-too", published);
  const { head } = (await save({ text: `${TEXT}\nMore\n`, baseOid: oid() })).state.draft;
  assert.equal((await discard(head)).outcome, "discarded");
  assert.ok(exists("refs/heads/content/notes/delete-me-too"));
  assert.equal(repo.git("rev-parse", "master"), published);
  const now = await open();
  assert.deepEqual([now.base.file.text, now.draft], [TEXT, null]);
});

test("doesn't delete a draft that changed or is already gone", async () => {
  const { head } = (await save({ text: `${TEXT}\nMore\n`, baseOid: oid() })).state.draft;
  const newer = repo.push(BRANCH, { [FILE]: `${TEXT}\nFrom another tab\n` });
  const result = await discard(head);
  assert.deepEqual([result.status, result.reason, result.state.draft.head], [409, "draft", newer]);
  assert.ok(exists(REF));
  await discard(newer);
  assert.equal((await discard(newer)).status, 409);
});

for (const squash of [false, true]) {
  test(`deletes a published entry only once its pull request is ${squash ? "squashed" : "merged"}`, async () => {
    const result = await remove(oid());
    assert.deepEqual([result.status, result.outcome, result.state.draft, result.state.review.state], [200, "open", null, "open"]);
    assert.equal(repo.git("rev-parse", "master"), published);
    assert.equal(repo.git("diff", "--name-status", "master", REF), `D\t${FILE}`);
    assert.equal(result.state.removal.head, repo.git("rev-parse", REF));
    const pull = fakes.requests.find((r) => r.method === "POST" && r.path.endsWith("/pulls")).body;
    assert.deepEqual([pull.title, pull.head, pull.base], ["Delete note: delete-me", BRANCH, "master"]);

    const content = await list();
    assert.deepEqual([content.drafts, content.removals, content.draftFiles], [[], ["notes/delete-me"], []]);
    const row = readEntries(content).find((entry) => entry.name === ENTRY.name);
    assert.deepEqual([row.title, row.removal, row.draft], ["Delete me", true, false]);

    // Once more, from another tab
    assert.equal((await remove(oid())).outcome, "open");
    assert.equal(reviews.pulls.length, 1);

    reviews.merge(result.state.review.number, { squash });
    assert.equal(exists(`master:${FILE}`), false);
    const now = await open();
    assert.deepEqual([now.base.file, now.draft, now.removal, now.review.state], [null, null, null, "merged"]);
    const after = await list();
    assert.deepEqual([after.drafts, after.removals], [[], []]);
    assert.ok(!after.files.some((file) => file.name === ENTRY.name));

    // The name can be used again
    const again = await save({ text: TEXT });
    assert.equal(again.outcome, "saved");
    assert.deepEqual([again.state.draft.file.text, again.state.removal, again.state.review], [TEXT, null, null]);
    assert.ok(!fakes.requests.some((r) => r.body?.force));
  });
}

test("keeps an entry after all", async () => {
  const { state } = await remove(oid());
  assert.equal((await discard(state.removal.head)).outcome, "discarded");
  assert.equal(reviews.pulls[0].state, "closed");
  const now = await open();
  assert.deepEqual([now.base.file.text, now.removal, now.review], [TEXT, null, null]);
  assert.deepEqual((await list()).removals, []);
});

test("saving elsewhere doesn't undo a deletion", async () => {
  const { state } = await remove(oid());
  const result = await save({ text: `${TEXT}\nMore\n`, baseOid: oid() });
  assert.equal(result.status, 409);
  assert.match(result.error, /waiting to be deleted/);
  assert.equal(repo.git("rev-parse", REF), state.removal.head);
});

test("doesn't delete a published entry that has a draft, changed, or doesn't exist", async () => {
  const before = oid();
  const { head } = (await save({ text: `${TEXT}\nMore\n`, baseOid: before })).state.draft;
  const blocked = await remove(before);
  assert.deepEqual([blocked.status, blocked.reason], [409, "draft"]);
  assert.equal(repo.git("rev-parse", REF), head);
  await discard(head);

  repo.push("master", { [FILE]: `${TEXT}\nEdited on GitHub\n` });
  const changed = await remove(before);
  assert.deepEqual([changed.status, changed.reason], [409, "published"]);
  repo.git("update-ref", "refs/heads/master", empty);
  assert.equal((await remove(before)).status, 409);
  assert.equal(exists(REF), false);
  assert.equal(reviews.pulls.length, 0);
});

test("opens the pull request later if that failed the first time", async () => {
  fakes.hooks.before = (method, path) => {
    if (method === "POST" && path.endsWith("/pulls")) throw new Error("GitHub is down");
  };
  assert.equal((await remove(oid())).status, 500);
  const now = await open();
  assert.deepEqual([now.removal !== null, now.review], [true, null]);
  fakes.hooks.before = undefined;
  assert.equal((await remove(oid())).state.review.state, "open");
});

test("rejects bad, foreign and too many requests before they reach GitHub", async () => {
  const id = "a".repeat(40);
  for (const [path, field] of [["/api/discard", "head"], ["/api/remove", "baseOid"]]) {
    const send = (change = {}, options) => post(path, { ...ENTRY, [field]: id, ...change }, options);
    for (const change of [{ folder: "../x" }, { name: "../master" }, { name: "" }, { [field]: "master" }, { [field]: null }]) {
      assert.equal((await send(change)).status, 400, JSON.stringify(change));
      assert.deepEqual(fakes.requests, []);
    }
    assert.equal((await send({}, { headers: { "Sec-Fetch-Site": "cross-site" } })).status, 403);
    assert.equal((await send({}, { token: undefined })).status, 401);
    assert.equal((await send({}, { vars: { WRITE_LIMIT: { limit: async () => ({ success: false }) } } })).status, 429);
    assert.deepEqual(fakes.requests, []);
  }
});
