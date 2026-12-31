import { SignJWT, importPKCS8 } from "jose";
import type { Env } from "./env.ts";

const DEFAULT_API = "https://api.github.com";
const ASSETS = "public/assets/";
const DRAFTS = "refs/heads/content/";

export type Folder = "articles" | "notes";

interface ContentFile {
  folder: Folder;
  /** Filename without .md, which is also the slug */
  name: string;
  text: string;
}

export interface FileVersion {
  /** Git's id for this exact text */
  oid: string;
  text: string;
}

/** An entry as it is on GitHub right now. */
export interface EntryState {
  /** The published file and the commit it was read from */
  base: { commit: string; file: FileVersion | null };
  draft: {
    head: string;
    file: FileVersion;
    /** The published version the draft started from: null if there was none */
    baseOid: string | null;
    images: { path: string; sha: string }[];
  } | null;
}

export class GitHubError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request(env: Env, path: string, token: string, init: { method?: string; body?: string; accept?: string } = {}) {
  const response = await fetch(`${env.GITHUB_API || DEFAULT_API}${path}`, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    headers: {
      Accept: init.accept ?? "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "content-dashboard",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init.body !== undefined && { "Content-Type": "application/json" }),
    },
    body: init.body,
  });
  if (!response.ok) {
    throw new GitHubError(response.status, `GitHub returned ${response.status} for ${path}: ${(await response.text()).slice(0, 300)}`);
  }
  return response;
}

async function api(env: Env, path: string, token: string, body?: unknown, method?: string): Promise<any> {
  return (await request(env, path, token, { method, body: body === undefined ? undefined : JSON.stringify(body) })).json();
}

async function query(env: Env, token: string, text: string, variables: Record<string, string>) {
  const { data, errors } = await api(env, "/graphql", token, {
    query: text,
    variables: { owner: env.GITHUB_OWNER, repo: env.GITHUB_REPO, base: `refs/heads/${env.GITHUB_BRANCH}`, ...variables },
  });
  if (errors?.length) throw new Error(`GitHub query failed: ${JSON.stringify(errors).slice(0, 300)}`);
  if (!data?.repository?.base?.target?.oid) throw new Error(`Branch ${env.GITHUB_BRANCH} was not found`);
  return data.repository;
}

const tokens = new Map<string, { token: string; expires: number }>();

/** A one-hour token for this repository only. Pages that only read never hold one that can write. */
async function getToken(env: Env, contents: "read" | "write") {
  const key = [env.GITHUB_API, env.GITHUB_APP_ID, env.GITHUB_INSTALLATION_ID, contents].join(" ");
  const cached = tokens.get(key);
  if (cached && cached.expires > Date.now() + 5 * 60_000) return cached.token;

  // Secrets pasted as one line have \n written out
  const privateKey = await importPKCS8(env.GITHUB_PRIVATE_KEY.replace(/\\n/g, "\n"), "RS256");
  const now = Math.floor(Date.now() / 1000);
  const appToken = await new SignJWT()
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(env.GITHUB_APP_ID)
    .setIssuedAt(now - 60) // allows for clock differences
    .setExpirationTime(now + 9 * 60)
    .sign(privateKey);

  const { token, expires_at } = await api(
    env,
    `/app/installations/${encodeURIComponent(env.GITHUB_INSTALLATION_ID)}/access_tokens`,
    appToken,
    { repositories: [env.GITHUB_REPO], permissions: { contents } },
  );
  tokens.set(key, { token, expires: Date.parse(expires_at) });
  return token as string;
}

const repoPath = (env: Env) => `/repos/${encodeURIComponent(env.GITHUB_OWNER)}/${encodeURIComponent(env.GITHUB_REPO)}`;
const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");
export const contentPath = (folder: Folder, name: string) => `content/${folder}/${name}.md`;
/** The only branches this app ever writes to. */
const draftRef = (folder: Folder, name: string) => `${DRAFTS}${folder}/${name}`;

function readBlob(blob: { oid: string; isTruncated: boolean; text: string | null } | null | undefined, path: string) {
  if (!blob?.oid) return null;
  if (blob.isTruncated || typeof blob.text !== "string") throw new Error(`GitHub didn't return all of ${path}`);
  return { oid: blob.oid, text: blob.text };
}

