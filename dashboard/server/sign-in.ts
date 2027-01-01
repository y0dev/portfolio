import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// Password sign-in for running the dashboard on your own machine. The Cloudflare version
// doesn't contain any of this: there, Cloudflare Access handles sign-in.

const COOKIE = "dashboard_session";
const SESSION_MS = 7 * 24 * 60 * 60_000;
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
<link rel="icon" href="data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2032%2032'%3E%3Crect%20width='32'%20height='32'%20rx='7'%20fill='%23e5a545'/%3E%3Cpath%20d='M7%2025l1.5-6L20%207.5l4.5%204.5L13%2023.5z'%20fill='%231c1710'/%3E%3Cpath%20d='M17.5%2010l4.5%204.5'%20stroke='%23e5a545'%20stroke-width='1.6'/%3E%3C/svg%3E">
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

export const LOGIN_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

function loginPage(status = 200, error = "") {
  return new Response(page(error), {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": LOGIN_CSP },
  });
}

/**
 * `secret` is something only this server knows and keeps across restarts. Cookies are signed with
 * it, so nothing has to be stored to recognize them after a restart or an update. The password is
 * part of the key: changing it signs out every browser.
 */
export function createSignIn(passwordHash: string, secret: string, now = Date.now) {
  const [, salt, expected] = passwordHash.split(".").map((part) => Buffer.from(part, "hex"));
  const key = createHmac("sha256", secret).update(`dashboard session ${passwordHash}`).digest();
  const sign = (text: string) => createHmac("sha256", key).update(text).digest("base64url");
  // Cookies that were signed out, until they expire. A restart forgets these, but by then the
  // browser has dropped the cookie.
  const signedOut = new Map<string, number>();
  // One limit for everybody, because every request comes through the same tunnel
  const mayTry = createLimiter(5, 60_000, now);

  function sessionOf(request: Request) {
    const token = request.headers.get("Cookie")?.split(/;\s*/).find((part) => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    // When it expires, a random part that makes each one different, and the signature
    const [, text, expires, signature] = /^((\d{1,15})\.[\w-]{22})\.([\w-]{43})$/.exec(token ?? "") ?? [];
    if (!text || !timingSafeEqual(Buffer.from(signature), Buffer.from(sign(text)))) return null;
    return Number(expires) > now() && !signedOut.has(text) ? { id: text, expires: Number(expires) } : null;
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
        const session = sessionOf(request);
        for (const [id, expires] of signedOut) if (expires <= now()) signedOut.delete(id);
        if (session) signedOut.set(session.id, session.expires);
        return redirect("/login", { "Set-Cookie": cookie("", 0) });
      }

      if (!mayTry()) return loginPage(429, "Too many attempts. Wait a minute and try again.");
      const password = new URLSearchParams(body).get("password") ?? "";
      if (!timingSafeEqual(await derive(password, salt), expected)) {
        console.warn("Rejected a sign-in attempt");
        return loginPage(401, "That password isn't right.");
      }
      const text = `${now() + SESSION_MS}.${randomBytes(16).toString("base64url")}`;
      return redirect("/", { "Set-Cookie": cookie(`${text}.${sign(text)}`, SESSION_MS / 1000) });
    },
  };
}
