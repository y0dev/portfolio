import { SignJWT, importPKCS8 } from "jose";
import { FOLDERS, validateEntry } from "../../scripts/content/core.mjs";
import { changeSlug, changeType } from "../../scripts/content/edit.mjs";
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
    /**
     * Set when the draft changes the type of a published entry, so it also deletes the file in the
     * other folder: that file's version when the draft began, and now
     */
    moved: { from: string; now: string | null } | null;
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
const otherFolder = (folder: Folder): Folder => (folder === "notes" ? "articles" : "notes");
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

interface ListedDraft {
  id: string;
  oid: string;
  /** The published entry with the same name in the other folder, if there is one */
  twin?: string;
}

/**
 * The files of these drafts, all in one request, the drafts that don't have theirs, and those
 * that deleted their twin because they changed its type.
 */
async function readDrafts(env: Env, token: string, drafts: ListedDraft[]) {
  const draftFiles: ContentFile[] = [];
  const without: string[] = [];
  const moves: string[] = [];
  if (!drafts.length) return { draftFiles, without, moves };
  // As [name in the query, file on a commit]
  const wanted = drafts.flatMap(({ id, oid, twin }, i) => [
    [`d${i}`, `${oid}:content/${id}.md`],
    ...(twin ? [[`t${i}`, `${oid}:content/${twin}.md`]] : []),
  ]);
  const found = await query(
    env,
    token,
    `query Drafts($owner: String!, $repo: String!, $base: String!, ${wanted.map(([key]) => `$${key}: String!`).join(", ")}) {
      repository(owner: $owner, name: $repo) {
        base: ref(qualifiedName: $base) { target { oid } }
        ${wanted.map(([key]) => `${key}: object(expression: $${key}) { ... on Blob { isTruncated text } }`).join("\n")}
      }
    }`,
    Object.fromEntries(wanted),
  );
  drafts.forEach(({ id, twin }, i) => {
    const blob = found[`d${i}`];
    const [folder, name] = id.split("/") as [Folder, string];
    if (blob === null) without.push(id);
    else if (typeof blob?.text === "string" && !blob.isTruncated) draftFiles.push({ folder, name, text: blob.text });
    if (blob && twin && found[`t${i}`] === null) moves.push(id);
  });
  return { draftFiles, without, moves };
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
  const published = new Set(files.map((file) => `${file.folder}/${file.name}`));
  const listed = branches.map((ref: any): ListedDraft => {
    const id = entryName(ref);
    const [folder, name] = id.split("/") as [Folder, string];
    const twin = `${otherFolder(folder)}/${name}`;
    return { id, oid: ref.target.oid, ...(published.has(twin) && { twin }) };
  });
  const [paths, { draftFiles, without, moves }] = await Promise.all([
    listFiles(env, token, commit.oid),
    readDrafts(env, token, listed),
  ]);
  // Published, but not on its branch: that branch deletes it
  const removals = without.filter((id) => published.has(id));
  return {
    commit: commit.oid as string,
    files,
    assets: assetsIn(paths),
    /** The same entries as `drafts`, as they are in the draft */
    draftFiles,
    drafts: branches.map(entryName).filter((id: string) => !removals.includes(id)),
    /** Entries waiting to be deleted */
    removals,
    /** Drafts that change the type of an entry published in the other folder */
    moves,
    /** Drafts with an open pull request */
    inReview: branches.filter((ref: any) => ref.pulls.nodes.some((pull: any) => pull.state === "OPEN")).map(entryName),
  };
}

/** `draft` is the entry's branch, or a commit that is known to be the latest one on it. */
const entryQuery = (variable: string, draft: string) => `
  query Entry($owner: String!, $repo: String!, $base: String!, ${variable}, $path: String!) {
    repository(owner: $owner, name: $repo) {
      base: ref(qualifiedName: $base) { target { ...version } }
      draft: ${draft}
    }
  }
  fragment version on Commit { oid file(path: $path) { object { ... on Blob { oid isTruncated text } } } }`;
