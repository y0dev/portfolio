import type { Folder } from "./github.ts";

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

const ascii = (bytes: Uint8Array, start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));

/** Decides by the file's own contents, not its name. SVG isn't allowed: it can hold scripts. */
export function imageType(bytes: Uint8Array): "png" | "jpg" | "gif" | "webp" | null {
  if (bytes.length < 16) return null;
  if (ascii(bytes, 0, 8) === "\x89PNG\r\n\x1a\n") return "png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (/^GIF8[79]a$/.test(ascii(bytes, 0, 6))) return "gif";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return "webp";
  return null;
}

export function toBase64(bytes: Uint8Array): string {
  // Built into current engines and much faster, which matters with little processing time
  const native = (bytes as { toBase64?: () => string }).toBase64;
  if (native) return native.call(bytes);
  let text = "";
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(text);
}

const NAME = "[a-z0-9]+(?:-[a-z0-9]+)*";
const FILE = new RegExp(`^${NAME}\\.(png|jpg|gif|webp)$`);

/**
 * New images go into a folder of their own entry, or to the icons for use as the main image.
 * Saving refuses names that are taken, so they can't replace anything.
 */
export const isNewImagePath = (path: unknown, folder: Folder, name: string): path is string => {
  if (typeof path !== "string" || path.length > 200) return false;
  return ["images/icons/", `images/${folder}/${name}/`].some((start) => path.startsWith(start) && FILE.test(path.slice(start.length)));
};

/** Any image already in the repository. No "..", no hidden files. */
export const isImagePath = (path: string) =>
  path.length <= 300 && /^images\/(?:[\w-][\w .-]*\/)*[\w-][\w .-]*\.(png|jpe?g|gif|webp)$/i.test(path) && !path.includes("..");

export const contentType = (path: string) => {
  const extension = path.split(".").pop()!.toLowerCase();
  return `image/${extension === "jpg" ? "jpeg" : extension}`;
};
