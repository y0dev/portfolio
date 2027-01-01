import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { createEntry } from "../../scripts/content/edit.mjs";
import { setup } from "./helpers.mjs";

const FROM_PAGE = { "Sec-Fetch-Site": "same-origin" };
const NAME = "publish-me";
const ENTRY = { folder: "notes", name: NAME };
const FILE = `content/notes/${NAME}.md`;
const BRANCH = `content/notes/${NAME}`;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

let fakes, call, token, repo, reviews, master;
before(async () => {
  ({ fakes, call } = await setup());
  ({ repo, reviews } = fakes);
  token = await fakes.signIn();
  master = repo.git("rev-parse", "master");
  console.warn = console.error = () => {};
});
after(() => fakes.close());
beforeEach(() => {
  fakes.hooks.before = undefined;
  reviews.pulls.length = 0;
  repo.git("update-ref", "refs/heads/master", master);
  for (const ref of repo.git("for-each-ref", "--format=%(refname)", "refs/heads/content/").split("\n").filter(Boolean)) {
    repo.git("update-ref", "-d", ref);
  }
});

const open = async () => (await call(`/api/entry?folder=notes&name=${NAME}`, { token })).json();
const list = async () => (await call("/api/content", { token })).json();
const post = async (path, body, options = {}) => {
  const response = await call(path, { token, method: "POST", headers: FROM_PAGE, body: JSON.stringify(body), ...options });
  return { status: response.status, ...(await response.json()) };
};
const save = (draft) => post("/api/draft", { ...ENTRY, head: null, baseOid: null, images: [], ...draft });
const publish = (head, options) => post("/api/publish", { ...ENTRY, head }, options);
const note = (overrides = {}) =>
  createEntry(
    {
      title: "Publish me", slug: NAME, type: "note", date: "2026-12-31", description: "About", tags: ["Test"],
      image: { name: "images/icons/docker.png", alt: "Docker" }, ...overrides,
    },
    "## Hi\n\nText",
  );
/** Saves a draft and opens its pull request. */
async function start() {
  const head = (await save({ text: note() })).state.draft.head;
  const result = await publish(head);
  assert.equal(result.outcome, "open");
  return { head, number: result.state.review.number };
}

test("opens one pull request into master and changes nothing else", async () => {
  const { head } = (await save({ text: note() })).state.draft;
  assert.deepEqual((await list()).inReview, []);
  const result = await publish(head);
  assert.deepEqual([result.status, result.outcome, result.state.review.state], [200, "open", "open"]);

  const writes = fakes.requests.filter((r) => r.method !== "GET" && r.path !== "/graphql" && !r.path.includes("access_tokens"));
  assert.equal(writes.length, 1);
  assert.deepEqual([writes[0].body.head, writes[0].body.base, writes[0].body.title], [BRANCH, "master", "Add note: Publish me"]);
  assert.match(writes[0].body.body, /\/note\/publish-me\/$/);
  assert.equal(repo.git("rev-parse", "master"), master);

  assert.equal((await publish(head)).state.review.number, result.state.review.number);
  assert.equal(reviews.pulls.length, 1);
  const content = await list();
  assert.deepEqual([content.drafts, content.inReview], [["notes/publish-me"], ["notes/publish-me"]]);
});

test("uses a token that can't change files", async () => {
  const { head } = (await save({ text: note() })).state.draft;
  // A fresh installation id avoids tokens kept from earlier tests
  await publish(head, { vars: { GITHUB_INSTALLATION_ID: "3" } });
  const request = fakes.requests.find((r) => r.path.includes("access_tokens"));
  assert.deepEqual(request.body.permissions, { contents: "read", pull_requests: "write" });
});

test("refuses a draft that would fail the site build", async () => {
  const bad = {
    'missing image|"images/none.png" was not found': note({ image: { name: "images/none.png", alt: "x" } }),
    "no tags|at least one tag": note({ tags: [] }),
    "bad date|not a valid date": note({ date: "soon" }),
  };
  let head = null;
  for (const [label, text] of Object.entries(bad)) {
    head = (await save({ text, head })).state.draft.head;
    const result = await publish(head);
    assert.equal(result.status, 422, label);
    assert.ok(result.error.includes(label.split("|")[1]), result.error);
  }
  repo.push("master", { [`content/articles/${NAME}.md`]: "taken" });
  head = (await save({ text: note(), head })).state.draft.head;
  assert.match((await publish(head)).error, /duplicate slug/);
  assert.equal(reviews.pulls.length, 0);
});

test("accepts an image that is only on the draft", async () => {
  const path = `images/notes/${NAME}/a.png`;
  const { sha } = await (await call("/api/image", { token, method: "POST", headers: FROM_PAGE, body: PNG })).json();
  const { state } = await save({ text: note({ image: { name: path, alt: "A" } }), images: [{ path, sha }] });
  assert.equal((await publish(state.draft.head)).outcome, "open");
});

test("publishes only the version the editor has seen", async () => {
  const { head } = (await save({ text: note() })).state.draft;
  repo.push(BRANCH, { [FILE]: `${note()}\nOther tab\n` });
  const result = await publish(head);
  assert.deepEqual([result.status, result.reason], [409, "draft"]);

  repo.push("master", { [FILE]: "someone else's" });
  const now = await publish(result.state.draft.head);
  assert.deepEqual([now.status, now.reason], [409, "published"]);
  assert.equal(reviews.pulls.length, 0);
});