const LIST_QUERY = `
  query List($owner: String!, $repo: String!, $base: String!, $baseBranch: String!) {
    repository(owner: $owner, name: $repo) {
      base: ref(qualifiedName: $base) {
        target {
          ... on Commit {
            oid
            articles: file(path: "content/articles") { ...files }
            notes: file(path: "content/notes") { ...files }
          }
        }
      }
      drafts: refs(refPrefix: "${DRAFTS}", first: 100) {
        nodes { name compare(headRef: $baseBranch) { behindBy } }
      }
    }
  }
  fragment files on TreeEntry {
    object { ... on Tree { entries { name type object { ... on Blob { oid isTruncated text } } } } }
  }`;

async function listAssets(env: Env, token: string, commit: string): Promise<string[]> {
  const { tree, truncated } = await api(env, `${repoPath(env)}/git/trees/${commit}?recursive=1`, token);
  if (truncated) throw new Error("GitHub didn't return the full list of files");
  return tree
    .filter((item: { path: string; type: string }) => item.type === "blob" && item.path.startsWith(ASSETS))
    .map((item: { path: string }) => item.path.slice(ASSETS.length));
}

/** Every published article and note, the names of all assets, and which entries have a draft. */
export async function readContent(env: Env) {
  const token = await getToken(env, "read");
  const { base, drafts } = await query(env, token, LIST_QUERY, { baseBranch: env.GITHUB_BRANCH });
  const commit = base.target;

  const files: ContentFile[] = [];
  for (const folder of ["articles", "notes"] as const) {
    for (const { name, type, object } of commit[folder]?.object?.entries ?? []) {
      if (type !== "blob" || !name.endsWith(".md")) continue;
      files.push({ folder, name: name.slice(0, -3), text: readBlob(object, name)!.text });
    }
  }
  return {
    commit: commit.oid as string,
    files,
    assets: await listAssets(env, token, commit.oid),
    drafts: (drafts?.nodes ?? [])
      // Without commits of its own, a branch has been merged already
      .filter((ref: any) => ref.compare?.behindBy > 0 && /^(articles|notes)\/[^/]+$/.test(ref.name))
      .map((ref: any) => ref.name as string),
  };
}

const ENTRY_QUERY = `
  query Entry($owner: String!, $repo: String!, $base: String!, $draft: String!, $path: String!) {
    repository(owner: $owner, name: $repo) {
      base: ref(qualifiedName: $base) { ...version }
      draft: ref(qualifiedName: $draft) { ...version }
    }
  }
  fragment version on Ref {
    target { ... on Commit { oid file(path: $path) { object { ... on Blob { oid isTruncated text } } } } }
  }`;

async function loadEntry(env: Env, token: string, folder: Folder, name: string) {
  const path = contentPath(folder, name);
  const found = await query(env, token, ENTRY_QUERY, { draft: draftRef(folder, name), path });
  const base: EntryState["base"] = {
    commit: found.base.target.oid,
    file: readBlob(found.base.target.file?.object, path),
  };
  const head: string | undefined = found.draft?.target?.oid;
  if (!head) return { state: { base, draft: null } as EntryState, branchHead: undefined };

  // Three-dot comparison: what the draft changed since it left the published branch
  const compare = await api(env, `${repoPath(env)}/compare/${base.commit}...${head}`, token);
  if (compare.ahead_by === 0) return { state: { base, draft: null } as EntryState, branchHead: head };

  const start: string = compare.merge_base_commit.sha;
  let baseOid = base.file?.oid ?? null;
  if (start !== base.commit) {
    baseOid = await api(env, `${repoPath(env)}/contents/${encodePath(path)}?ref=${start}`, token).then(
      (file) => file.sha as string,
      (error) => {
        if (error instanceof GitHubError && error.status === 404) return null;
        throw error;
      },
    );
  }
  const file = readBlob(found.draft.target.file?.object, path) ?? base.file;
  if (!file) throw new Error(`${draftRef(folder, name)} has no ${path}`);
  const images = compare.files
    .filter((item: any) => item.status !== "removed" && item.filename.startsWith(ASSETS))
    .map((item: any) => ({ path: item.filename.slice(ASSETS.length), sha: item.sha }));
  return { state: { base, draft: { head, file, baseOid, images } } as EntryState, branchHead: head };
}

