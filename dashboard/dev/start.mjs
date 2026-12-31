// npm run dev: the real Worker with stand-ins for GitHub and Access.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { startFakes } from "./fakes.mjs";

const PORT = Number(process.env.PORT ?? 4000);
const WORKER_PORT = PORT + 1;
const cwd = fileURLToPath(new URL("..", import.meta.url));
const bin = (file) => fileURLToPath(new URL(`../node_modules/${file}`, import.meta.url));
const node = (args) => spawn(process.execPath, args, { cwd, stdio: "inherit" });

const vite = bin("vite/bin/vite.js");
for (const args of [["build"], ["build", "--mode", "preview"]]) {
  if (spawnSync(process.execPath, [vite, ...args, "--logLevel", "warn"], { cwd, stdio: "inherit" }).status) process.exit(1);
}

const fakes = await startFakes({ simulateChecks: true });
fs.mkdirSync(`${cwd}/.wrangler`, { recursive: true });
fs.writeFileSync(
  `${cwd}/.wrangler/local.env`,
  Object.entries(fakes.vars).map(([key, value]) => `${key}=${JSON.stringify(value)}\n`).join(""),
);

const children = [
  node([vite, "build", "--watch", "--emptyOutDir", "false", "--logLevel", "warn"]),
  node([vite, "build", "--mode", "preview", "--watch", "--logLevel", "warn"]),
  node([bin("wrangler/bin/wrangler.js"), "dev", "--ip", "127.0.0.1", "--port", String(WORKER_PORT),
    "--env-file", ".wrangler/local.env", "--show-interactive-dev-session=false", "--log-level", "warn"]),
];

// Adds the token that Access would add
const proxy = http.createServer(async (request, response) => {
  const headers = { ...request.headers, "cf-access-jwt-assertion": await fakes.signIn() };
  const upstream = http.request(
    { host: "127.0.0.1", port: WORKER_PORT, path: request.url, method: request.method, headers },
    (result) => {
      response.writeHead(result.statusCode, result.headers);
      result.pipe(response);
    },
  );
  upstream.on("error", () => response.writeHead(503).end("The Worker is still starting. Reload in a moment."));
  request.pipe(upstream);
});
proxy.listen(PORT, "127.0.0.1", () => console.log(`\nDashboard: http://localhost:${PORT} (local copy, drafts are temporary)\n`));

const stop = () => {
  children.forEach((child) => child.kill());
  fakes.close();
  process.exit();
};
process.on("SIGINT", stop).on("SIGTERM", stop);
