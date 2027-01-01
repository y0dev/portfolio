import { SignJWT, importPKCS8 } from "jose";
import { validateEntry } from "../../scripts/content/core.mjs";
import type { Env } from "./env.ts";
import { findReview, readBuild } from "./reviews.ts";
import type { Build, Review } from "./reviews.ts";

const DEFAULT_API = "https://api.github.com";
const ASSETS = "public/assets/";
const DRAFTS = "content/";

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
  /** Set when the entry's branch deletes the published file. There is no draft then. */
  removal: { head: string } | null;
  /** The pull request for this draft, or the one that published the entry last */
  review: Review | null;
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

export async function api(env: Env, path: string, token: string, body?: unknown, method?: string): Promise<any> {
  return (await request(env, path, token, { method, body: body === undefined ? undefined : JSON.stringify(body) })).json();
}

async function query(env: Env, token: string, text: string, variables: Record<string, string>) {
  const { data, errors } = await api(env, "/graphql", token, {
    query: text,
    variables: { owner: env.GITHUB_OWNER, repo: env.GITHUB_REPO, base: `refs/heads/${env.GITHUB_BRANCH}`, ...variables },
  });
  // A file that doesn't exist (yet) is null in the data, and also reported as an error
  const failed = errors?.filter((error: any) => !(error.type === "NOT_FOUND" && error.path?.at(-1) === "file"));
  if (failed?.length) throw new Error(`GitHub query failed: ${JSON.stringify(failed).slice(0, 300)}`);
  if (!data?.repository?.base?.target?.oid) throw new Error(`Branch ${env.GITHUB_BRANCH} was not found`);
  return data.repository;
}

const tokens = new Map<string, { token: string; expires: number }>();

/** What each kind of request may do on GitHub, and nothing more. */
const PERMISSIONS = {
  read: { contents: "read", pull_requests: "read", checks: "read" },
  save: { contents: "write", pull_requests: "read" },
  publish: { contents: "read", pull_requests: "write" },
};

/** A one-hour token for this repository only. */
async function getToken(env: Env, purpose: keyof typeof PERMISSIONS) {
  const key = [env.GITHUB_API, env.GITHUB_APP_ID, env.GITHUB_INSTALLATION_ID, purpose].join(" ");
  const cached = tokens.get(key);
  if (cached && cached.expires > Date.now() + 5 * 60_000) return cached.token;

  // Secrets pasted as one line have \n written out, and Windows PowerShell puts an invisible
  // character (U+FEFF) in front of piped text, which trim() removes
  const privateKey = await importPKCS8(env.GITHUB_PRIVATE_KEY.replace(/\\n/g, "\n").trim(), "RS256");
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
    { repositories: [env.GITHUB_REPO], permissions: PERMISSIONS[purpose] },
  );
  tokens.set(key, { token, expires: Date.parse(expires_at) });
  return token as string;
}

export const repoPath = (env: Env) => `/repos/${encodeURIComponent(env.GITHUB_OWNER)}/${encodeURIComponent(env.GITHUB_REPO)}`;
const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");
export const contentPath = (folder: Folder, name: string) => `content/${folder}/${name}.md`;
/** The only branches this app ever writes to. */
const draftBranch = (folder: Folder, name: string) => `content/${folder}/${name}`;
const draftRef = (folder: Folder, name: string) => `refs/heads/${draftBranch(folder, name)}`;

function readBlob(blob: { oid: string; isTruncated: boolean; text: string | null } | null | undefined, path: string) {
  if (!blob?.oid) return null;
  if (blob.isTruncated || typeof blob.text !== "string") throw new Error(`GitHub didn't return all of ${path}`);
  return { oid: blob.oid, text: blob.text };
}