const BRANCH_QUERY = entryQuery("$draft: String!", "ref(qualifiedName: $draft) { target { ...version } }");
const COMMIT_QUERY = entryQuery("$head: GitObjectID!", "object(oid: $head) { ...version }");

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Loaded {
  state: EntryState;
  /** Where the entry's branch is now, also when it holds nothing new */
  branchHead: string | undefined;
  /** The branch was squashed or rebased into the published one, so its commits aren't part of that */
  leftover: boolean;
  /** The published branch has moved on since the draft began, and it is safe to build the draft on that again */
  outdated?: boolean;
}

/** Git's id for a file on a commit, or null if it isn't there. */
const versionAt = (env: Env, token: string, path: string, commit: string): Promise<string | null> =>
  api(env, `${repoPath(env)}/contents/${encodePath(path)}?ref=${commit}`, token).then(
    (file) => file.sha,
    (error) => {
      if (error instanceof GitHubError && error.status === 404) return null;
      throw error;
    },
  );

/**
 * For a moment after a change, GitHub may still answer with the branch as it was. Pass the commit
 * that was just put on it as `latest` to get that one for sure.
 */
async function loadEntry(env: Env, token: string, folder: Folder, name: string, latest?: string): Promise<Loaded> {
  const path = contentPath(folder, name);
  const found = latest
    ? await query(env, token, COMMIT_QUERY, { head: latest, path })
    : await query(env, token, BRANCH_QUERY, { draft: draftRef(folder, name), path });
  if (latest && !found.draft) throw new Error(`GitHub didn't return the new commit of ${path}`);
  const base: EntryState["base"] = {
    commit: found.base.target.oid,
    file: readBlob(found.base.target.file?.object, path),
  };
  const version = latest ? found.draft : found.draft?.target;
  const head: string | undefined = version?.oid;
  const review = await findReview(env, token, draftBranch(folder, name), head);
  if (!head) return { state: { base, draft: null, removal: null, review }, branchHead: undefined, leftover: false };

  // Three-dot comparison: what the draft changed since it left the published branch
  const compare = await api(env, `${repoPath(env)}/compare/${base.commit}...${head}`, token);
  if (compare.ahead_by === 0 || review?.state === "merged") {
    return { state: { base, draft: null, removal: null, review }, branchHead: head, leftover: compare.ahead_by > 0 };
  }

  const own = readBlob(version.file?.object, path);
  if (!own && compare.files.some((item: any) => item.filename === path && item.status === "removed")) {
    return { state: { base, draft: null, removal: { head }, review }, branchHead: head, leftover: true };
  }

  const start: string = compare.merge_base_commit.sha;
  let baseOid = base.file?.oid ?? null;
  if (start !== base.commit) {
    baseOid = await versionAt(env, token, path, start);
  }
  // GitHub reports a moved file as renamed, unless too much of it changed
  const twin = contentPath(otherFolder(folder), name);
  const left = compare.files.some((item: any) => (item.status === "removed" ? item.filename : item.previous_filename) === twin);
  const from = left ? await versionAt(env, token, twin, start) : null;
  const moved = from ? { from, now: start === base.commit ? from : await versionAt(env, token, twin, base.commit) } : null;
  const file = own ?? base.file;
  if (!file) throw new Error(`${draftRef(folder, name)} has no ${path}`);
  const images = compare.files
    .filter((item: any) => item.status !== "removed" && item.filename.startsWith(ASSETS))
    .map((item: any) => ({ path: item.filename.slice(ASSETS.length), sha: item.sha }));
  // Not if the branch also changed something else, which would get lost
  const outdated =
    start !== base.commit &&
    (!moved || moved.now === moved.from) &&
    compare.files.every((item: any) =>
      item.filename === path
        ? (item.previous_filename ?? twin) === twin
        : item.filename === twin ? item.status === "removed" : item.status === "added" && item.filename.startsWith(ASSETS),
    );
  return { state: { base, draft: { head, file, baseOid, images, moved }, removal: null, review }, branchHead: head, leftover: false, outdated };
}

