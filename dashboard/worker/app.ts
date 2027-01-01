import { FOLDERS, SLUG, parseFile } from "../../scripts/content/core.mjs";
import { GitHubError, discardDraft, moveEntry, publishDraft, readContent, readEntry, readImage, removeEntry, renameEntry, saveDraft, storeImage } from "./github.ts";
import type { Draft, Folder } from "./github.ts";
import { MAX_IMAGE_BYTES, contentType, imageType, isImagePath, isNewImagePath, toBase64 } from "./images.ts";
import type { Env } from "./env.ts";

const MAX_TEXT_BYTES = 300_000;
const MAX_IMAGES = 10;

const pageCsp = (env: Env) =>
  [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    `img-src 'self' data: blob: https://i.ytimg.com ${URL.canParse(env.SITE_URL) ? new URL(env.SITE_URL).origin : ""}`.trim(),
    "connect-src 'self'",
    "frame-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");

// The preview is one self-contained file that shows article HTML, which may contain
// scripts. The sandbox gives it its own origin, and it can't make requests of its own.
const PREVIEW_CSP = [
  "sandbox allow-scripts",
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "font-src data:",
  "img-src https: data: blob:",
  "media-src https:",
  "frame-src https://www.youtube.com https://www.youtube-nocookie.com",
  "form-action 'none'",
  "frame-ancestors 'self'",
].join("; ");

function secure(response: Response, csp: string) {
  const headers = new Headers(response.headers);
  headers.set("Content-Security-Policy", csp);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("Permissions-Policy", "camera=(), geolocation=(), microphone=()");
  headers.set("X-Robots-Tag", "noindex");
  if (!headers.has("Cache-Control") || headers.get("Cache-Control")!.includes("public")) {
    headers.set("Cache-Control", "private, no-cache");
  }
  return new Response(response.body, { status: response.status, headers });
}

/** A problem with the request itself, safe to show. */
class RequestError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Git's ids for commits and files */
const isId = (value: unknown) => typeof value === "string" && /^[0-9a-f]{40}$/.test(value);

function checkEntry(folder: unknown, name: unknown): { folder: Folder; name: string } {
  if (typeof folder !== "string" || !Object.hasOwn(FOLDERS, folder)) throw new RequestError(400, "Unknown folder");
  if (typeof name !== "string" || name.length > 100 || !SLUG.test(name)) throw new RequestError(400, "The slug isn't valid");
  return { folder: folder as Folder, name };
}