// GitHub fails when `compare` is used on branches listed under a longer prefix than refs/heads/,
// so this searches by name instead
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
      drafts: refs(refPrefix: "refs/heads/", query: "${DRAFTS}", first: 100) {
        nodes {
          name
          target { oid }
          compare(headRef: $baseBranch) { behindBy }
          pulls: associatedPullRequests(
            first: 5, baseRefName: $baseBranch, states: [OPEN, MERGED], orderBy: { field: CREATED_AT, direction: DESC }
          ) { nodes { state headRefOid } }
        }
      }
    }
  }
  fragment files on TreeEntry {
    object { ... on Tree { entries { name type object { ... on Blob { oid isTruncated text } } } } }
  }`;

/** The files of these drafts, all in one request, and the drafts that don't have theirs. */
async function readDrafts(env: Env, token: string, drafts: { id: string; oid: string }[]) {
  const draftFiles: ContentFile[] = [];
  const without: string[] = [];
  if (!drafts.length) return { draftFiles, without };
  const found = await query(
    env,
    token,
    `query Drafts($owner: String!, $repo: String!, $base: String!, ${drafts.map((_, i) => `$d${i}: String!`).join(", ")}) {
      repository(owner: $owner, name: $repo) {
        base: ref(qualifiedName: $base) { target { oid } }
        ${drafts.map((_, i) => `d${i}: object(expression: $d${i}) { ... on Blob { isTruncated text } }`).join("\n")}
      }
    }`,
    Object.fromEntries(drafts.map(({ id, oid }, i) => [`d${i}`, `${oid}:content/${id}.md`])),
  );
  drafts.forEach(({ id }, i) => {
    const blob = found[`d${i}`];
    const [folder, name] = id.split("/") as [Folder, string];
    if (blob === null) without.push(id);
    else if (typeof blob?.text === "string" && !blob.isTruncated) draftFiles.push({ folder, name, text: blob.text });
  });
  return { draftFiles, without };
}

async function listFiles(env: Env, token: string, commit: string): Promise<string[]> {
  const { tree, truncated } = await api(env, `${repoPath(env)}/git/trees/${commit}?recursive=1`, token);
  if (truncated) throw new Error("GitHub didn't return the full list of files");
  return tree.filter((item: { type: string }) => item.type === "blob").map((item: { path: string }) => item.path);
}

const assetsIn = (files: string[]) => files.filter((path) => path.startsWith(ASSETS)).map((path) => path.slice(ASSETS.length));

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
  const branches = (drafts?.nodes ?? []).filter(
    ({ name, target, compare, pulls }: any) =>
      /^content\/(articles|notes)\/[^/]+$/.test(name) &&
      // Without commits of its own, a branch has been merged already. A squashed merge leaves
      // its commits behind, but then the merged pull request ends where the branch does.
      compare?.behindBy > 0 &&
      !pulls.nodes.some((pull: any) => pull.state === "MERGED" && pull.headRefOid === target.oid),
  );
  const entryName = (ref: any): string => ref.name.slice(DRAFTS.length);
  const [paths, { draftFiles, without }] = await Promise.all([
    listFiles(env, token, commit.oid),
    readDrafts(env, token, branches.map((ref: any) => ({ id: entryName(ref), oid: ref.target.oid }))),
  ]);
  // Published, but not on its branch: that branch deletes it
  const removals = without.filter((id) => files.some((file) => id === `${file.folder}/${file.name}`));
  return {
    commit: commit.oid as string,
    files,
    assets: assetsIn(paths),
    /** The same entries as `drafts`, as they are in the draft */
    draftFiles,
    drafts: branches.map(entryName).filter((id: string) => !removals.includes(id)),
    /** Entries waiting to be deleted */
    removals,
    /** Drafts with an open pull request */
    inReview: branches.filter((ref: any) => ref.pulls.nodes.some((pull: any) => pull.state === "OPEN")).map(entryName),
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

interface Loaded {
  state: EntryState;
  /** Where the entry's branch is now, also when it holds nothing new */
  branchHead: string | undefined;
  /** The branch was squashed or rebased into the published one, so its commits aren't part of that */
  leftover: boolean;
}

async function loadEntry(env: Env, token: string, folder: Folder, name: string): Promise<Loaded> {
  const path = contentPath(folder, name);
  const found = await query(env, token, ENTRY_QUERY, { draft: draftRef(folder, name), path });
  const base: EntryState["base"] = {
    commit: found.base.target.oid,
    file: readBlob(found.base.target.file?.object, path),
  };
  const head: string | undefined = found.draft?.target?.oid;
  const review = await findReview(env, token, draftBranch(folder, name), head);
  if (!head) return { state: { base, draft: null, removal: null, review }, branchHead: undefined, leftover: false };

  // Three-dot comparison: what the draft changed since it left the published branch
  const compare = await api(env, `${repoPath(env)}/compare/${base.commit}...${head}`, token);
  if (compare.ahead_by === 0 || review?.state === "merged") {
    return { state: { base, draft: null, removal: null, review }, branchHead: head, leftover: compare.ahead_by > 0 };
  }

  const own = readBlob(found.draft.target.file?.object, path);
  if (!own && compare.files.some((item: any) => item.filename === path && item.status === "removed")) {
    return { state: { base, draft: null, removal: { head }, review }, branchHead: head, leftover: true };
  }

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
  const file = own ?? base.file;
  if (!file) throw new Error(`${draftRef(folder, name)} has no ${path}`);
  const images = compare.files
    .filter((item: any) => item.status !== "removed" && item.filename.startsWith(ASSETS))
    .map((item: any) => ({ path: item.filename.slice(ASSETS.length), sha: item.sha }));
  return { state: { base, draft: { head, file, baseOid, images }, removal: null, review }, branchHead: head, leftover: false };
}

export async function readEntry(env: Env, folder: Folder, name: string): Promise<EntryState & { build: Build | null }> {
  const token = await getToken(env, "read");
  const { state } = await loadEntry(env, token, folder, name);
  return { ...state, build: state.review && (await readBuild(env, token, state.review)) };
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
  const token = await getToken(env, "save");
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
  | { outcome: "image-exists"; path: string }
  | { outcome: "removing" };

interface Change {
  folder: Folder;
  name: string;
  message: string;
  /** The commit whose files it starts from */
  from: string;
  parents: string[];
  files: Record<string, unknown>[];
  /** Where the entry's branch is now, if it exists */
  branchHead: string | undefined;
}

/** Commits to the entry's own branch. Returns the newer state instead if the branch moved meanwhile. */
async function commitChange(env: Env, token: string, { folder, name, message, from, parents, files, branchHead }: Change): Promise<EntryState | null> {
  const git = `${repoPath(env)}/git`;
  const start = await api(env, `${git}/commits/${from}`, token);
  const tree = await api(env, `${git}/trees`, token, {
    base_tree: start.tree.sha,
    tree: files.map((file) => ({ mode: "100644", type: "blob", ...file })),
  });
  const commit = await api(env, `${git}/commits`, token, { message, tree: tree.sha, parents });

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
    return latest.state;
  }
  return null;
}

/**
 * Commits the draft to its own branch. Nothing is overwritten: the editor must have seen the
 * latest draft and published version, and GitHub refuses the last step if the branch moved.
 */
export async function saveDraft(env: Env, draft: Draft): Promise<SaveResult> {
  const { folder, name, text, images } = draft;
  const token = await getToken(env, "save");
  const { state, branchHead, leftover } = await loadEntry(env, token, folder, name);
  const { base, draft: current } = state;

  if (state.removal) return { outcome: "removing" };
  if ((current?.head ?? null) !== draft.head) return { outcome: "conflict", reason: "draft", state };
  if ((base.file?.oid ?? null) !== draft.baseOid) return { outcome: "conflict", reason: "published", state };

  // The published file changed since the draft began, and the editor has dealt with it
  const catchUp = current !== null && current.baseOid !== draft.baseOid;
  if (!catchUp && images.length === 0 && text === (current?.file ?? base.file)?.text) return { outcome: "unchanged", state };

  if (images.length) {
    const taken = new Set(assetsIn(await listFiles(env, token, base.commit)));
    for (const { path } of current?.images ?? []) taken.add(path);
    const clash = images.find(({ path }) => taken.has(path));
    if (clash) return { outcome: "image-exists", path: clash.path };
  }

  const onBase = current === null || catchUp;
  // Building on a leftover branch keeps this an ordinary update, without forcing
  const parents =
    current === null ? [base.commit, ...(leftover ? [branchHead!] : [])] : catchUp ? [current.head, base.commit] : [current.head];
  const moved = await commitChange(env, token, {
    folder,
    name,
    message: `${base.file ? "Update" : "Add"} ${folder === "notes" ? "note" : "article"}: ${name}`,
    from: onBase ? base.commit : current.head,
    parents,
    files: [
      { path: contentPath(folder, name), content: text },
      ...[...(catchUp ? current.images : []), ...images].map(({ path, sha }) => ({ path: ASSETS + path, sha })),
    ],
    branchHead,
  });
  if (moved) return { outcome: "conflict", reason: "draft", state: moved };
  return { outcome: "saved", state: (await loadEntry(env, token, folder, name)).state };
}

export type PublishResult =
  | { outcome: "open"; state: EntryState }
  | { outcome: "conflict"; reason: "draft" | "published"; state: EntryState }
  | { outcome: "invalid"; errors: string[] };

/** Opens a pull request for the draft as saved on GitHub. Merging it is up to you, on GitHub. */
export async function publishDraft(env: Env, folder: Folder, name: string, head: string): Promise<PublishResult> {
  const token = await getToken(env, "publish");
  const { state } = await loadEntry(env, token, folder, name);
  const { base, draft, review } = state;
  if (draft?.head !== head) return { outcome: "conflict", reason: "draft", state };
  if (review) return { outcome: "open", state };
  if ((base.file?.oid ?? null) !== draft.baseOid) return { outcome: "conflict", reason: "published", state };

  // The same check as the site build, on what the published branch will hold after merging
  const files = new Set(await listFiles(env, token, base.commit));
  for (const { path } of draft.images) files.add(ASSETS + path);
  const other = contentPath(folder === "notes" ? "articles" : "notes", name);
  const { data, errors } = validateEntry(draft.file.text, {
    folder,
    filename: name,
    assetExists: (image) => files.has(ASSETS + image),
    slugOwner: () => (files.has(other) ? other : undefined),
  });
  if (errors.length) return { outcome: "invalid", errors };

  const type = folder === "notes" ? "note" : "article";
  const opened = await openPull(env, token, folder, name, {
    title: `${base.file ? "Update" : "Add"} ${type}: ${data.title}`,
    body: `${base.file ? "Updates" : "Adds"} \`${contentPath(folder, name)}\`. Merging this publishes it at ${pageUrl(env, folder, name)}`,
  });
  return { outcome: "open", state: opened };
}