/** Like loadEntry, but when this isn't the draft the editor saw last, makes sure that GitHub isn't just late. */
async function loadSeen(env: Env, token: string, folder: Folder, name: string, head: string | null): Promise<Loaded> {
  for (let tries = 4; ; tries--) {
    const loaded = await loadEntry(env, token, folder, name);
    const { draft, removal } = loaded.state;
    if (((draft ?? removal)?.head ?? null) === head || tries === 1) return loaded;
    await pause(500);
  }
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

/** Commits to the entry's own branch. Returns the new commit, or the newer state if the branch moved meanwhile. */
async function commitChange(env: Env, token: string, { folder, name, message, from, parents, files, branchHead }: Change): Promise<{ commit: string; newer?: undefined } | { newer: EntryState }> {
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
    return { newer: latest.state };
  }
  return { commit: commit.sha };
}

/**
 * Commits the draft to its own branch. Nothing is overwritten: the editor must have seen the
 * latest draft and published version, and GitHub refuses the last step if the branch moved.
 */
export async function saveDraft(env: Env, draft: Draft): Promise<SaveResult> {
  const { folder, name, text, images } = draft;
  const token = await getToken(env, "save");
  const { state, branchHead, leftover, outdated } = await loadSeen(env, token, folder, name, draft.head);
  const { base, draft: current } = state;

  if (state.removal) return { outcome: "removing" };
  if ((current?.head ?? null) !== draft.head) return { outcome: "conflict", reason: "draft", state };
  if ((base.file?.oid ?? null) !== draft.baseOid) return { outcome: "conflict", reason: "published", state };

  // The published file changed since the draft began, and the editor has dealt with it
  const catchUp = current !== null && current.baseOid !== draft.baseOid;
  if (!catchUp && images.length === 0 && text === (current?.file ?? base.file)?.text) return { outcome: "unchanged", state };

  const own = current?.images ?? [];
  const taken = new Set(images.length || (outdated && own.length) ? assetsIn(await listFiles(env, token, base.commit)) : []);
  // Cloudflare builds the branch as it is, so an old one would miss what the site got since, such as
  // new icons. An image that was published under the same name meanwhile is left for the merge to report.
  const renew = catchUp || (!!outdated && !own.some(({ path }) => taken.has(path)));
  const clash = images.find(({ path }) => taken.has(path) || own.some((image) => image.path === path));
  if (clash) return { outcome: "image-exists", path: clash.path };

  const onBase = current === null || renew;
  // Building on a leftover branch keeps this an ordinary update, without forcing
  const parents =
    current === null ? [base.commit, ...(leftover ? [branchHead!] : [])] : renew ? [current.head, base.commit] : [current.head];
  const saved = await commitChange(env, token, {
    folder,
    name,
    message: `${base.file ? "Update" : "Add"} ${folder === "notes" ? "note" : "article"}: ${name}`,
    from: onBase ? base.commit : current.head,
    parents,
    files: [
      { path: contentPath(folder, name), content: text },
      ...(renew && current?.moved?.now ? [{ path: contentPath(otherFolder(folder), name), sha: null }] : []),
      ...[...(renew ? own : []), ...images].map(({ path, sha }) => ({ path: ASSETS + path, sha })),
    ],
    branchHead,
  });
  if (saved.newer) return { outcome: "conflict", reason: "draft", state: saved.newer };
  return { outcome: "saved", state: (await loadEntry(env, token, folder, name, saved.commit)).state };
}

export type PublishResult =
  | { outcome: "open"; state: EntryState }
  | { outcome: "conflict"; reason: "draft" | "published"; state: EntryState }
  | { outcome: "invalid"; errors: string[] };

const TWIN_CHANGED = "the published version changed on GitHub after you changed the type. Copy your text, discard this draft, and start again from the published version";

