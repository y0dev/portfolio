import fs from "node:fs";

/** What the version file says, or null while there is none or it can't be read. */
export function readVersion(file: string) {
  try {
    return fs.readFileSync(file, "utf8").trim() || null;
  } catch {
    return null;
  }
}

/**
 * Calls `onChange` once when the version file says something else than now. nas/update.mjs writes
 * that file last, so by then the other files are complete. Looks at the file regularly, because
 * not every NAS reports changes made from another computer.
 */
export function watchVersion(file: string, onChange: (version: string) => void, ms = 5000) {
  const running = readVersion(file);
  if (!running) return null;
  const timer = setInterval(() => {
    const found = readVersion(file);
    if (!found || found === running) return;
    clearInterval(timer);
    onChange(found);
  }, ms);
  timer.unref();
  return running;
}
