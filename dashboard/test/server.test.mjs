import assert from "node:assert/strict";
import { createPrivateKey } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { startFakes } from "../dev/fakes.mjs";
import { createServer, readSettings } from "../server/server.ts";
import { createLimiter, createSignIn, hashPassword, isPasswordHash } from "../server/sign-in.ts";

const PASSWORD = "correct horse battery";
const FROM_PAGE = { "Sec-Fetch-Site": "same-origin" };

let fakes, dir, vars, server, port;
before(async () => {
  console.warn = console.error = () => {};
  fakes = await startFakes();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "dashboard-server-"));
  fs.mkdirSync(path.join(dir, "pages/assets"), { recursive: true });
  for (const file of ["index.html", "preview.html", "assets/a.js"]) fs.writeFileSync(path.join(dir, "pages", file), file);
  fs.writeFileSync(path.join(dir, "secret.txt"), "secret");
  // The format GitHub hands out
  fs.writeFileSync(path.join(dir, "key.pem"), createPrivateKey(fakes.vars.GITHUB_PRIVATE_KEY).export({ type: "pkcs1", format: "pem" }));
  vars = {
    DASHBOARD_PASSWORD_HASH: await hashPassword(PASSWORD),
    GITHUB_APP_ID: "1",
    GITHUB_INSTALLATION_ID: "2",
    GITHUB_PRIVATE_KEY_FILE: path.join(dir, "key.pem"),
    GITHUB_API: fakes.url,
  };
});
after(() => {
  server?.close();
  fakes.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
// A new server each time, so limits and sessions start empty
beforeEach(async () => {
  server?.close();
  server?.closeAllConnections();
  server = createServer(readSettings(vars, path.join(dir, "pages")));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = server.address().port;
  fakes.requests.length = 0;
});

/** Sends the path exactly as given, which fetch would tidy up first. */
function send(target, { method = "GET", headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: "127.0.0.1", port, path: target, method, agent: false, headers: { Host: `localhost:${port}`, ...headers } }, async (response) => {
      let text = "";
      for await (const chunk of response) text += chunk;
      resolve({ status: response.statusCode, headers: response.headers, text });
    });
    request.on("error", reject);
    request.end(body);
  });
}
const login = (password, headers = FROM_PAGE) => send("/login", { method: "POST", headers, body: new URLSearchParams({ password }).toString() });
const signIn = async () => (await login(PASSWORD)).headers["set-cookie"][0].split(";")[0];

test("shows nothing but the sign-in page without a session", async () => {
  for (const target of ["/", "/index.html", "/preview.html", "/assets/a.js", "/nothing"]) {
    const { status, headers, text } = await send(target);
    assert.deepEqual([status, headers.location, text], [303, "/login", ""], target);
  }
  for (const Cookie of ["", "dashboard_session=", "dashboard_session=x", "dashboard_session=__proto__"]) {
    for (const target of ["/api/content", "/api/entry?folder=notes&name=a", "/api/image?folder=notes&name=a&path=images/a.png"]) {
      assert.equal((await send(target, { headers: { Cookie } })).status, 401, target);
    }
    for (const target of ["/api/draft", "/api/image", "/api/publish", "/api/discard", "/api/remove", "/api/move", "/api/rename"]) {
      assert.equal((await send(target, { method: "POST", headers: { ...FROM_PAGE, Cookie }, body: "{}" })).status, 401, target);
    }
  }
  // Cloudflare's header means nothing here
  assert.equal((await send("/api/content", { headers: { "Cf-Access-Jwt-Assertion": await fakes.signIn() } })).status, 401);
  assert.deepEqual(fakes.requests, []);
});

test("shows the same icon before and after signing in", async () => {
  const icon = (html) => /<link rel="icon" href="(data:image[^"]+)"/.exec(html)?.[1];
  const page = await send("/login");
  assert.ok(icon(page.text));
  assert.equal(icon(page.text), icon(fs.readFileSync(new URL("../index.html", import.meta.url), "utf8")));
  // Without this, the browser would block it
  assert.match(page.headers["content-security-policy"], /img-src data:/);
});