test("finds the pull request that another tab opened a moment earlier", async () => {
  const { head } = (await save({ text: note() })).state.draft;
  fakes.hooks.before = (method, path) => {
    if (method === "POST" && path.endsWith("/pulls")) reviews.open(BRANCH, "master", "Other tab");
  };
  assert.equal((await publish(head)).outcome, "open");
  assert.equal(reviews.pulls.length, 1);
});

test("ignores pull requests from copies of the repository", async () => {
  const { head } = (await save({ text: note() })).state.draft;
  reviews.open(BRANCH, "master", "Not mine", "stranger/portfolio");
  assert.equal((await open()).review, null);
  const result = await publish(head);
  assert.equal(result.state.review.number, 102);
});

test("reports the build of the latest draft", async () => {
  const { head, number } = await start();
  const { run, checks } = reviews;
  const cloudflare = "cloudflare-workers-and-pages";
  const state = async () => (await open()).build.state;
  assert.equal(await state(), "running");
  // The required check hasn't started yet
  checks[head] = [run("Workers Builds: portfolio", cloudflare, "completed", "success")];
  assert.equal(await state(), "running");
  checks[head].push(run("build", "github-actions", "in_progress"));
  assert.equal(await state(), "running");
  checks[head][1] = run("build", "github-actions", "completed", "success");
  assert.equal(await state(), "passed");
  checks[head][1] = run("build", "github-actions", "completed", "failure");
  const { build } = await open();
  assert.equal(build.state, "failed");
  assert.deepEqual(build.checks.map((check) => check.state), ["passed", "failed"]);

  const saved = await save({ text: `${note()}\nFixed\n`, head });
  assert.equal(saved.state.review.number, number);
  assert.equal(await state(), "running");
});

test("shows only Cloudflare's own preview address, for the latest draft", async () => {
  const { head, number } = await start();
  const user = { type: "Bot", login: "cloudflare-workers-and-pages[bot]" };
  const body = (link, commit = head) => `<td><a href="${link}">Preview</a></td>\n<td>${commit.slice(0, 7)}</td>`;
  const good = "https://a1b2-portfolio.devdoesit17.workers.dev";
  const preview = async (...comments) => {
    reviews.comments[number] = comments;
    return (await open()).build.previewUrl;
  };
  assert.equal(await preview(), null);
  assert.equal(await preview({ user: { type: "User", login: "stranger" }, body: body(good) }), null);
  assert.equal(await preview({ user, body: body("https://evil.example") }), null);
  assert.equal(await preview({ user, body: body(`${good}.evil.example`) }), null);
  assert.equal(await preview({ user, body: body(good, "0".repeat(40)) }), null);
  assert.equal(await preview({ user, body: body(good) }), good);
});

for (const [kind, squash] of [["merged", false], ["squashed", true]]) {
  for (const deleted of [false, true]) {
    test(`a ${kind} pull request is no longer a draft${deleted ? ", with its branch deleted" : ""}`, async () => {
      const { number } = await start();
      const commit = reviews.merge(number, { squash });
      if (deleted) repo.git("update-ref", "-d", `refs/heads/${BRANCH}`);

      const content = await list();
      assert.deepEqual([content.drafts, content.inReview], [[], []]);
      let now = await open();
      assert.deepEqual([now.draft, now.review.state, now.review.number], [null, "merged", number]);
      assert.equal(now.base.file.text, note());

      // Live only once Cloudflare has deployed it, whatever the other checks say
      const { run, checks } = reviews;
      checks[commit] = [run("build", "github-actions", "completed", "success")];
      assert.equal((await open()).build.state, "running");
      checks[commit].push(run("Workers Builds: portfolio", "cloudflare-workers-and-pages", "completed", "success"));
      assert.equal((await open()).build.state, "passed");

      // The next edit starts from what was published, without forcing the branch
      const text = `${note()}\nSecond edit\n`;
      const again = await save({ text, baseOid: now.base.file.oid });
      assert.equal(again.outcome, "saved");
      assert.equal(again.state.review, null);
      assert.ok(!fakes.requests.some((r) => r.body?.force));
      const result = await publish(again.state.draft.head);
      assert.equal(result.outcome, "open");
      assert.notEqual(result.state.review.number, number);
      reviews.merge(result.state.review.number, { squash });
      now = await open();
      assert.deepEqual([now.draft, now.base.file.text], [null, text]);
    });
  }
}

test("a pull request closed without merging leaves the draft as it was", async () => {
  const { head, number } = await start();
  reviews.pulls[0].state = "closed";
  const now = await open();
  assert.deepEqual([now.draft.head, now.review, now.build], [head, null, null]);
  assert.notEqual((await publish(head)).state.review.number, number);
});

test("rejects bad, foreign and too many requests before they reach GitHub", async () => {
  const head = "a".repeat(40);
  const bad = [{ folder: "../x" }, { name: "../x" }, { head: "master" }, { head: null }, { head: undefined }];
  for (const change of bad) {
    assert.equal((await post("/api/publish", { ...ENTRY, head, ...change })).status, 400, JSON.stringify(change));
    assert.deepEqual(fakes.requests, []);
  }
  assert.equal((await post("/api/publish", null)).status, 400);
  assert.equal((await publish(head, { headers: { "Sec-Fetch-Site": "cross-site" } })).status, 403);
  assert.equal((await publish(head, { token: undefined })).status, 401);
  assert.equal((await publish(head, { vars: { WRITE_LIMIT: { limit: async () => ({ success: false }) } } })).status, 429);
  assert.deepEqual(fakes.requests, []);
});
