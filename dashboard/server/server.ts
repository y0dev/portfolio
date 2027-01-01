import { createHash, createPrivateKey } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import { createApp } from "../worker/app.ts";
import type { Env } from "../worker/env.ts";
import { createLimiter, createSignIn, isPasswordHash } from "./sign-in.ts";

// Runs the dashboard as an ordinary Node program, for example in a container on a NAS.
// Everything except sign-in and serving files is the same code as on Cloudflare.

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
};
const MAX_LOGIN_BYTES = 2_000;

export interface Settings {
  passwordHash: string;
  /** Names the dashboard may be opened under, without ports */
  hosts: string[];
  /** Folder with the built pages */
  pages: string;
  env: Omit<Env, "ASSETS" | "WRITE_LIMIT">;
}

/** Reads the settings, or throws a message that says what to fix. */
export function readSettings(vars: Record<string, string | undefined>, pages: string): Settings {
  const missing = ["DASHBOARD_PASSWORD_HASH", "GITHUB_APP_ID", "GITHUB_INSTALLATION_ID", "GITHUB_PRIVATE_KEY_FILE"].filter((name) => !vars[name]?.trim());
  if (missing.length) throw new Error(`Missing settings: ${missing.join(", ")}`);
  const get = (name: string, fallback = "") => vars[name]?.trim() || fallback;

  const passwordHash = get("DASHBOARD_PASSWORD_HASH");
  if (!isPasswordHash(passwordHash)) throw new Error("DASHBOARD_PASSWORD_HASH isn't valid. Create it with the set-password command.");
  for (const name of ["GITHUB_APP_ID", "GITHUB_INSTALLATION_ID"]) {
    if (!/^\d+$/.test(get(name))) throw new Error(`${name} must be a number`);
  }

  const file = get("GITHUB_PRIVATE_KEY_FILE");
  let key: string;
  try {
    // GitHub's file has another format than the one the shared code reads
    key = createPrivateKey(fs.readFileSync(file)).export({ type: "pkcs8", format: "pem" }).toString();
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    const why = code === "ENOENT" ? "it doesn't exist" : code === "EACCES" ? "this user may not read it" : code === "EISDIR" ? "it is a folder" : "it isn't a private key";
    throw new Error(`Can't use the GitHub key at ${file}: ${why}`);
  }
  return {
    passwordHash,
    hosts: get("DASHBOARD_HOSTS", "localhost,127.0.0.1").split(",").map((host) => host.trim().toLowerCase()),
    pages,
    env: {
      SITE_URL: get("SITE_URL", "https://portfolio.devdoesit17.workers.dev"),
      GITHUB_OWNER: get("GITHUB_OWNER", "y0dev"),
      GITHUB_REPO: get("GITHUB_REPO", "portfolio"),
      GITHUB_BRANCH: get("GITHUB_BRANCH", "master"),
      GITHUB_APP_ID: get("GITHUB_APP_ID"),
      GITHUB_INSTALLATION_ID: get("GITHUB_INSTALLATION_ID"),
      GITHUB_PRIVATE_KEY: key,
      GITHUB_API: vars.GITHUB_API,
    },
  };
}

/** Serves only the files that exist at startup, so a request can't name any other. */
function createAssets(folder: string): Env["ASSETS"] {
  const files = new Map<string, { body: Buffer<ArrayBuffer>; headers: Record<string, string> }>(
    fs.readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => {
      const file = path.join(entry.parentPath, entry.name);
      const body = fs.readFileSync(file);
      const headers = {
        "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream",
        ETag: `"${createHash("sha256").update(body).digest("hex").slice(0, 32)}"`,
      };
      return [`/${path.relative(folder, file).split(path.sep).join("/")}`, { body, headers }] as const;
    }),
  );
  if (!files.has("/index.html") || !files.has("/preview.html")) throw new Error(`${folder} has no built pages. Run npm run build first.`);
  return {
    async fetch(request) {
      const found = files.get(new URL(request.url).pathname);
      if (!found) return new Response("Not found", { status: 404 });
      if (request.headers.get("If-None-Match") === found.headers.ETag) return new Response(null, { status: 304, headers: found.headers });
      return new Response(found.body, { headers: found.headers });
    },
  };
}

export function createServer({ passwordHash, hosts, pages, env: settings }: Settings) {
  const signIn = createSignIn(passwordHash, settings.GITHUB_PRIVATE_KEY);
  const mayWrite = createLimiter(30, 60_000);
  const env: Env = {
    ...settings,
    ASSETS: createAssets(pages),
    WRITE_LIMIT: { limit: async () => ({ success: mayWrite() }) },
  };
  const app = createApp(async (request) =>
    signIn.isSignedIn(request) ? { ok: true, email: "the dashboard's owner", canSignOut: true } : { ok: false, status: 401, error: "Sign in again in another tab, then retry" },
  );

  async function respond(incoming: http.IncomingMessage): Promise<Response> {
    // Another website could point its own name at this machine. Browsers still send that name.
    const host = /^([a-z0-9.-]+)(?::\d+)?$/i.exec(incoming.headers.host ?? "")?.[1].toLowerCase();
    if (!host || !hosts.includes(host)) return new Response("Unknown address. Open the dashboard as localhost, or add this address to DASHBOARD_HOSTS.", { status: 421 });

    const { pathname, search } = new URL(incoming.url ?? "/", "http://localhost");
    const method = incoming.method ?? "GET";
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers)) if (typeof value === "string") headers.set(name, value);
    // Browsers send Sec-Fetch-Site only over https or to localhost. Elsewhere, the page's own
    // address in Origin shows just as well whether another website started the request.
    if (!headers.has("Sec-Fetch-Site") && headers.get("Origin") === `http://${incoming.headers.host}`) {
      headers.set("Sec-Fetch-Site", "same-origin");
    }
    const url = new URL("http://localhost");
    url.pathname = pathname;
    url.search = search;

    if (pathname === "/login" || pathname === "/logout") {
      let body = "";
      for await (const chunk of incoming) {
        body += chunk;
        if (body.length > MAX_LOGIN_BYTES) return new Response("Too large", { status: 413, headers: { Connection: "close" } });
      }
      return signIn.handle(new Request(url, { method, headers }), body);
    }

    const hasBody = method !== "GET" && method !== "HEAD";
    const request = new Request(url, {
      method,
      headers,
      ...(hasBody && { body: Readable.toWeb(incoming) as unknown as BodyInit, duplex: "half" }),
    } as RequestInit);
    if (!hasBody && !pathname.startsWith("/api/") && !signIn.isSignedIn(request)) {
      return new Response(null, { status: 303, headers: { Location: "/login", "Cache-Control": "no-store" } });
    }
    return app.fetch(request, env);
  }

  return http.createServer(async (incoming, outgoing) => {
    try {
      const response = await respond(incoming);
      if (!response.headers.has("X-Content-Type-Options")) {
        response.headers.set("X-Content-Type-Options", "nosniff");
        response.headers.set("Referrer-Policy", "same-origin");
      }
      // Ends uploads that were refused before they were read completely
      if (!incoming.complete) response.headers.set("Connection", "close");
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      if (!response.body || incoming.method === "HEAD") return void outgoing.end();
      Readable.fromWeb(response.body as unknown as ReadableStream).on("error", () => outgoing.destroy()).pipe(outgoing);
    } catch (error) {
      console.error(error);
      if (outgoing.headersSent) outgoing.destroy();
      else outgoing.writeHead(500).end("Something went wrong");
    }
  });
}