export async function readEntry(env: Env, folder: Folder, name: string) {
  return (await loadEntry(env, await getToken(env, "read"), folder, name)).state;
}

/** An image that is only on a draft, so the public site can't show it yet. */
export async function readImage(env: Env, folder: Folder, name: string, image: string) {
  const token = await getToken(env, "read");
  const ref = encodeURIComponent(draftRef(folder, name));
  const response = await request(env, `${repoPath(env)}/contents/${encodePath(ASSETS + image)}?ref=${ref}`, token, {
    accept: "application/vnd.github.raw+json",
  });
  return response.body;
}

/** Stores an image. It isn't part of any branch until a draft that uses it is saved. */
export async function storeImage(env: Env, base64: string): Promise<string> {
  const token = await getToken(env, "write");
  // Base64 needs no escaping, and skipping JSON.stringify saves time on a large string
  const body = `{"encoding":"base64","content":"${base64}"}`;
  const response = await request(env, `${repoPath(env)}/git/blobs`, token, { body });
  return ((await response.json()) as { sha: string }).sha;
}

export interface Draft {
  folder: Folder;
  name: string;
  text: string;
  images: { path: string; sha: string }[];
  /** What the editor last saw: the draft's commit, and the published file */
  head: string | null;
  baseOid: string | null;
}

export type SaveResult =
  | { outcome: "saved" | "unchanged"; state: EntryState }
  | { outcome: "conflict"; reason: "draft" | "published"; state: EntryState }
  | { outcome: "image-exists"; path: string };

/**
 * Commits the draft to its own branch. Nothing is overwritten: the editor must have seen the
 * latest draft and published version, and GitHub refuses the last step if the branch moved.
 */
export async function saveDraft(env: Env, draft: Draft): Promise<SaveResult> {
  const { folder, name, text, images } = draft;
  const token = await getToken(env, "write");
  const { state, branchHead } = await loadEntry(env, token, folder, name);
  const { base, draft: current } = state;

  if ((current?.head ?? null) !== draft.head) return { outcome: "conflict", reason: "draft", state };
  if ((base.file?.oid ?? null) !== draft.baseOid) return { outcome: "conflict", reason: "published", state };

  // The published file changed since the draft began, and the editor has dealt with it
  const catchUp = current !== null && current.baseOid !== draft.baseOid;
  if (!catchUp && images.length === 0 && text === (current?.file ?? base.file)?.text) return { outcome: "unchanged", state };

  if (images.length) {
    const taken = new Set(await listAssets(env, token, base.commit));
    for (const { path } of current?.images ?? []) taken.add(path);
    const clash = images.find(({ path }) => taken.has(path));
    if (clash) return { outcome: "image-exists", path: clash.path };
  }

  const onBase = current === null || catchUp;
  const parents = current === null ? [base.commit] : catchUp ? [current.head, base.commit] : [current.head];
  const git = `${repoPath(env)}/git`;
  const from = await api(env, `${git}/commits/${onBase ? base.commit : current.head}`, token);
  const blob = { mode: "100644", type: "blob" };
  const tree = await api(env, `${git}/trees`, token, {
    base_tree: from.tree.sha,
    tree: [
      { path: contentPath(folder, name), ...blob, content: text },
      ...[...(catchUp ? current.images : []), ...images].map(({ path, sha }) => ({ path: ASSETS + path, ...blob, sha })),
    ],
  });
  const commit = await api(env, `${git}/commits`, token, {
    message: `${base.file ? "Update" : "Add"} ${folder === "notes" ? "note" : "article"}: ${name}`,
    tree: tree.sha,
    parents,
  });

  const ref = draftRef(folder, name);
  try {
    if (branchHead) {
      await api(env, `${git}/${encodePath(ref)}`, token, { sha: commit.sha, force: false }, "PATCH");
    } else {
      await api(env, `${git}/refs`, token, { ref, sha: commit.sha });
    }
  } catch (error) {
    if (!(error instanceof GitHubError) || error.status !== 422) throw error;
    // Someone else saved in the meantime
    const latest = await loadEntry(env, token, folder, name);
    if (latest.branchHead === branchHead) throw error;
    return { outcome: "conflict", reason: "draft", state: latest.state };
  }
  return { outcome: "saved", state: (await loadEntry(env, token, folder, name)).state };
}