const pageUrl = (env: Env, folder: Folder, name: string) => new URL(`/${folder === "notes" ? "note" : "article"}/${name}/`, env.SITE_URL).href;

async function openPull(env: Env, token: string, folder: Folder, name: string, { title, body }: { title: string; body: string }) {
  let refused: GitHubError | undefined;
  try {
    await api(env, `${repoPath(env)}/pulls`, token, {
      title: title.slice(0, 200),
      head: draftBranch(folder, name),
      base: env.GITHUB_BRANCH,
      body,
      maintainer_can_modify: false,
    });
  } catch (error) {
    // Another tab may have opened one a moment ago
    if (!(error instanceof GitHubError) || error.status !== 422) throw error;
    refused = error;
  }
  const { state } = await loadEntry(env, token, folder, name);
  if (refused && state.review?.state !== "open") throw refused;
  return state;
}

export type DiscardResult = { outcome: "discarded" } | { outcome: "conflict"; reason: "draft"; state: EntryState };

/**
 * Deletes the entry's branch: its draft, or the plan to delete the entry. GitHub closes its pull
 * request. The published version isn't touched.
 */
export async function discardDraft(env: Env, folder: Folder, name: string, head: string): Promise<DiscardResult> {
  const token = await getToken(env, "save");
  const { state } = await loadEntry(env, token, folder, name);
  if ((state.draft ?? state.removal)?.head !== head) return { outcome: "conflict", reason: "draft", state };
  await request(env, `${repoPath(env)}/git/${encodePath(draftRef(folder, name))}`, token, { method: "DELETE" });
  return { outcome: "discarded" };
}