/** Opens a pull request for the draft as saved on GitHub. Merging it is up to you, on GitHub. */
export async function publishDraft(env: Env, folder: Folder, name: string, head: string): Promise<PublishResult> {
  const token = await getToken(env, "publish");
  const { state } = await loadSeen(env, token, folder, name, head);
  const { base, draft, review } = state;
  if (draft?.head !== head) return { outcome: "conflict", reason: "draft", state };
  if (review) return { outcome: "open", state };
  if ((base.file?.oid ?? null) !== draft.baseOid) return { outcome: "conflict", reason: "published", state };

  if (draft.moved && draft.moved.now !== draft.moved.from) return { outcome: "invalid", errors: [TWIN_CHANGED] };

  // The same check as the site build, on what the published branch will hold after merging
  const files = new Set(await listFiles(env, token, base.commit));
  for (const { path } of draft.images) files.add(ASSETS + path);
  const other = contentPath(otherFolder(folder), name);
  if (draft.moved) files.delete(other);
  const { data, errors } = validateEntry(draft.file.text, {
    folder,
    filename: name,
    assetExists: (image) => files.has(ASSETS + image),
    slugOwner: () => (files.has(other) ? other : undefined),
  });
  if (errors.length) return { outcome: "invalid", errors };

  const type = folder === "notes" ? "note" : "article";
  const opened = await openPull(env, token, folder, name, head, {
    title: `${draft.moved ? "Change to" : base.file ? "Update" : "Add"} ${type}: ${data.title}`,
    body: draft.moved
      ? `Moves \`${other}\` to \`${contentPath(folder, name)}\`. Merging this publishes it at ${pageUrl(env, folder, name)} and takes ${pageUrl(env, otherFolder(folder), name)} offline, so links to that will stop working.`
      : `${base.file ? "Updates" : "Adds"} \`${contentPath(folder, name)}\`. Merging this publishes it at ${pageUrl(env, folder, name)}`,
  });
  return { outcome: "open", state: opened };
}

const pageUrl = (env: Env, folder: Folder, name: string) => new URL(`/${folder === "notes" ? "note" : "article"}/${name}/`, env.SITE_URL).href;

async function openPull(env: Env, token: string, folder: Folder, name: string, head: string, { title, body }: { title: string; body: string }) {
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
  const { state } = await loadEntry(env, token, folder, name, head);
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
  const { state } = await loadSeen(env, token, folder, name, head);
  if ((state.draft ?? state.removal)?.head !== head) return { outcome: "conflict", reason: "draft", state };
  await request(env, `${repoPath(env)}/git/${encodePath(draftRef(folder, name))}`, token, { method: "DELETE" });
  // The dashboard may open the published version next, so wait until the draft is gone for readers too
  await loadSeen(env, token, folder, name, null);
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
  let head = removal?.head;
  if (!head) {
    const removed = await commitChange(env, token, {
      folder,
      name,
      message: `Delete ${type}: ${name}`,
      from: base.commit,
      parents: [base.commit, ...(leftover ? [branchHead!] : [])],
      files: [{ path, sha: null }],
      branchHead,
    });
    if (removed.newer) return { outcome: "conflict", reason: "draft", state: removed.newer };
    head = removed.commit;
  }
  const opened = await openPull(env, await getToken(env, "publish"), folder, name, head, {
    title: `Delete ${type}: ${name}`,
    body: `Deletes \`${path}\`. Merging this takes ${pageUrl(env, folder, name)} offline, and links to it will stop working.`,
  });
  return { outcome: "open", state: opened };
}

export type MoveResult =
  /** What it is at its new place */
  | { outcome: "moved"; state: EntryState }
  | { outcome: "conflict"; reason: "draft" | "published"; state: EntryState }
  | { outcome: "blocked"; error: string };

/**
 * Turns an article into a note or the other way around, as a draft in the other folder. A
 * published entry stays as it is until that draft's pull request is merged.
 */
