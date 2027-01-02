import { useEffect, useRef, useState } from "react";
import { formatYouTube, parseYouTube, youtubeThumbnail } from "../../scripts/content/core.mjs";
import { BUTTON, INPUT, PRIMARY } from "./ui";

interface Props {
  onPick: (markdown: string) => void;
  onClose: () => void;
}

export default function VideoPicker({ onPick, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [link, setLink] = useState("");
  const [title, setTitle] = useState("");
  const [thumbnail, setThumbnail] = useState(false);
  useEffect(() => dialog.current?.showModal(), []);
  const video = parseYouTube(link);

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="video-title"
      className="m-auto w-[min(30rem,94vw)] rounded-lg border border-dr-border bg-dr-cream p-5 text-dr-text backdrop:bg-black/60"
    >
      <form
        className="space-y-4 text-sm"
        onSubmit={(event) => {
          event.preventDefault();
          if (video) onPick(formatYouTube(video, { thumbnail, title }));
        }}
      >
        <h2 id="video-title" className="text-lg font-bold">Insert a YouTube video</h2>
        <label className="block">
          <span className="mb-1 block font-medium">Link</span>
          <input autoFocus value={link} placeholder="https://youtu.be/…" onChange={(event) => setLink(event.target.value)}
            aria-describedby="video-help" className={INPUT} />
        </label>
        <div id="video-help" role="status">
          {video ? (
            <img src={youtubeThumbnail(video.id)} alt="Thumbnail of this video" className="aspect-video w-full rounded-md object-cover" />
          ) : (
            link.trim() && <p className="font-semibold text-red-700 dark:text-red-400">This isn't a link to a YouTube video.</p>
          )}
        </div>
        <fieldset className="space-y-1">
          <legend className="mb-1 font-medium">Show</legend>
          <label className="flex items-center gap-2">
            <input type="radio" name="show" checked={!thumbnail} onChange={() => setThumbnail(false)} />
            The video, to play in the page
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="show" checked={thumbnail} onChange={() => setThumbnail(true)} />
            Only its thumbnail, which opens YouTube
          </label>
        </fieldset>
        <label className="block">
          <span className="mb-1 block font-medium">Title (optional), shown below it</span>
          <input value={title} onChange={(event) => setTitle(event.target.value)} className={INPUT} />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className={BUTTON} onClick={() => dialog.current?.close()}>Cancel</button>
          <button className={PRIMARY} disabled={!video}>Insert video</button>
        </div>
      </form>
    </dialog>
  );
}
