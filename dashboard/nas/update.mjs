// Builds the dashboard and puts it in the folder that the container on your NAS runs from:
//   npm run nas:update -- M:/path/to/app
// The container notices the new version and restarts itself. Nothing has to be rebuilt there.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dashboard = fileURLToPath(new URL("..", import.meta.url));
const PARTS = ["dist", "dist-server"];
const VERSION = "version.txt";

function filesIn(folder) {
  if (!fs.existsSync(folder)) return [];
  return fs.readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)));
}

/** Copies the built files from one folder to the other, and the version last. */
export function install(from, to, version) {
  for (const need of ["dist/index.html", "dist/preview.html", "dist-server/main.mjs"]) {
    if (!fs.existsSync(path.join(from, need))) throw new Error(`${need} wasn't built`);
  }
  // Only a new folder or one that this script filled before, so a typing mistake changes nothing else
  const known = [...PARTS, VERSION];
  const others = fs.existsSync(to) ? fs.readdirSync(to).filter((name) => !known.includes(name)) : [];
  if (others.length) throw new Error(`${to} contains other files (${others.slice(0, 3).join(", ")}). Choose an empty folder.`);

  const old = PARTS.flatMap((part) => filesIn(path.join(to, part)).map((file) => path.join(part, file)));
  const now = PARTS.flatMap((part) => filesIn(path.join(from, part)).map((file) => path.join(part, file)));
  for (const file of now) {
    fs.mkdirSync(path.dirname(path.join(to, file)), { recursive: true });
    fs.copyFileSync(path.join(from, file), path.join(to, file));
  }
  for (const file of old) if (!now.includes(file)) fs.rmSync(path.join(to, file));
  fs.writeFileSync(path.join(to, VERSION), `${version}\n`);
}

function main() {
  const target = process.argv[2];
  if (!target) throw new Error("Say where the container's app folder is: npm run nas:update -- M:/path/to/app");
  const to = path.resolve(process.env.INIT_CWD ?? ".", target);
  if (!fs.existsSync(path.dirname(to))) throw new Error(`${path.dirname(to)} doesn't exist. Is the NAS connected?`);

  for (const script of ["build", "build:server"]) {
    execFileSync(`npm run ${script}`, { cwd: dashboard, stdio: ["ignore", "ignore", "inherit"], shell: true });
  }
  const commit = execFileSync("git", ["describe", "--always", "--dirty", "--exclude", "*"], { cwd: dashboard, encoding: "utf8" }).trim();
  const version = `${commit}, built ${new Date().toISOString().slice(0, 19)}Z`;
  install(dashboard, to, version);
  console.log(`Installed ${version} in ${to}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