export async function moveEntry(env: Env, folder: Folder, name: string, head: string | null, baseOid: string | null): Promise<MoveResult> {
  const token = await getToken(env, "save");
  const target = otherFolder(folder);
  const [{ state }, other] = await Promise.all([loadSeen(env, token, folder, name, head), loadEntry(env, token, target, name)]);
  const { base, draft } = state;
  if (state.removal) return { outcome: "blocked", error: "This entry is waiting to be deleted. Choose to keep it first." };
  if ((draft?.head ?? null) !== head) return { outcome: "conflict", reason: "draft", state };
  if ((base.file?.oid ?? null) !== baseOid || (draft && draft.baseOid !== baseOid)) return { outcome: "conflict", reason: "published", state };
  const file = draft?.file ?? base.file;
  if (!file) return { outcome: "conflict", reason: "draft", state };

  const type = FOLDERS[target];
  if (other.state.draft || other.state.removal) return { outcome: "blocked", error: `There already is a draft of ${type === "note" ? "a note" : "an article"} with this address.` };
  const theirs = other.state.base.file;
  // Changing the type back is fine, as long as the published version is the one it came from
  if (theirs && !draft?.moved) return { outcome: "blocked", error: `There already is ${type === "note" ? "a note" : "an article"} with this address.` };
  if (theirs && theirs.oid !== draft!.moved!.from) return { outcome: "blocked", error: `Not possible: ${TWIN_CHANGED}.` };

  let text: string;
  try {
    text = changeType(file.text, type);
  } catch (error) {
    return { outcome: "blocked", error: `The type can't be changed: ${(error as Error).message}` };
  }
  const images = draft?.images ?? [];
  let result = other.state;
  // Back to exactly what is published: then no draft is needed at all
  if (text !== theirs?.text || images.length) {
    const changed = await commitChange(env, token, {
      folder: target,
      name,
      message: `Change to ${type}: ${name}`,
      from: base.commit,
      parents: [base.commit, ...(other.leftover ? [other.branchHead!] : [])],
      files: [
        { path: contentPath(target, name), content: text },
        ...(base.file ? [{ path: contentPath(folder, name), sha: null }] : []),
        ...images.map(({ path, sha }) => ({ path: ASSETS + path, sha })),
      ],
      branchHead: other.branchHead,
    });
    if (changed.newer) return { outcome: "blocked", error: `A draft of this ${type} was just saved elsewhere. Reload the page.` };
    result = (await loadEntry(env, token, target, name, changed.commit)).state;
  }
  // Only now that the new draft is safe
  if (draft) await request(env, `${repoPath(env)}/git/${encodePath(draftRef(folder, name))}`, token, { method: "DELETE" });
  return { outcome: "moved", state: result };
}

/** Gives a draft another address. Published entries keep theirs, because other sites may link to them. */
export async function renameEntry(env: Env, folder: Folder, name: string, head: string, to: string): Promise<MoveResult> {
  const token = await getToken(env, "save");
  const [{ state }, target, twin] = await Promise.all([
    loadSeen(env, token, folder, name, head),
    loadEntry(env, token, folder, to),
    loadEntry(env, token, otherFolder(folder), to),
  ]);
  const { base, draft } = state;
  if (draft?.head !== head) return { outcome: "conflict", reason: "draft", state };
  if (base.file || draft.moved) return { outcome: "blocked", error: "This is published already, so its address can't be changed." };
  // Articles and notes can't share an address either
  if ([target, twin].some(({ state: { base, draft, removal } }) => base.file || draft || removal)) {
    return { outcome: "blocked", error: "Another article or note already uses this address." };
  }

  let text: string;
  try {
    text = changeSlug(draft.file.text, to);
  } catch (error) {
    return { outcome: "blocked", error: `The address can't be changed: ${(error as Error).message}` };
  }
  const changed = await commitChange(env, token, {
    folder,
    name: to,
    message: `Rename ${name} to ${to}`,
    from: base.commit,
    parents: [base.commit, ...(target.leftover ? [target.branchHead!] : [])],
    files: [{ path: contentPath(folder, to), content: text }, ...draft.images.map(({ path, sha }) => ({ path: ASSETS + path, sha }))],
    branchHead: target.branchHead,
  });
  if (changed.newer) return { outcome: "blocked", error: "Another article or note just took this address." };
  const { state: result } = await loadEntry(env, token, folder, to, changed.commit);
  await request(env, `${repoPath(env)}/git/${encodePath(draftRef(folder, name))}`, token, { method: "DELETE" });
  return { outcome: "moved", state: result };
}