export type RemoveResult = { outcome: "open"; state: EntryState } | { outcome: "conflict"; reason: "draft" | "published"; state: EntryState };

/** Opens a pull request that deletes a published entry. It stays online until you merge that. */
export async function removeEntry(env: Env, folder: Folder, name: string, baseOid: string): Promise<RemoveResult> {
  const token = await getToken(env, "save");
  const { state, branchHead, leftover } = await loadEntry(env, token, folder, name);
  const { base, draft, removal, review } = state;
  if (base.file?.oid !== baseOid) return { outcome: "conflict", reason: "published", state };
  // A draft has to be discarded first, so that it can't get lost along the way
  if (draft) return { outcome: "conflict", reason: "draft", state };
  if (removal && review) return { outcome: "open", state };

  const type = folder === "notes" ? "note" : "article";
  const path = contentPath(folder, name);
  if (!removal) {
    const moved = await commitChange(env, token, {
      folder,
      name,
      message: `Delete ${type}: ${name}`,
      from: base.commit,
      parents: [base.commit, ...(leftover ? [branchHead!] : [])],
      files: [{ path, sha: null }],
      branchHead,
    });
    if (moved) return { outcome: "conflict", reason: "draft", state: moved };
  }
  const opened = await openPull(env, await getToken(env, "publish"), folder, name, {
    title: `Delete ${type}: ${name}`,
    body: `Deletes \`${path}\`. Merging this takes ${pageUrl(env, folder, name)} offline, and links to it will stop working.`,
  });
  return { outcome: "open", state: opened };
}
