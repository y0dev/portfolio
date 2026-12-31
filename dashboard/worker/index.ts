import { checkAccess } from "./access.ts";
import { readContent } from "./github.ts";
import type { Env } from "./env.ts";

const PAGE_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data:",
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

function secure(response: Response, csp = PAGE_CSP) {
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

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function route(request: Request, env: Env): Promise<Response> {
  const access = await checkAccess(request, env);
  if (!access.ok) return json({ error: access.error }, access.status);

  const url = new URL(request.url);
  if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "Method not allowed" }, 405);

  if (url.pathname === "/api/content") {
    return json({ email: access.email, siteUrl: env.SITE_URL, ...(await readContent(env)) });
  }
  if (url.pathname.startsWith("/api/")) return json({ error: "Not found" }, 404);

  if (url.pathname === "/") url.pathname = "/index.html";
  return env.ASSETS.fetch(new Request(url, request));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const response = await route(request, env);
      // Includes 304 replies: browsers apply their headers to the copy they already have
      const isPreview = new URL(request.url).pathname === "/preview.html" && response.status < 400;
      return secure(response, isPreview ? PREVIEW_CSP : PAGE_CSP);
    } catch (error) {
      // Details go to the Worker's log, never to the browser
      console.error(error);
      return secure(json({ error: "Something went wrong. The Worker's log has the details." }, 502));
    }
  },
};
