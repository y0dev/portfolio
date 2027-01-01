import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// Password sign-in for running the dashboard on your own machine. The Cloudflare version
// doesn't contain any of this: there, Cloudflare Access handles sign-in.

const COOKIE = "dashboard_session";
const SESSION_MS = 12 * 60 * 60_000;
const MAX_SESSIONS = 20;
export const MIN_PASSWORD = 12;
const COST = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize("NFC"), salt, 32, COST, (error, key) => (error ? reject(error) : resolve(key))),
  );

/** What is stored instead of the password. Without $ signs, which Docker Compose would replace. */
export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `scrypt.${salt.toString("hex")}.${(await derive(password, salt)).toString("hex")}`;
}

export const isPasswordHash = (value: string) => /^scrypt\.[0-9a-f]{32}\.[0-9a-f]{64}$/.test(value);

/** Allows `limit` calls in any period of `ms`. */
export function createLimiter(limit: number, ms: number, now = Date.now) {
  let calls: number[] = [];
  return () => {
    calls = calls.filter((time) => time > now() - ms);
    if (calls.length >= limit) return false;
    calls.push(now());
    return true;
  };
}

const page = (error: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sign in · Content dashboard</title>
<style>
  :root { color-scheme: light dark; font: 16px/1.5 system-ui, sans-serif; }
  body { display: grid; place-items: center; min-height: 90vh; margin: 0; }
  form { display: grid; gap: .75rem; width: min(20rem, 90vw); }
  h1 { font-size: 1.25rem; margin: 0; }
  input, button { font: inherit; padding: .5rem .75rem; border-radius: .375rem; border: 1px solid GrayText; }
  button { font-weight: 600; cursor: pointer; }
  p { margin: 0; }
</style>
</head>
<body>
<form method="post" action="/login">
  <h1>Content dashboard</h1>
  <label for="password">Password</label>
  <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
  ${error && `<p role="alert">${error}</p>`}
  <button>Sign in</button>
</form>
</body>
</html>`;

export const LOGIN_CSP = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

function loginPage(status = 200, error = "") {
  return new Response(page(error), {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": LOGIN_CSP },
  });
}

export function createSignIn(passwordHash: string, now = Date.now) {
  const [, salt, expected] = passwordHash.split(".").map((part) => Buffer.from(part, "hex"));
  // Only digests are kept, in memory: a restart signs everyone out
  const sessions = new Map<string, number>();
  // One limit for everybody, because every request comes through the same tunnel
  const mayTry = createLimiter(5, 60_000, now);
  const digest = (token: string) => createHash("sha256").update(token).digest("hex");

  function sessionOf(request: Request) {
    const token = request.headers.get("Cookie")?.split(/;\s*/).find((part) => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    if (!token) return null;
    const id = digest(token);
    if ((sessions.get(id) ?? 0) > now()) return id;
    sessions.delete(id);
    return null;
  }

  const cookie = (value: string, seconds: number) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}`;
  const redirect = (to: string, headers = {}) => new Response(null, { status: 303, headers: { Location: to, "Cache-Control": "no-store", ...headers } });

  return {
    isSignedIn: (request: Request) => sessionOf(request) !== null,

    /** Handles /login and /logout. `body` is the submitted form. */
    async handle(request: Request, body: string): Promise<Response> {
      const { pathname } = new URL(request.url);
      if (pathname === "/login" && (request.method === "GET" || request.method === "HEAD")) {
        return sessionOf(request) ? redirect("/") : loginPage();
      }
      if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
      if (request.headers.get("Sec-Fetch-Site") !== "same-origin") {
        return loginPage(403, "Open this page directly in your browser and try again.");
      }
      if (pathname === "/logout") {
        const id = sessionOf(request);
        if (id) sessions.delete(id);
        return redirect("/login", { "Set-Cookie": cookie("", 0) });
      }

      if (!mayTry()) return loginPage(429, "Too many attempts. Wait a minute and try again.");
      const password = new URLSearchParams(body).get("password") ?? "";
      if (!timingSafeEqual(await derive(password, salt), expected)) {
        console.warn("Rejected a sign-in attempt");
        return loginPage(401, "That password isn't right.");
      }
      for (const [id, expires] of sessions) if (expires <= now() || sessions.size >= MAX_SESSIONS) sessions.delete(id);
      const token = randomBytes(32).toString("base64url");
      sessions.set(digest(token), now() + SESSION_MS);
      return redirect("/", { "Set-Cookie": cookie(token, SESSION_MS / 1000) });
    },
  };
}
