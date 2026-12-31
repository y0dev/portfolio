import { useEffect, useRef, useState } from "react";
import type { Article } from "@/types";
import type { PreviewMessage } from "./types";

interface Props {
  article: Article;
  siteUrl: string;
  dark: boolean;
  images: Record<string, string>;
}

/** Shows an entry in a sandboxed frame, because its HTML may contain scripts. */
export default function PreviewFrame({ article, siteUrl, dark, images }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source === frame.current?.contentWindow && event.data?.type === "preview-ready") setReady(true);
    };
    addEventListener("message", receive);
    return () => removeEventListener("message", receive);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const message: PreviewMessage = { type: "preview", article, siteUrl, dark, images };
    // The sandboxed frame has no origin to name, so "*" is the only target that reaches it
    frame.current?.contentWindow?.postMessage(message, "*");
  }, [ready, article, siteUrl, dark, images]);

  return <iframe ref={frame} title="Preview" src="/preview.html" sandbox="allow-scripts" className="h-full w-full border-0" />;
}