test("signs in, works, and signs out", async () => {
  const page = await send("/login");
  assert.match(page.text, /type="password"/);
  assert.match(page.headers["content-security-policy"], /default-src 'none'/);

  const response = await login(PASSWORD);
  assert.deepEqual([response.status, response.headers.location], [303, "/"]);
  assert.match(response.headers["set-cookie"][0], /^dashboard_session=\d+\.[\w-]{22}\.[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=604800$/);
  const Cookie = response.headers["set-cookie"][0].split(";")[0];

  const home = await send("/", { headers: { Cookie } });
  assert.deepEqual([home.status, home.text], [200, "index.html"]);
  assert.match(home.headers["content-security-policy"], /script-src 'self'/);
  const preview = await send("/preview.html", { headers: { Cookie } });
  assert.match(preview.headers["content-security-policy"], /^sandbox allow-scripts;/);
  const again = await send("/preview.html", { headers: { Cookie, "If-None-Match": preview.headers.etag } });
  assert.equal(again.status, 304);
  assert.match(again.headers["content-security-policy"], /^sandbox allow-scripts;/);

  const content = await send("/api/content", { headers: { Cookie } });
  assert.equal(content.status, 200);
  assert.equal(JSON.parse(content.text).canSignOut, true);
  const draft = await send("/api/draft", { method: "POST", headers: { ...FROM_PAGE, Cookie }, body: "{}" });
  assert.deepEqual([draft.status, draft.text], [400, '{"error":"Unknown folder"}']);
  assert.equal((await send("/api/draft", { method: "POST", headers: { Cookie }, body: "{}" })).status, 403);

  assert.equal((await send("/logout", { method: "POST", headers: { Cookie, "Sec-Fetch-Site": "cross-site" } })).status, 403);
  assert.equal((await send("/", { headers: { Cookie } })).status, 200);
  await send("/logout", { method: "POST", headers: { ...FROM_PAGE, Cookie } });
  assert.equal((await send("/", { headers: { Cookie } })).status, 303);
});

test("refuses wrong passwords and slows down guessing", async () => {
  for (const password of ["", "wrong", `${PASSWORD} `, PASSWORD.toUpperCase()]) {
    const { status, headers } = await login(password);
    assert.deepEqual([status, headers["set-cookie"]], [401, undefined], password);
  }
  assert.equal((await login("wrong")).status, 401);
  // Now even the right one has to wait
  assert.equal((await login(PASSWORD)).status, 429);
});

test("refuses sign-ins that other sites start, and large ones", async () => {
  assert.equal((await login(PASSWORD, { "Sec-Fetch-Site": "cross-site" })).status, 403);
  assert.equal((await login(PASSWORD, {})).status, 403);
  assert.equal((await login("x".repeat(5000))).status, 413);
});

test("only answers to its own address", async () => {
  const Cookie = await signIn();
  for (const Host of ["evil.example", "localhost.evil.example", "192.168.1.5:4000", "[::1]:4000"]) {
    assert.equal((await send("/", { headers: { Cookie, Host } })).status, 421, Host);
  }
  assert.equal((await send("/", { headers: { Cookie, Host: "127.0.0.1:9999" } })).status, 200);
});

test("works at an address on the home network, for its own pages only", async () => {
  const lan = "192.168.1.5";
  server.close();
  server = createServer(readSettings({ ...vars, DASHBOARD_HOSTS: `localhost, ${lan}` }, path.join(dir, "pages")));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = server.address().port;
  // Over plain http, browsers leave out Sec-Fetch-Site
  const Host = `${lan}:${port}`;
  const own = { Host, Origin: `http://${Host}` };

  const foreign = ["http://evil.example", `http://${lan}`, `http://${lan}:1`, `https://${Host}`, `http://${Host}.evil.example`, "null", "", undefined];
  for (const Origin of foreign) {
    const headers = Origin === undefined ? { Host } : { Host, Origin };
    assert.equal((await login(PASSWORD, headers)).status, 403, Origin);
  }
  // What the browser says itself always wins
  assert.equal((await login(PASSWORD, { ...own, "Sec-Fetch-Site": "cross-site" })).status, 403);

  const response = await login(PASSWORD, own);
  assert.equal(response.status, 303);
  const Cookie = response.headers["set-cookie"][0].split(";")[0];
  assert.equal((await send("/", { headers: { Host, Cookie } })).status, 200);
  assert.equal((await send("/api/draft", { method: "POST", headers: { ...own, Cookie }, body: "{}" })).status, 400);
  assert.equal((await send("/api/draft", { method: "POST", headers: { Host, Cookie, Origin: "http://evil.example" }, body: "{}" })).status, 403);
  assert.equal((await send("/", { headers: { Host: "192.168.1.6", Cookie } })).status, 421);
});

test("serves only the built pages", async () => {
  const Cookie = await signIn();
  for (const target of ["/../secret.txt", "/%2e%2e/secret.txt", "/assets/..%2f..%2fsecret.txt", "/..\\secret.txt", "//localhost/../secret.txt", "/assets", "/C:/Windows/win.ini"]) {
    const { status, text } = await send(target, { headers: { Cookie } });
    assert.equal(status, 404, target);
    assert.ok(!text.includes("secret"), target);
  }
});

test("limits writes and uploads", async () => {
  const Cookie = await signIn();
  const headers = { ...FROM_PAGE, Cookie };
  assert.equal((await send("/api/image", { method: "POST", headers, body: Buffer.alloc(2_000_001 + 200_000) }).catch(() => ({ status: 413 }))).status, 413);
  const statuses = [];
  for (let i = 0; i < 31; i++) statuses.push((await send("/api/draft", { method: "POST", headers, body: "{}" })).status);
  assert.equal(statuses[0], 400);
  assert.equal(statuses.at(-1), 429);
});

test("sessions and limits run out", async () => {
  let time = 0;
  const mayCall = createLimiter(2, 1000, () => time);
  assert.deepEqual([mayCall(), mayCall(), mayCall()], [true, true, false]);
  time = 1001;
  assert.equal(mayCall(), true);

  const access = createSignIn(vars.DASHBOARD_PASSWORD_HASH, "secret", () => time);
  const url = "http://localhost/login";
  const response = await access.handle(new Request(url, { method: "POST", headers: FROM_PAGE }), new URLSearchParams({ password: PASSWORD }).toString());
  const request = new Request(url, { headers: { Cookie: response.headers.get("Set-Cookie").split(";")[0] } });
  assert.equal(access.isSignedIn(request), true);
  time += 7 * 24 * 3_600_000 - 1;
  assert.equal(access.isSignedIn(request), true);
  time += 1;
  assert.equal(access.isSignedIn(request), false);
});

test("stays signed in after a restart, until the password or key changes", async () => {
  const start = (hash = vars.DASHBOARD_PASSWORD_HASH, secret = "secret") => createSignIn(hash, secret);
  const url = "http://localhost/login";
  const response = await start().handle(new Request(url, { method: "POST", headers: FROM_PAGE }), new URLSearchParams({ password: PASSWORD }).toString());
  const cookie = response.headers.get("Set-Cookie").split(";")[0];
  const accepts = (access, Cookie = cookie) => access.isSignedIn(new Request(url, { headers: { Cookie } }));

  assert.equal(accepts(start()), true);
  // The same password, set again
  assert.equal(accepts(start(await hashPassword(PASSWORD))), false);
  assert.equal(accepts(start(undefined, "other")), false);

  // Nobody can make a cookie, or make one last longer
  const [expires, random, signature] = cookie.replace("dashboard_session=", "").split(".");
  const swapped = (signature[0] === "A" ? "B" : "A") + signature.slice(1);
  const forged = [[Number(expires) + 1, random, signature], [`0${expires}`, random, signature], [expires, random.split("").reverse().join(""), signature], [expires, random, swapped], [expires, random, ""], [expires, random]];
  for (const parts of forged) assert.equal(accepts(start(), `dashboard_session=${parts.join(".")}`), false, parts.join("."));
});

test("doesn't start with settings that are missing or wrong", async () => {
  const pages = path.join(dir, "pages");
  for (const name of ["DASHBOARD_PASSWORD_HASH", "GITHUB_APP_ID", "GITHUB_INSTALLATION_ID", "GITHUB_PRIVATE_KEY_FILE"]) {
    for (const value of ["", " ", undefined]) assert.throws(() => readSettings({ ...vars, [name]: value }, pages), new RegExp(name));
  }
  assert.throws(() => readSettings({ ...vars, DASHBOARD_PASSWORD_HASH: PASSWORD }, pages), /isn't valid/);
  assert.throws(() => readSettings({ ...vars, GITHUB_APP_ID: "Iv1.abc" }, pages), /must be a number/);
  assert.throws(() => readSettings({ ...vars, GITHUB_PRIVATE_KEY_FILE: path.join(dir, "none") }, pages), /doesn't exist/);
  assert.throws(() => readSettings({ ...vars, GITHUB_PRIVATE_KEY_FILE: path.join(dir, "secret.txt") }, pages), /isn't a private key/);
  assert.throws(() => createServer(readSettings(vars, dir)), /npm run build/);
  assert.ok(isPasswordHash(vars.DASHBOARD_PASSWORD_HASH) && !vars.DASHBOARD_PASSWORD_HASH.includes("$"));
  assert.notEqual(await hashPassword(PASSWORD), vars.DASHBOARD_PASSWORD_HASH);
});
