import { useEffect, useMemo, useRef, useState } from "react";
import { slugifyTitle } from "../../scripts/content/core.mjs";
import { toDataUrl } from "./api";
import { ICONS, contentImages, describeImage } from "./images";
import type { Folder, NewImage } from "./types";
import { BUTTON, FOCUS, INPUT, PRIMARY } from "./ui";

const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_SIDE = 2000;

export interface PickedImage {
  path: string;
  alt: string;
  caption: string;
}

interface Props {
  purpose: "cover" | "body";
  folder: Folder;
  name: string;
  /** Every file there is, as paths inside assets/ */
  assets: string[];
  /** All entries, including this one as it is now */
  texts: string[];
  siteUrl: string;
  /** Images that aren't on the public site yet */
  local: Record<string, string>;
  onUpload: (image: NewImage) => void;
  onPick: (image: PickedImage) => void;
  onClose: () => void;
}

/** Photos can hold the place they were taken. Drawing them again drops that, and shrinks large ones. */
async function cleanPhoto(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error())), "image/jpeg", 0.88),
  );
}

export default function ImagePicker({ purpose, folder, name, assets, texts, siteUrl, local, onUpload, onPick, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [search, setSearch] = useState("");
  const [path, setPath] = useState("");
  const [uploaded, setUploaded] = useState("");
  const [alt, setAlt] = useState("");
  const [caption, setCaption] = useState("");
  const [error, setError] = useState("");

  useEffect(() => dialog.current?.showModal(), []);
  const images = useMemo(() => contentImages(assets, texts, purpose), [assets, texts, purpose]);
  const shown = images.filter((image) => image.toLowerCase().includes(search.trim().toLowerCase()));
  // Only a new image needs describing. Others get a description from their name.
  const isNew = path !== "" && path === uploaded;
  const source = (image: string) => local[image] ?? new URL(`/assets/${image}`, siteUrl).href;

  async function upload(file: File | undefined) {
    setError("");
    if (!file) return;
    const extension = TYPES[file.type];
    if (!extension) return setError("Only PNG, JPEG, WebP and GIF images can be used.");
    let blob: Blob;
    try {
      blob = extension === "jpg" ? await cleanPhoto(file) : file;
    } catch {
      return setError("This image can't be read.");
    }
    if (blob.size > MAX_BYTES) return setError("Images can be up to 2 MB. Make this one smaller first.");

    const base = slugifyTitle(file.name.replace(/\.[^.]*$/, "").replace(/_/g, " ")).slice(0, 60).replace(/-$/, "") || "image";
    const into = purpose === "cover" ? ICONS : `images/${folder}/${name}/`;
    let target = "";
    for (let n = 1; !target || assets.includes(target); n++) {
      target = `${into}${base}${n > 1 ? `-${n}` : ""}.${extension}`;
    }
    onUpload({ path: target, blob, url: await toDataUrl(blob) });
    setSearch("");
    setPath(target);
    setUploaded(target);
    setAlt("");
  }

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="picker-title"
      className="m-auto h-[85vh] w-[min(48rem,94vw)] rounded-lg border border-dr-border bg-dr-cream p-0 text-dr-text backdrop:bg-black/60"
    >
      <form
        className="flex h-full flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          onPick({ path, alt: isNew ? alt.trim() : describeImage(path), caption: caption.trim() });
        }}
      >
        <div className="space-y-3 border-b border-dr-border p-4">
          <h2 id="picker-title" className="text-lg font-bold">{purpose === "cover" ? "Choose an icon" : "Insert an image"}</h2>
          <div className="flex flex-wrap items-center gap-3">
            <input type="search" aria-label="Search images" placeholder="Search images" value={search}
              onChange={(event) => setSearch(event.target.value)} className={`${INPUT} sm:w-64`} />
            <label className="text-sm">
              <span className="mr-2">Upload a new one</span>
              <input type="file" accept={Object.keys(TYPES).join()}
                className={`cursor-pointer text-sm file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-[var(--dr-amber)] file:px-4 file:py-1.5 file:text-sm file:font-semibold file:text-[oklch(17%_0.01_72)] hover:file:brightness-110 ${FOCUS}`}
                onChange={(event) => void upload(event.target.files?.[0])} />
            </label>
          </div>
          {error && <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{error}</p>}
        </div>
        <ul className="grid min-h-0 flex-1 auto-rows-min grid-cols-2 gap-2 overflow-y-auto p-4 sm:grid-cols-4">
          {shown.map((image) => (
            <li key={image}>
              <label className="block cursor-pointer rounded-md border border-dr-border p-2 has-checked:border-[var(--dr-amber)] has-checked:bg-dr-hover has-focus-visible:outline-2 has-focus-visible:outline-[var(--dr-amber-deep)]">
                <input type="radio" name="image" className="sr-only" checked={path === image} onChange={() => setPath(image)} />
                <img src={source(image)} alt="" loading="lazy" className="h-20 w-full object-contain" />
                <span className="mt-1 block break-all text-xs text-dr-text-muted">{image.slice(purpose === "cover" ? ICONS.length : "images/".length)}</span>
              </label>
            </li>
          ))}
          {shown.length === 0 && <li className="col-span-full text-sm text-dr-text-muted">No image matches this search.</li>}
        </ul>
        <div className="space-y-3 border-t border-dr-border p-4">
          {isNew && (
            <label className="block text-sm">
              <span className="mb-1 block font-medium">Description for people who can't see it</span>
              <input required value={alt} onChange={(event) => setAlt(event.target.value)} className={INPUT} />
            </label>
          )}
          {purpose === "body" && (
            <label className="block text-sm">
              <span className="mb-1 block font-medium">Caption (optional)</span>
              <input value={caption} onChange={(event) => setCaption(event.target.value)} className={INPUT} />
            </label>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className={BUTTON} onClick={() => dialog.current?.close()}>Cancel</button>
            <button className={PRIMARY} disabled={!path}>{purpose === "cover" ? "Use this icon" : "Insert image"}</button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