/** Reads at most `limit` bytes, whatever the Content-Length header claims. */
async function readBody(request: Request, limit: number, tooLarge: string) {
  if (Number(request.headers.get("Content-Length")) > limit) throw new RequestError(413, tooLarge);
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  for (let part; reader && !(part = await reader.read()).done; ) {
    size += part.value.length;
    if (size > limit) {
      await reader.cancel();
      throw new RequestError(413, tooLarge);
    }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

function checkDraft(input: any): Draft {
  const { folder, name } = checkEntry(input.folder, input.name);
  if (![input.head, input.baseOid].every((id) => id === null || isId(id))) throw new RequestError(400, "The version isn't valid");

  const { text, images = [] } = input;
  if (typeof text !== "string" || text.includes("\0") || !text.isWellFormed()) throw new RequestError(400, "The text isn't valid");
  // A draft may be unfinished, but it has to be readable and in the right place
  const { data, errors } = parseFile(text);
  if (!data) throw new RequestError(400, `This can't be saved: ${errors.join("; ")}`);
  if (data.slug !== name || data.type !== FOLDERS[folder]) {
    throw new RequestError(400, "The slug and type must match the file's name and folder");
  }

  if (!Array.isArray(images) || images.length > MAX_IMAGES) throw new RequestError(400, `Save at most ${MAX_IMAGES} new images at a time`);
  for (const image of images) {
    if (!isNewImagePath(image?.path, folder, name) || !isId(image.sha)) {
      throw new RequestError(400, "An image name isn't valid");
    }
  }
  if (new Set(images.map((image) => image.path)).size !== images.length) throw new RequestError(400, "Two images have the same name");
  return {
    folder,
    name,
    text,
    head: input.head,
    baseOid: input.baseOid,
    images: images.map(({ path, sha }) => ({ path, sha })),
  };
}

async function readJson(request: Request): Promise<any> {
  const bytes = await readBody(request, MAX_TEXT_BYTES, "The text is too long");
  let input: unknown;
  try {
    input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new RequestError(400, "The request isn't valid");
  }
  if (typeof input !== "object" || input === null) throw new RequestError(400, "The request isn't valid");
  return input;
}

async function postDraft(request: Request, env: Env) {
  const result = await saveDraft(env, checkDraft(await readJson(request)));
  if (result.outcome === "image-exists") return json({ error: `There already is an image called ${result.path}` }, 409);
  if (result.outcome === "removing") return json({ error: "This entry is waiting to be deleted. Open it again and choose to keep it first." }, 409);
  return json(result, result.outcome === "conflict" ? 409 : 200);
}

async function postPublish(request: Request, env: Env) {
  const input = await readJson(request);
  const { folder, name } = checkEntry(input.folder, input.name);
  if (!isId(input.head)) throw new RequestError(400, "The version isn't valid");
  const result = await publishDraft(env, folder, name, input.head);
  if (result.outcome === "invalid") return json({ error: `Fix this first: ${result.errors.join("; ")}` }, 422);
  return json(result, result.outcome === "conflict" ? 409 : 200);
}

async function postDiscard(request: Request, env: Env) {
  const input = await readJson(request);
  const { folder, name } = checkEntry(input.folder, input.name);
  if (!isId(input.head)) throw new RequestError(400, "The version isn't valid");
  const result = await discardDraft(env, folder, name, input.head);
  return json(result, result.outcome === "conflict" ? 409 : 200);
}

async function postRemove(request: Request, env: Env) {
  const input = await readJson(request);
  const { folder, name } = checkEntry(input.folder, input.name);
  if (!isId(input.baseOid)) throw new RequestError(400, "The version isn't valid");
  const result = await removeEntry(env, folder, name, input.baseOid);
  return json(result, result.outcome === "conflict" ? 409 : 200);
}

async function postMove(request: Request, env: Env) {
  const input = await readJson(request);
  const { folder, name } = checkEntry(input.folder, input.name);
  if (![input.head, input.baseOid].every((id) => id === null || isId(id))) throw new RequestError(400, "The version isn't valid");
  const result = await moveEntry(env, folder, name, input.head, input.baseOid);
  if (result.outcome === "blocked") return json({ error: result.error }, 409);
  return json(result, result.outcome === "conflict" ? 409 : 200);
}

async function postRename(request: Request, env: Env) {
  const input = await readJson(request);
  const { folder, name } = checkEntry(input.folder, input.name);
  const { name: to } = checkEntry(input.folder, input.to);
  if (!isId(input.head)) throw new RequestError(400, "The version isn't valid");
  if (to === name) throw new RequestError(400, "That is the address it has now");
  const result = await renameEntry(env, folder, name, input.head, to);
  if (result.outcome === "blocked") return json({ error: result.error }, 409);
  return json(result, result.outcome === "conflict" ? 409 : 200);
}

async function postImage(request: Request, env: Env) {
  const bytes = await readBody(request, MAX_IMAGE_BYTES, "Images can be up to 2 MB");
  const type = imageType(bytes);
  if (!type) throw new RequestError(415, "Only PNG, JPEG, WebP and GIF images can be used");
  return json({ sha: await storeImage(env, toBase64(bytes)), type });
}

async function write(request: Request, env: Env, email: string, handle: (request: Request, env: Env) => Promise<Response>) {
  // Browsers set this header themselves, so another site can't submit anything on your behalf
  if (request.headers.get("Sec-Fetch-Site") !== "same-origin") throw new RequestError(403, "Only the dashboard itself can do this");
  const { success } = await env.WRITE_LIMIT.limit({ key: email.toLowerCase() });
  if (!success) throw new RequestError(429, "Too many changes at once. Wait a minute and try again.");
  return handle(request, env);
}

/** Who is asking. Every request goes through one of these, including pages and scripts. */
export type Authenticate<E extends Env> = (request: Request, env: E) => Promise<
  | { ok: true; email: string; /** Whether the dashboard itself can sign out */ canSignOut?: boolean }
  | { ok: false; status: number; error: string }
>;

async function route<E extends Env>(request: Request, env: E, authenticate: Authenticate<E>): Promise<Response> {
  const access = await authenticate(request, env);
  if (!access.ok) return json({ error: access.error }, access.status);

  const url = new URL(request.url);
  const action = `${request.method} ${url.pathname}`;
  if (action === "POST /api/draft") return write(request, env, access.email, postDraft);
  if (action === "POST /api/publish") return write(request, env, access.email, postPublish);
  if (action === "POST /api/discard") return write(request, env, access.email, postDiscard);
  if (action === "POST /api/remove") return write(request, env, access.email, postRemove);
  if (action === "POST /api/move") return write(request, env, access.email, postMove);
  if (action === "POST /api/rename") return write(request, env, access.email, postRename);
  if (action === "POST /api/image") return write(request, env, access.email, postImage);
  if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "Method not allowed" }, 405);

  if (url.pathname === "/api/content") {
    return json({ email: access.email, canSignOut: access.canSignOut ?? false, siteUrl: env.SITE_URL, ...(await readContent(env)) });
  }
  if (url.pathname === "/api/entry" || url.pathname === "/api/image") {
    const { folder, name } = checkEntry(url.searchParams.get("folder"), url.searchParams.get("name"));
    if (url.pathname === "/api/entry") return json(await readEntry(env, folder, name));
    const path = url.searchParams.get("path") ?? "";
    if (!isImagePath(path)) throw new RequestError(400, "The image name isn't valid");
    return new Response(await readImage(env, folder, name, path), {
      headers: { "Content-Type": contentType(path), "Cache-Control": "no-store" },
    });
  }
  if (url.pathname.startsWith("/api/")) return json({ error: "Not found" }, 404);

  if (url.pathname === "/") url.pathname = "/index.html";
  return env.ASSETS.fetch(new Request(url, request));
}

/** The dashboard, without a way to sign in. index.ts adds Cloudflare Access, server/ a password. */
export const createApp = <E extends Env>(authenticate: Authenticate<E>) => ({
  async fetch(request: Request, env: E): Promise<Response> {
    let response: Response;
    try {
      response = await route(request, env, authenticate);
    } catch (error) {
      if (error instanceof RequestError) {
        response = json({ error: error.message }, error.status);
      } else if (error instanceof GitHubError && error.status === 404 && new URL(request.url).pathname === "/api/image") {
        response = json({ error: "Not found" }, 404);
      } else {
        // Details go to the Worker's log, never to the browser
        console.error(error);
        // Not 502: Cloudflare would replace the answer with a page of its own
        response = json({ error: "Something went wrong. The dashboard's log has the details." }, 500);
      }
    }
    // Includes 304 replies: browsers apply their headers to the copy they already have
    const isPreview = new URL(request.url).pathname === "/preview.html" && response.status < 400;
    return secure(response, isPreview ? PREVIEW_CSP : pageCsp(env));
  },
});
