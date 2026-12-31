import { SignJWT, importPKCS8 } from "jose";
import type { Env } from "./env.ts";

const DEFAULT_API = "https://api.github.com";
const ASSETS = "public/assets/";

interface ContentFile {
  folder: "articles" | "notes";
  /** Filename without .md, which is also the slug */
  name: string;
  /** Git's id for this exact text, used later to detect changes made elsewhere */
  oid: string;
  text: string;
}

async function github(env: Env, path: string, token: string, body?: unknown) {
  const response = await fetch(`${env.GITHUB_API || DEFAULT_API}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "content-dashboard",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(body !== undefined && { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`GitHub returned ${response.status} for ${path}: ${(await response.text()).slice(0, 300)}`);
  }
  return response.json() as Promise<any>;
}

let cached: { key: string; token: string; expires: number } | undefined;

/** A one-hour token for this repository only, and only for reading. */
async function readToken(env: Env) {
  const key = [env.GITHUB_API, env.GITHUB_APP_ID, env.GITHUB_INSTALLATION_ID].join(" ");
  if (cached?.key === key && cached.expires > Date.now() + 5 * 60_000) return cached.token;

  // Secrets pasted as one line have \n written out
  const privateKey = await importPKCS8(env.GITHUB_PRIVATE_KEY.replace(/\\n/g, "\n"), "RS256");
  const now = Math.floor(Date.now() / 1000);
  const appToken = await new SignJWT()
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(env.GITHUB_APP_ID)
    .setIssuedAt(now - 60) // allows for clock differences
    .setExpirationTime(now + 9 * 60)
    .sign(privateKey);

  const { token, expires_at } = await github(
    env,
    `/app/installations/${encodeURIComponent(env.GITHUB_INSTALLATION_ID)}/access_tokens`,
    appToken,
    { repositories: [env.GITHUB_REPO], permissions: { contents: "read" } },
  );
  cached = { key, token, expires: Date.parse(expires_at) };
  return token as string;
}

const CONTENT_QUERY = `
  query ($owner: String!, $repo: String!, $ref: String!) {
    repository(owner: $owner, name: $repo) {
      ref(qualifiedName: $ref) {
        target {
          ... on Commit {
            oid
            articles: file(path: "content/articles") { ...files }
            notes: file(path: "content/notes") { ...files }
          }
        }
      }
    }
  }
  fragment files on TreeEntry {
    object { ... on Tree { entries { name type object { ... on Blob { oid isTruncated text } } } } }
  }`;

/** Every article and note, and the names of all assets, from one commit. */
export async function readContent(env: Env) {
  const token = await readToken(env);
  const { data, errors } = await github(env, "/graphql", token, {
    query: CONTENT_QUERY,
    variables: { owner: env.GITHUB_OWNER, repo: env.GITHUB_REPO, ref: `refs/heads/${env.GITHUB_BRANCH}` },
  });
  if (errors?.length) throw new Error(`GitHub query failed: ${JSON.stringify(errors).slice(0, 300)}`);
  const commit = data.repository?.ref?.target;
  if (!commit?.oid) throw new Error(`Branch ${env.GITHUB_BRANCH} was not found`);

  const files: ContentFile[] = [];
  for (const folder of ["articles", "notes"] as const) {
    for (const { name, type, object } of commit[folder]?.object?.entries ?? []) {
      if (type !== "blob" || !name.endsWith(".md")) continue;
      if (object.isTruncated || typeof object.text !== "string") {
        throw new Error(`GitHub didn't return all of content/${folder}/${name}`);
      }
      files.push({ folder, name: name.slice(0, -3), oid: object.oid, text: object.text });
    }
  }

  const repo = `/repos/${encodeURIComponent(env.GITHUB_OWNER)}/${encodeURIComponent(env.GITHUB_REPO)}`;
  const { tree, truncated } = await github(env, `${repo}/git/trees/${commit.oid}?recursive=1`, token);
  if (truncated) throw new Error("GitHub didn't return the full list of files");
  const assets = tree
    .filter((item: { path: string; type: string }) => item.type === "blob" && item.path.startsWith(ASSETS))
    .map((item: { path: string }) => item.path.slice(ASSETS.length));

  return { commit: commit.oid as string, files, assets: assets as string[] };
}
