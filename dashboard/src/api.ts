import type { Build, Content, EntryState, Folder, NewImage } from "./types";

export type SaveResult =
  | { outcome: "saved" | "unchanged"; state: EntryState }
  | { outcome: "conflict"; reason: "draft" | "published"; state: EntryState };

async function call(path: string, init?: RequestInit, accept: number[] = []) {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    // An expired sign-in redirects to another site, which looks like a network error here
    throw new Error("Couldn't reach the dashboard. If your sign-in expired, sign in again in another tab, then retry.");
  }
  const body = await response.json().catch(() => null);
  if (!body) throw new Error("The dashboard sent an answer that can't be read. Reload the page.");
  if (!response.ok && !(accept.includes(response.status) && !body.error)) throw new Error(body.error);
  return body;
}

export const getContent = (): Promise<Content> => call("/api/content");

export const signOut = () => fetch("/logout", { method: "POST" });

const entryQuery = (folder: Folder, name: string) => new URLSearchParams({ folder, name });
export const getEntry = (folder: Folder, name: string): Promise<EntryState & { build: Build | null }> => call(`/api/entry?${entryQuery(folder, name)}`);

export const toDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** Loads images that are only on the draft. One that fails just stays broken in the preview. */
export async function getDraftImages(folder: Folder, name: string, state: EntryState): Promise<Record<string, string>> {
  const images = await Promise.all(
    (state.draft?.images ?? []).map(async ({ path }) => {
      const query = entryQuery(folder, name);
      query.set("path", path);
      const response = await fetch(`/api/image?${query}`).catch(() => null);
      return response?.ok ? [[path, await toDataUrl(await response.blob())]] : [];
    }),
  );
  return Object.fromEntries(images.flat());
}

type PublishResult = { outcome: "open"; state: EntryState } | { outcome: "conflict"; reason: "draft" | "published"; state: EntryState };

/** Opens a pull request for the draft at this commit. */
export const publishDraft = (folder: Folder, name: string, head: string): Promise<PublishResult> =>
  call(
    "/api/publish",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ folder, name, head }) },
    [409],
  );

const postJson = (path: string, body: object) =>
  call(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, [409]);

/** Deletes the draft, or the plan to delete the entry, if it is still at this commit. */
export const discardDraft = (
  folder: Folder,
  name: string,
  head: string,
): Promise<{ outcome: "discarded" } | { outcome: "conflict"; reason: "draft"; state: EntryState }> => postJson("/api/discard", { folder, name, head });

type MoveResult = { outcome: "moved"; state: EntryState } | { outcome: "conflict"; reason: "draft" | "published"; state: EntryState };

/** Gives a draft that was never published another address. */
export const renameEntry = (folder: Folder, name: string, head: string, to: string): Promise<MoveResult> =>
  postJson("/api/rename", { folder, name, head, to });

/** Makes it a draft of the other type. */
export const moveEntry = (folder: Folder, name: string, head: string | null, baseOid: string | null): Promise<MoveResult> =>
  postJson("/api/move", { folder, name, head, baseOid });

/** Opens a pull request that deletes the published entry. */
export const removeEntry = (folder: Folder, name: string, baseOid: string): Promise<PublishResult> =>
  postJson("/api/remove", { folder, name, baseOid });

interface Draft {
  folder: Folder;
  name: string;
  text: string;
  head: string | null;
  baseOid: string | null;
}

export async function saveDraft(draft: Draft, images: NewImage[]): Promise<SaveResult> {
  const stored = await Promise.all(
    images.map(async ({ path, blob }) => ({ path, sha: (await call("/api/image", { method: "POST", body: blob })).sha })),
  );
  return call(
    "/api/draft",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...draft, images: stored }) },
    [409],
  );
}
