// For a moment after a change, GitHub may still answer with what was there before.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { createEntry, editEntry } from "../../scripts/content/edit.mjs";
import { applyChange, readEntries } from "../src/entries.ts";
import { setup } from "./helpers.mjs";

const TEXT = createEntry(
  { title: "Act Like Man", slug: "late", type: "note", date: "2026-12-31", description: "About", tags: ["Test"], image: { name: "images/icons/docker.png", alt: "Docker" } },
  "Text",
);
const RENAMED = editEntry(TEXT, { title: "Act Like Men" });

let fakes, call, token;
before(async () => {
  ({ fakes, call } = await setup());
  token = await fakes.signIn();
  console.warn = console.error = () => {};
});
after(() => fakes.close());
beforeEach(() => {
  fakes.hooks.lag = undefined;
});

const post = async (path, body) =>
  (await call(path, { token, method: "POST", headers: { "Sec-Fetch-Site": "same-origin" }, body: JSON.stringify({ folder: "notes", ...body }) })).json();
const save = (name, text, head = null) => post("/api/draft", { name, text: text.replace("slug: late", `slug: ${name}`), head, baseOid: null, images: [] });
const list = async () => (await call("/api/content", { token })).json();
const rows = (content, name) => readEntries(content).filter((row) => row.name === name).map(({ folder, title }) => `${folder}: ${title}`);

test("saving returns what was saved, and saving again right away is no conflict", async () => {
  const first = await save("late", TEXT);
  fakes.hooks.lag = { entry: 1000 };
  const second = await save("late", RENAMED, first.state.draft.head);
  assert.equal(second.outcome, "saved");
  assert.equal(second.state.draft.file.text, RENAMED);
  const third = await save("late", TEXT, second.state.draft.head);
  assert.equal(third.outcome, "saved");
  assert.equal(third.state.draft.file.text, TEXT);
});

test("the list shows changes that GitHub's list doesn't have yet", async () => {
  const { head } = (await save("listed", TEXT)).state.draft;
  fakes.hooks.lag = { list: 60_000 };
  const saved = await save("listed", RENAMED, head);
  const old = await list();
  assert.deepEqual(rows(old, "listed"), ["notes: Act Like Man"]);
  let content = applyChange(old, "notes/listed", saved.state);
  assert.deepEqual(rows(content, "listed"), ["notes: Act Like Men"]);

  const moved = await post("/api/rename", { name: "listed", head: saved.state.draft.head, to: "listed-two" });
  content = applyChange(applyChange(await list(), "notes/listed", null), "notes/listed-two", moved.state);
  assert.deepEqual([rows(content, "listed"), rows(content, "listed-two")], [[], ["notes: Act Like Men"]]);

  await post("/api/discard", { name: "listed-two", head: moved.state.draft.head });
  assert.deepEqual(rows(applyChange(content, "notes/listed-two", null), "listed-two"), []);
});

test("once GitHub has caught up, applying a change again makes no difference", async () => {
  const sorted = (content) =>
    Object.fromEntries(Object.entries(content).map(([key, value]) => [key, Array.isArray(value) ? value.map((item) => JSON.stringify(item)).sort() : value]));
  const draft = async (folder, name) => (await call(`/api/entry?folder=${folder}&name=${name}`, { token })).json();
  // A new draft, a changed one, one that changes type, one in review and one waiting to be deleted
  await save("fresh", TEXT);
  const [changed, typed, removed] = (await list()).files.filter((file) => file.folder === "notes" && file.name !== "sample-note");
  const oid = async ({ name }) => (await draft("notes", name)).base.file.oid;
  await post("/api/draft", { name: changed.name, text: editEntry(changed.text, { title: "Changed" }), head: null, baseOid: await oid(changed), images: [] });
  await post("/api/move", { name: typed.name, head: null, baseOid: await oid(typed) });
  await post("/api/remove", { name: removed.name, baseOid: await oid(removed) });

  const content = await list();
  assert.deepEqual([content.moves, content.removals, content.inReview], [[`articles/${typed.name}`], [`notes/${removed.name}`], [`notes/${removed.name}`]]);
  for (const [folder, name] of [["notes", "fresh"], ["notes", changed.name], ["articles", typed.name], ["notes", removed.name]]) {
    assert.deepEqual(sorted(applyChange(content, `${folder}/${name}`, await draft(folder, name))), sorted(content));
  }
});
