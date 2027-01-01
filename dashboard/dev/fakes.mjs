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
      if (sha === null) {
        raw(["update-index", "--index-info"], { env, input: `0 ${"0".repeat(40)}\t${file}\n` });
        continue;
      }
      raw(["update-index", "--add", "--cacheinfo", `100644,${sha ?? store(content)},${file}`], { env });
    }
    return raw(["write-tree"], { env }).toString().trim();
  };
  /** The tree after merging two commits that changed different files */
  const mergeTree = (ours, theirs) => {
    const env = { GIT_INDEX_FILE: path.join(dir, `index-${Math.random()}`) };
    raw(["read-tree", "-i", "-m", "--aggressive", git("merge-base", ours, theirs), ours, theirs], { env });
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
    /** Every branch and the commit it is on */
    refs: () => new Map(git("for-each-ref", "--format=%(refname) %(objectname)", "refs/heads/").split("\n").map((line) => line.split(" "))),
    git, raw, attempt, store, tree, mergeTree, commit, blob, folder,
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

/** Pull requests, the checks on commits, and the comment with Cloudflare's preview address. */
function createReviews(repo, url, simulate) {
  const { git, attempt } = repo;
  const pulls = [];
  const checks = {};
  const comments = {};
  const started = {};
  const head = (branch) => attempt("rev-parse", "--verify", "--quiet", `refs/heads/${branch}`);
  const run = (name, app, status, conclusion = null) => ({ name, status, conclusion, details_url: `${url}/log`, app: { slug: app } });
  const reviews = {
    pulls, checks, comments, run,
    /** What GitHub returns: the head follows its branch until the pull request is closed */
    view: (pull) => {
      if (pull.state === "open") pull.head.sha = head(pull.head.ref) ?? pull.head.sha;
      return pull;
    },
    open(branch, base, title, repository = "y0dev/portfolio") {
      const number = 101 + pulls.length;
      const pull = {
        number, title, state: "open", merged_at: null, merge_commit_sha: null, html_url: `${url}/y0dev/portfolio/pull/${number}`,
        head: { ref: branch, sha: head(branch), repo: { full_name: repository } }, base: { ref: base },
      };
      pulls.unshift(pull);
      return pull;
    },
    merge(number, { squash = false } = {}) {
      const pull = reviews.view(pulls.find((item) => item.number === number));
      const master = git("rev-parse", "refs/heads/master");
      const tree = repo.mergeTree(master, pull.head.sha);
      pull.merge_commit_sha = repo.commit(tree, squash ? [master] : [master, pull.head.sha], `Merge pull request #${number}`);
      git("update-ref", "refs/heads/master", pull.merge_commit_sha);
      Object.assign(pull, { state: "closed", merged_at: new Date().toISOString() });
      return pull.merge_commit_sha;
    },
    checksOf(sha) {
      if (!simulate) return checks[sha] ?? [];
      const seconds = (Date.now() - (started[sha] ??= Date.now())) / 1000;
      if (seconds < 3) return [];
      const at = (end) => (seconds < end ? ["in_progress"] : ["completed", "success"]);
      return [run("build", "github-actions", ...at(12)), run("Workers Builds: portfolio", "cloudflare-workers-and-pages", ...at(15))];
    },
    page(number) {
      const pull = pulls.find((item) => item.number === number);
      if (!pull) return "<p>Not found</p>";
      const text = (value) => value.replace(/[&<]/g, (c) => (c === "&" ? "&amp;" : "&lt;"));
      const button = pull.state === "open" ? '<form method="post"><button>Merge</button></form>' : "<p>Merged. Go back to the dashboard.</p>";
      return `<!doctype html><meta charset="utf-8"><title>Local stand-in for GitHub</title><h1>${text(pull.title)}</h1>
        <p>This page stands in for pull request #${number} on GitHub. Merging only changes the temporary copy.</p>${button}`;
    },
  };
  return reviews;
}

/** The permission a request needs on GitHub, as [name, level]. */
function permissionFor(method, pathname) {
  if (pathname === "/graphql") return ["contents", "read"];
  if (/\/(pulls|issues)\b/.test(pathname)) return ["pull_requests", method === "GET" ? "read" : "write"];
  if (pathname.endsWith("/check-runs")) return ["checks", "read"];
  return ["contents", method === "GET" ? "read" : "write"];
}

/** The parts of GitHub's API that the Worker uses. Returns [status, body]. */
function handle(repo, reviews, method, pathname, params, body, earlier) {
  const { git, attempt } = repo;
  if (pathname === "/graphql") {
    const { variables, query } = body;
    const refs = earlier(query.includes("query List(") ? "list" : "entry") ?? repo.refs();
    const target = (ref, read) => {
      const oid = refs.get(ref);
      return oid ? { target: { oid, ...read(oid) } } : null;
    };
    if (query.includes("query List(")) {
      const [, prefix, search = ""] = /refs\(refPrefix: "([^"]+)"(?:, query: "([^"]+)")?/.exec(query);
      const branches = [...refs.keys()].filter((ref) => ref.startsWith(prefix) && ref.slice(prefix.length).includes(search));
      // Like GitHub, which can't compare branches listed under a longer prefix
      if (branches.length && prefix !== "refs/heads/" && query.includes("compare(")) {
        return [200, { errors: [{ message: "Something went wrong while executing your query." }] }];
      }
      return [200, { data: { repository: {
        base: target(variables.base, (oid) => ({
          articles: { object: { entries: repo.folder(oid, "content/articles") } },
          notes: { object: { entries: repo.folder(oid, "content/notes") } },
        })),
        drafts: { nodes: branches.map((ref) => ({
          name: ref.slice(prefix.length),
          target: { oid: refs.get(ref) },
          pulls: { nodes: reviews.pulls
            .filter((pull) => `refs/heads/${pull.head.ref}` === ref && pull.head.repo.full_name === "y0dev/portfolio" && (pull.state === "open" || pull.merged_at))
            .map((pull) => ({ state: pull.merged_at ? "MERGED" : "OPEN", headRefOid: reviews.view(pull).head.sha })) },
          compare: { behindBy: Number(git("rev-list", "--count", `${variables.base}..${refs.get(ref)}`)) },
        })) },
      } } }];
    }
    if (query.includes("query Drafts(")) {
      const drafts = Object.entries(variables).filter(([name]) => /^[dt]\d+$/.test(name));
      return [200, { data: { repository: {
        base: target(variables.base, () => ({})),
        ...Object.fromEntries(drafts.map(([name, expression]) => {
          const at = expression.indexOf(":");
          return [name, repo.blob(expression.slice(0, at), expression.slice(at + 1)) ?? null];
        })),
      } } }];
    }
    // Like GitHub: a missing file is null, and an error as well
    const errors = [];
    const read = (side) => (oid) => {
      const object = repo.blob(oid, variables.path);
      if (object) return { file: { object } };
      errors.push({ type: "NOT_FOUND", path: ["repository", side, "target", "file"], message: `Could not resolve file for path '${variables.path}'.` });
      return { file: null };
    };
    // Asking for a commit itself is always up to date
    const draft = variables.head ? { oid: variables.head, ...read("draft")(variables.head) } : target(variables.draft, read("draft"));
    const repository = { base: target(variables.base, read("base")), draft };
    return [200, { data: { repository }, ...(errors.length && { errors }) }];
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
    const files = git("diff", "--raw", "--find-renames", "--abbrev=40", start, head).split("\n").filter(Boolean).map((line) => {
      const [info, name, newName] = line.split("\t");
      const [, , , sha, status] = info.split(" ");
      if (newName) return { filename: newName, previous_filename: name, sha, status: "renamed" };
      const filename = name;
      return { filename, sha, status: { A: "added", D: "removed" }[status] ?? "modified" };
    });
    return [200, { ahead_by: Number(git("rev-list", "--count", `${base}..${head}`)), merge_base_commit: { sha: start }, files }];
  }
  if (method === "GET" && route === "pulls") {
    const branch = params.get("head").replace("y0dev:", "");
    return [200, reviews.pulls.filter((pull) => pull.head.ref === branch && pull.base.ref === params.get("base")).map(reviews.view)];
  }
  if (method === "POST" && route === "pulls") {
    if (reviews.pulls.some((pull) => pull.state === "open" && pull.head.ref === body.head && pull.head.repo.full_name === "y0dev/portfolio")) {
      return [422, { message: "A pull request already exists" }];
    }
    return [201, reviews.open(body.head, body.base, body.title)];
  }
  if (method === "GET" && (match = /^commits\/(\w+)\/check-runs$/.exec(route))) {
    return [200, { check_runs: reviews.checksOf(match[1]) }];
  }
  if (method === "GET" && (match = /^issues\/(\d+)\/comments$/.exec(route))) return [200, reviews.comments[match[1]] ?? []];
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
  if (method === "DELETE" && (match = /^git\/(refs\/heads\/.+)$/.exec(route))) {
    if (!attempt("rev-parse", "--verify", "--quiet", match[1])) return [422, { message: "Reference does not exist" }];
    // Like GitHub, which closes the pull requests of a deleted branch
    for (const pull of reviews.pulls) if (pull.state === "open" && `refs/heads/${pull.head.ref}` === match[1]) reviews.view(pull).state = "closed";
    git("update-ref", "-d", match[1]);
    return [204];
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

export async function startFakes({ email = "me@example.com", simulateChecks = false } = {}) {
  const access = await generateKeyPair("RS256");
  const app = await generateKeyPair("RS256", { extractable: true });
  const jwks = { keys: [{ ...(await exportJWK(access.publicKey)), kid: "test", alg: "RS256" }] };
  const appKeys = createLocalJWKSet({ keys: [{ ...(await exportJWK(app.publicKey)), alg: "RS256" }] });
  const requests = [];
  const repo = createRepository();
  const hooks = {};
  let reviews;
  // How the branches were before each change, for hooks.lag
  const history = [];
  const earlier = (kind) => hooks.lag && history.find(({ until }) => until[kind] > Date.now())?.refs;

  const server = http.createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const send = (status, value) =>
      response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
    const bearer = request.headers.authorization?.replace("Bearer ", "");
    const { pathname, searchParams } = new URL(request.url, "http://localhost");

    if (pathname === "/cdn-cgi/access/certs") return send(200, jwks);
    const page = /^\/y0dev\/portfolio\/pull\/(\d+)$/.exec(pathname);
    if (page) {
      if (request.method === "POST") {
        // Other websites must not be able to press the button, even here
        if (request.headers["sec-fetch-site"] !== "same-origin") return send(403, { message: "Not allowed" });
        reviews.merge(Number(page[1]));
      }
      return response.writeHead(200, { "Content-Type": "text/html" }).end(reviews.page(Number(page[1])));
    }
    requests.push({ method: request.method, path: request.url, body: body ? JSON.parse(body) : undefined });
    if (/^\/app\/installations\/[2-5]\/access_tokens$/.test(pathname)) {
      try {
        await jwtVerify(bearer, appKeys, { issuer: "1" });
      } catch {
        return send(401, { message: "Bad app token" });
      }
      return send(201, { token: JSON.stringify(JSON.parse(body).permissions), expires_at: new Date(Date.now() + 3_600_000).toISOString() });
    }
    const [permission, level] = permissionFor(request.method, pathname);
    const allowed = bearer?.startsWith("{") ? JSON.parse(bearer)[permission] : undefined;
    if (allowed !== "write" && allowed !== level) return send(403, { message: `Needs ${permission}: ${level}` });
    try {
      const parsed = body ? JSON.parse(body) : undefined;
      hooks.before?.(request.method, pathname, parsed);
      if (hooks.lag && request.method !== "GET" && pathname.includes("/git/refs")) {
        const { list = 0, entry = 0 } = hooks.lag;
        history.push({ until: { list: Date.now() + list, entry: Date.now() + entry }, refs: repo.refs() });
      }
      const [status, value, file] = handle(repo, reviews, request.method, decodeURIComponent(pathname), searchParams, parsed, earlier);
      if (file && request.headers.accept.includes("raw")) return response.writeHead(status).end(file);
      if (status === 204) return response.writeHead(204).end();
      send(status, value);
    } catch (error) {
      send(500, { message: String(error.stderr ?? error) });
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  reviews = createReviews(repo, url, simulateChecks);

  return {
    url,
    reviews,
    requests,
    repo,
    /**
     * Set `before` to change something just before a request is handled. Set `lag` to
     * { list, entry } to keep answering with the old branches for that many ms after a change,
     * as GitHub sometimes does.
     */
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
