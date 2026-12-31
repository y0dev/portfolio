import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { generateKeyPair } from "jose";
import { startFakes } from "../dev/fakes.mjs";
import worker from "../worker/index.ts";

let fakes, env, assetRequests;
before(async () => {
  fakes = await startFakes();
  env = {
    ...fakes.vars,
    ASSETS: {
      fetch: async (request) => {
        assetRequests.push(new URL(request.url).pathname);
        return new Response("page", { headers: { "Cache-Control": "public, max-age=60" } });
      },
    },
  };
  // Rejections are logged on purpose
  console.warn = console.error = () => {};
});
after(() => fakes.close());

async function call(path, { token, method = "GET", vars = {} } = {}) {
  assetRequests = [];
  fakes.requests.length = 0;
  const headers = token ? { "Cf-Access-Jwt-Assertion": token } : {};
  return worker.fetch(new Request(`https://dashboard.test${path}`, { method, headers }), { ...env, ...vars });
}

async function assertRejected(options, status, label) {
  for (const path of ["/", "/index.html", "/assets/app.js", "/preview.html", "/api/content", "/api/nope"]) {
    const response = await call(path, options);
    assert.equal(response.status, status, `${label} ${path}`);
    assert.deepEqual(assetRequests, [], `${label} ${path} reached the files`);
    assert.deepEqual(fakes.requests, [], `${label} ${path} reached GitHub`);
  }
}

test("rejects every path without a token", () => assertRejected({}, 401, "no token"));

test("rejects tokens that aren't valid", async () => {
  const other = await generateKeyPair("RS256");
  const none = [{ alg: "none" }, { email: "me@example.com", iss: fakes.url, aud: "test-audience", exp: 9999999999 }]
    .map((part) => Buffer.from(JSON.stringify(part)).toString("base64url"))
    .join(".");
  const bad = {
    garbage: "abc",
    unsigned: `${none}.`,
    "signed by someone else": await fakes.signIn({ key: other.privateKey }),
    expired: await fakes.signIn({ expires: "-1h" }),
    "for another app": await fakes.signIn({ audience: "other" }),
    "from another team": await fakes.signIn({ issuer: "https://other.cloudflareaccess.com" }),
    "without an email": await fakes.signIn({ claims: { email: undefined } }),
  };
  for (const [label, token] of Object.entries(bad)) await assertRejected({ token }, 401, label);
});

test("rejects other accounts", async () => {
  for (const email of ["other@example.com", "me@example.com.evil.com", ["me@example.com"], ""]) {
    await assertRejected({ token: await fakes.signIn({ claims: { email } }) }, 403, String(email));
  }
});

test("rejects everyone when sign-in isn't set up", async () => {
  const token = await fakes.signIn();
  for (const name of ["ACCESS_TEAM_DOMAIN", "ACCESS_AUD", "ALLOWED_EMAIL"]) {
    for (const value of ["", undefined]) await assertRejected({ token, vars: { [name]: value } }, 500, name);
  }
  await assertRejected({ token: await fakes.signIn({ claims: { email: " " } }), vars: { ALLOWED_EMAIL: " " } }, 500, "blank");
});

test("returns all content from one commit", async () => {
  const response = await call("/api/content", { token: await fakes.signIn({ claims: { email: "Me@Example.com" } }) });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const { commit, files, assets, siteUrl } = await response.json();
  assert.match(commit, /^0{40}$/);
  assert.match(siteUrl, /^https:/);
  const entry = files.find((file) => file.name === "system-design");
  assert.equal(entry.folder, "articles");
  assert.match(entry.oid, /^[0-9a-f]{40}$/);
  assert.match(entry.text, /^---\ntitle: /);
  assert.ok(files.some((file) => file.folder === "notes"));
  assert.ok(assets.includes("images/docker.png"));
});

test("asks GitHub for read access to this repository only", async () => {
  await call("/api/content", { token: await fakes.signIn(), vars: { GITHUB_API: `${fakes.url}/` } }).catch(() => {});
  const request = fakes.requests.find((r) => r.path.includes("access_tokens"));
  assert.deepEqual(request.body, { repositories: ["portfolio"], permissions: { contents: "read" } });
});

test("hides the details when GitHub fails", async () => {
  const response = await call("/api/content", { token: await fakes.signIn(), vars: { GITHUB_BRANCH: "x", GITHUB_REPO: "missing" } });
  assert.equal(response.status, 502);
  assert.doesNotMatch(await response.text(), /missing|installation|127\.0\.0\.1/);
});

test("has no way to write yet", async () => {
  const token = await fakes.signIn();
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    assert.equal((await call("/api/content", { token, method })).status, 405);
  }
});

test("serves pages privately with strict headers", async () => {
  const token = await fakes.signIn();
  const page = await call("/", { token });
  assert.deepEqual(assetRequests, ["/index.html"]);
  assert.equal(page.headers.get("Cache-Control"), "private, no-cache");
  assert.match(page.headers.get("Content-Security-Policy"), /script-src 'self';.*frame-ancestors 'none'/);

  const preview = (await call("/preview.html", { token })).headers.get("Content-Security-Policy");
  assert.match(preview, /^sandbox allow-scripts;/);
  assert.doesNotMatch(preview, /allow-same-origin|connect-src/);
});

test("keeps the preview's headers when the browser already has it", async () => {
  const notModified = { fetch: async () => new Response(null, { status: 304 }) };
  const response = await call("/preview.html", { token: await fakes.signIn(), vars: { ASSETS: notModified } });
  assert.equal(response.status, 304);
  assert.match(response.headers.get("Content-Security-Policy"), /^sandbox allow-scripts;/);
});
