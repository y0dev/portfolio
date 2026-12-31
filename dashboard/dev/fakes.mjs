// Stand-ins for Cloudflare Access and GitHub, for local use and tests. They start from the
// latest commit of this checkout and keep changes in a temporary repository, so nothing here
// needs an account or a network connection, or can change your files.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SignJWT, createLocalJWKSet, exportJWK, exportPKCS8, generateKeyPair, jwtVerify } from "jose";

const root = fileURLToPath(new URL("../..", import.meta.url));

/** A throwaway Git repository whose master is the latest commit of this checkout. */
function createRepository() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-github-"));
  const run = (cwd, args, { input, env } = {}) =>
    execFileSync("git", args, { cwd, input, env: { ...process.env, ...env }, maxBuffer: 1 << 28, stdio: ["pipe", "pipe", "pipe"] });
  const here = (...args) => run(root, args).toString().trim();
  run(dir, ["init", "--quiet", "--bare"]);
  // Borrow the checkout's objects instead of copying them; new ones only go into the copy
  fs.writeFileSync(path.join(dir, "objects/info/alternates"), here("rev-parse", "--path-format=absolute", "--git-path", "objects") + "\n");
  const shallow = here("rev-parse", "--path-format=absolute", "--git-path", "shallow");
  if (fs.existsSync(shallow)) fs.copyFileSync(shallow, path.join(dir, "shallow"));
  const identity = Object.fromEntries(
    ["AUTHOR", "COMMITTER"].flatMap((role) => [[`GIT_${role}_NAME`, "Dashboard"], [`GIT_${role}_EMAIL`, "dashboard@example.com"]]),
  );
  const raw = (args, options = {}) => run(dir, args, { ...options, env: { ...identity, ...options.env } });
  const git = (...args) => raw(args).toString().trim();
  const attempt = (...args) => {
    try {
      return git(...args);
    } catch {
      return null;
    }
  };
  git("update-ref", "refs/heads/master", here("rev-parse", "HEAD"));

  const store = (content) => raw(["hash-object", "-w", "--stdin"], { input: content }).toString().trim();
  const tree = (base, entries) => {
    const env = { GIT_INDEX_FILE: path.join(dir, `index-${Math.random()}`) };
    raw(["read-tree", base], { env });
    for (const { path: file, sha, content } of entries) {
      raw(["update-index", "--add", "--cacheinfo", `100644,${sha ?? store(content)},${file}`], { env });
    }
    return raw(["write-tree"], { env }).toString().trim();
  };
  const commit = (treeId, parents, message) =>
    git("commit-tree", treeId, ...parents.flatMap((parent) => ["-p", parent]), "-m", message);
  const blob = (ref, file) => {
    const oid = attempt("rev-parse", "--verify", "--quiet", `${ref}:${file}`);
    return oid && { oid, isTruncated: false, text: raw(["cat-file", "blob", oid]).toString("utf8") };
  };
  const folder = (ref, dirName) => {
    const names = git("ls-tree", "--name-only", `${ref}:${dirName}`).split("\n");
    const output = raw(["cat-file", "--batch"], { input: names.map((name) => `${ref}:${dirName}/${name}\n`).join("") });
    let offset = 0;
    return names.map((name) => {
      const end = output.indexOf("\n", offset);
      const [oid, , size] = output.toString("utf8", offset, end).split(" ");
      offset = end + 1 + Number(size) + 1;
      return { name, type: "blob", object: { oid, isTruncated: false, text: output.toString("utf8", end + 1, offset - 1) } };
    });
  };
  return {
    git, raw, attempt, store, tree, commit, blob, folder,
    /** Commits files straight to a branch, like an edit made on GitHub. */
    push(branch, files, message = "Edit on GitHub") {
      const parent = git("rev-parse", `refs/heads/${branch}`);
      const entries = Object.entries(files).map(([file, content]) => ({ path: file, content }));
      const id = commit(tree(parent, entries), [parent], message);
      git("update-ref", `refs/heads/${branch}`, id);
      return id;
    },
    remove: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

/** The parts of GitHub's API that the Worker uses. Returns [status, body]. */
function handle(repo, method, pathname, params, body) {
  const { git, attempt } = repo;
  if (pathname === "/graphql") {
    const { variables, query } = body;
    const target = (ref, read) => {
      const oid = attempt("rev-parse", "--verify", "--quiet", ref);
      return oid ? { target: { oid, ...read(oid) } } : null;
    };
    if (query.includes("query List(")) {
      const branches = git("for-each-ref", "--format=%(refname)", "refs/heads/content/").split("\n").filter(Boolean);
      return [200, { data: { repository: {
        base: target(variables.base, (oid) => ({
          articles: { object: { entries: repo.folder(oid, "content/articles") } },
          notes: { object: { entries: repo.folder(oid, "content/notes") } },
        })),
        drafts: { nodes: branches.map((ref) => ({
          name: ref.replace("refs/heads/content/", ""),
          compare: { behindBy: Number(git("rev-list", "--count", `${variables.base}..${ref}`)) },
        })) },
      } } }];
    }
    const read = (oid) => ({ file: { object: repo.blob(oid, variables.path) } });
    return [200, { data: { repository: { base: target(variables.base, read), draft: target(variables.draft, read) } } }];
  }

  const route = pathname.replace("/repos/y0dev/portfolio/", "");
  let match;
  if (method === "GET" && (match = /^git\/trees\/(\w+)$/.exec(route))) {
    const files = git("ls-tree", "-r", "--name-only", match[1]).split("\n");
    return [200, { tree: files.map((file) => ({ path: file, type: "blob" })), truncated: false }];
  }
  if (method === "GET" && (match = /^git\/commits\/(\w+)$/.exec(route))) {
    return [200, { sha: match[1], tree: { sha: git("rev-parse", `${match[1]}^{tree}`) } }];
  }
  if (method === "GET" && (match = /^compare\/(\w+)\.\.\.(\w+)$/.exec(route))) {
    const [, base, head] = match;
    const start = git("merge-base", base, head);
    const files = git("diff", "--raw", "--no-renames", "--abbrev=40", start, head).split("\n").filter(Boolean).map((line) => {
      const [info, filename] = line.split("\t");
      const [, , , sha, status] = info.split(" ");
      return { filename, sha, status: { A: "added", D: "removed" }[status] ?? "modified" };
    });
    return [200, { ahead_by: Number(git("rev-list", "--count", `${base}..${head}`)), merge_base_commit: { sha: start }, files }];
  }
  if (method === "GET" && (match = /^contents\/(.+)$/.exec(route))) {
    const sha = attempt("rev-parse", "--verify", "--quiet", `${params.get("ref")}:${match[1]}`);
    if (!sha) return [404, { message: "Not Found" }];
    return [200, { sha }, repo.raw(["cat-file", "blob", sha])];
  }
  if (method === "POST" && route === "git/blobs") return [201, { sha: repo.store(Buffer.from(body.content, body.encoding)) }];
  if (method === "POST" && route === "git/trees") return [201, { sha: repo.tree(body.base_tree, body.tree) }];
  if (method === "POST" && route === "git/commits") return [201, { sha: repo.commit(body.tree, body.parents, body.message) }];
  if (method === "POST" && route === "git/refs") {
    if (attempt("rev-parse", "--verify", "--quiet", body.ref)) return [422, { message: "Reference already exists" }];
    git("update-ref", body.ref, body.sha);
    return [201, { ref: body.ref }];
  }
  if (method === "PATCH" && (match = /^git\/(refs\/heads\/.+)$/.exec(route))) {
    if (!body.force && attempt("merge-base", "--is-ancestor", match[1], body.sha) === null) {
      return [422, { message: "Update is not a fast forward" }];
    }
    git("update-ref", match[1], body.sha);
    return [200, { ref: match[1] }];
  }
  return [404, { message: "Not Found" }];
}

export async function startFakes({ email = "me@example.com" } = {}) {
  const access = await generateKeyPair("RS256");
  const app = await generateKeyPair("RS256", { extractable: true });
  const jwks = { keys: [{ ...(await exportJWK(access.publicKey)), kid: "test", alg: "RS256" }] };
  const appKeys = createLocalJWKSet({ keys: [{ ...(await exportJWK(app.publicKey)), alg: "RS256" }] });
  const requests = [];
  const repo = createRepository();
  const hooks = {};

  const server = http.createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const send = (status, value) =>
      response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
    const bearer = request.headers.authorization?.replace("Bearer ", "");
    const { pathname, searchParams } = new URL(request.url, "http://localhost");

    if (pathname === "/cdn-cgi/access/certs") return send(200, jwks);
    requests.push({ method: request.method, path: request.url, body: body ? JSON.parse(body) : undefined });
    if (pathname === "/app/installations/2/access_tokens") {
      try {
        await jwtVerify(bearer, appKeys, { issuer: "1" });
      } catch {
        return send(401, { message: "Bad app token" });
      }
      const access = JSON.parse(body).permissions.contents;
      return send(201, { token: `${access}-token`, expires_at: new Date(Date.now() + 3_600_000).toISOString() });
    }
    const needsWrite = request.method !== "GET" && pathname !== "/graphql";
    if (bearer !== "write-token" && (needsWrite || bearer !== "read-token")) return send(403, { message: "Not allowed" });
    try {
      const parsed = body ? JSON.parse(body) : undefined;
      hooks.before?.(request.method, pathname, parsed);
      const [status, value, file] = handle(repo, request.method, decodeURIComponent(pathname), searchParams, parsed);
      if (file && request.headers.accept.includes("raw")) return response.writeHead(status).end(file);
      send(status, value);
    } catch (error) {
      send(500, { message: String(error.stderr ?? error) });
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}`;

  return {
    url,
    requests,
    repo,
    /** Set `before` to change something just before a request is handled. */
    hooks,
    close() {
      server.close();
      repo.remove();
    },
    vars: {
      SITE_URL: "https://portfolio.devdoesit17.workers.dev",
      ACCESS_TEAM_DOMAIN: url,
      ACCESS_AUD: "test-audience",
      ALLOWED_EMAIL: email,
      GITHUB_OWNER: "y0dev",
      GITHUB_REPO: "portfolio",
      GITHUB_BRANCH: "master",
      GITHUB_APP_ID: "1",
      GITHUB_INSTALLATION_ID: "2",
      GITHUB_PRIVATE_KEY: (await exportPKCS8(app.privateKey)).trim(),
      GITHUB_API: url,
    },
    /** A token like the one Access adds. Override any part to make a bad one. */
    signIn: ({ claims = {}, issuer = url, audience = "test-audience", expires = "12h", key = access.privateKey } = {}) =>
      new SignJWT({ email, ...claims })
        .setProtectedHeader({ alg: "RS256", kid: "test" })
        .setIssuer(issuer)
        .setAudience(audience)
        .setIssuedAt()
        .setExpirationTime(expires)
        .sign(key),
  };
}
