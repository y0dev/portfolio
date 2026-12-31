// Stand-ins for Cloudflare Access and GitHub, for local use and tests. They serve the files
// in this checkout, so nothing here needs an account or a network connection.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SignJWT, createLocalJWKSet, exportJWK, exportPKCS8, generateKeyPair, jwtVerify } from "jose";

const root = fileURLToPath(new URL("../..", import.meta.url));
const blobId = (buffer) => createHash("sha1").update(`blob ${buffer.length}\0`).update(buffer).digest("hex");

function listTree(folder) {
  const entries = fs.readdirSync(path.join(root, "content", folder)).map((name) => {
    const buffer = fs.readFileSync(path.join(root, "content", folder, name));
    return { name, type: "blob", object: { oid: blobId(buffer), isTruncated: false, text: buffer.toString("utf8") } };
  });
  return { object: { entries } };
}

const listAssets = () =>
  execFileSync("git", ["ls-files", "-z", "public/assets"], { cwd: root, encoding: "utf8" })
    .split("\0")
    .filter(Boolean)
    .map((file) => ({ path: file, type: "blob" }));

export async function startFakes({ email = "me@example.com" } = {}) {
  const access = await generateKeyPair("RS256");
  const app = await generateKeyPair("RS256", { extractable: true });
  const jwks = { keys: [{ ...(await exportJWK(access.publicKey)), kid: "test", alg: "RS256" }] };
  const appKeys = createLocalJWKSet({ keys: [{ ...(await exportJWK(app.publicKey)), alg: "RS256" }] });
  const requests = [];
  const commit = "0".repeat(40);

  const server = http.createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const send = (status, value) =>
      response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
    const bearer = request.headers.authorization?.replace("Bearer ", "");
    const { pathname } = new URL(request.url, "http://localhost");

    if (pathname === "/cdn-cgi/access/certs") return send(200, jwks);
    requests.push({ method: request.method, path: request.url, body: body ? JSON.parse(body) : undefined });
    if (pathname === "/app/installations/2/access_tokens") {
      try {
        await jwtVerify(bearer, appKeys, { issuer: "1" });
      } catch {
        return send(401, { message: "Bad app token" });
      }
      return send(201, { token: "installation-token", expires_at: new Date(Date.now() + 3_600_000).toISOString() });
    }
    if (bearer !== "installation-token") return send(401, { message: "Bad credentials" });
    if (pathname === "/graphql") {
      const target = { oid: commit, articles: listTree("articles"), notes: listTree("notes") };
      return send(200, { data: { repository: { ref: { target } } } });
    }
    if (pathname === `/repos/y0dev/portfolio/git/trees/${commit}`) return send(200, { tree: listAssets(), truncated: false });
    send(404, { message: "Not Found" });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}`;

  return {
    url,
    requests,
    close: () => server.close(),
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
