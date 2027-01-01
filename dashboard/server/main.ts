import { fileURLToPath } from "node:url";
import { readContent } from "../worker/github.ts";
import type { Env } from "../worker/env.ts";
import { createServer, readSettings } from "./server.ts";
import { MIN_PASSWORD, hashPassword } from "./sign-in.ts";
import { watchVersion } from "./update.ts";

/** Asks for a line without showing it. */
function askHidden(question: string): Promise<string> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) throw new Error("Run this in a terminal");
  stdout.write(question);
  stdin.setRawMode(true).setEncoding("utf8").resume();
  return new Promise((resolve) => {
    let typed = "";
    stdin.on("data", function read(text: unknown) {
      for (const char of String(text)) {
        if (char === "\u0003") process.exit(1);
        if (char === "\r" || char === "\n") {
          stdin.off("data", read).setRawMode(false).pause();
          stdout.write("\n");
          return resolve(typed);
        }
        typed = char === "\u007f" || char === "\b" ? typed.slice(0, -1) : typed + char;
      }
    });
  });
}

async function setPassword() {
  const password = await askHidden(`New password, at least ${MIN_PASSWORD} characters: `);
  if (password.length < MIN_PASSWORD) throw new Error("That password is too short");
  if ((await askHidden("Again: ")) !== password) throw new Error("The passwords differ");
  console.log(`\nPut this line in your settings file:\n\nDASHBOARD_PASSWORD_HASH=${await hashPassword(password)}\n`);
}

function start() {
  const settings = readSettings(process.env, fileURLToPath(new URL("../dist", import.meta.url)));
  const server = createServer(settings);
  const port = Number(process.env.PORT ?? 4000);
  // Only this machine, unless a container needs otherwise
  server.listen(port, process.env.HOST ?? "127.0.0.1", () => console.log(`Dashboard: http://localhost:${port}`));
  server.on("error", (error) => {
    console.error(error.message);
    process.exit(1);
  });
  /** Stops after the requests that are still running, or after `ms`. */
  const stop = (ms: number) => {
    server.close(() => process.exit());
    server.closeIdleConnections();
    setTimeout(() => process.exit(), ms).unref();
  };
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stop(5000));
  // Only there when the program runs from a folder that nas/update.mjs fills. Docker starts the
  // container again after it stops, and that runs the new version.
  const version = watchVersion(fileURLToPath(new URL("../version.txt", import.meta.url)), (found) => {
    console.log(`Restarting for version ${found}`);
    stop(60_000);
  });
  if (version) console.log(`Version: ${version}`);
  // Tells you in the log whether the GitHub settings work, before you sign in
  readContent(settings.env as Env).then(
    ({ files }) => console.log(`GitHub: connected, ${files.length} articles and notes`),
    (error: Error) => console.error(`GitHub: not working yet. ${error.message}`),
  );
}

try {
  if (process.argv[2] === "set-password") await setPassword();
  else start();
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
