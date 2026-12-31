import { startFakes } from "../dev/fakes.mjs";
import worker from "../worker/index.ts";

export async function setup() {
  const fakes = await startFakes();
  const assetRequests = [];
  const env = {
    ...fakes.vars,
    WRITE_LIMIT: { limit: async () => ({ success: true }) },
    ASSETS: {
      fetch: async (request) => {
        assetRequests.push(new URL(request.url).pathname);
        return new Response("page", { headers: { "Cache-Control": "public, max-age=60" } });
      },
    },
  };
  async function call(path, { token, method = "GET", vars = {}, headers = {}, body } = {}) {
    assetRequests.length = fakes.requests.length = 0;
    const all = { ...(token && { "Cf-Access-Jwt-Assertion": token }), ...headers };
    return worker.fetch(new Request(`https://dashboard.test${path}`, { method, headers: all, body }), { ...env, ...vars });
  }
  return { fakes, env, assetRequests, call };
}
