import { createRemoteJWKSet, jwtVerify } from "jose";
import type { AccessEnv } from "./env.ts";

type Result = { ok: true; email: string } | { ok: false; status: 401 | 403 | 500; error: string };

const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function keysFor(teamDomain: string) {
  let keys = keySets.get(teamDomain);
  if (!keys) {
    keys = createRemoteJWKSet(new URL("/cdn-cgi/access/certs", teamDomain));
    keySets.set(teamDomain, keys);
  }
  return keys;
}

/**
 * Cloudflare Access handles sign-in and adds a signed token to each request. Checking it here
 * as well means a mistake in the Access settings can't open the dashboard to others.
 */
export async function checkAccess(request: Request, env: AccessEnv): Promise<Result> {
  const { ACCESS_TEAM_DOMAIN: issuer, ACCESS_AUD: audience, ALLOWED_EMAIL: allowed } = env;
  if (!issuer || !audience || !allowed?.trim()) {
    console.error("Set ACCESS_TEAM_DOMAIN, ACCESS_AUD and ALLOWED_EMAIL");
    return { ok: false, status: 500, error: "Sign-in isn't set up" };
  }

  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) return { ok: false, status: 401, error: "Sign in first" };

  let email: unknown;
  try {
    const { payload } = await jwtVerify(token, keysFor(issuer), {
      issuer,
      audience,
      algorithms: ["RS256"],
      requiredClaims: ["exp", "email"],
    });
    email = payload.email;
  } catch (error) {
    console.warn("Rejected an Access token:", error instanceof Error ? error.message : error);
    return { ok: false, status: 401, error: "Sign in again" };
  }

  if (typeof email !== "string" || email.toLowerCase() !== allowed.trim().toLowerCase()) {
    return { ok: false, status: 403, error: "This account can't use the dashboard" };
  }
  return { ok: true, email };
}
