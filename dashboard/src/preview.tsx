import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import ContentRenderer from "@/components/ContentRenderer";
import PostHeader from "@/components/PostHeader";
import type { Article } from "@/types";
import { youtubeThumbnail } from "../../scripts/content/core.mjs";
import { resolveImage, setPreviewImages } from "./preview-images";
import type { PreviewMessage } from "./types";
import "./preview.css";

// Links would replace the preview. Follow those within the page and ignore the rest.
document.addEventListener("click", (event) => {
  const link = (event.target as Element).closest?.("a");
  if (!link) return;
  event.preventDefault();
  const href = link.getAttribute("href") ?? "";
  if (href.startsWith("#")) document.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView();
});

// Images are loaded from the public site
const base = document.head.appendChild(document.createElement("base"));

/** YouTube refuses to play inside the sandbox, so show what the player looks like before it starts. */
const showVideos = (html: string) =>
  html.replace(
    /<iframe src="https:\/\/www\.youtube-nocookie\.com\/embed\/([\w-]{11})[^>]*><\/iframe>/g,
    (_, id) => `<div style="position:absolute;inset:0;background:center/cover url(${youtubeThumbnail(id)})"><span class="article-youtube-play"></span></div>`,
  );

function Preview() {
  const [post, setPost] = useState<{ article: Article; version: number }>();
  const scroll = useRef(0);

  useEffect(() => {
    let version = 0;
    const receive = (event: MessageEvent<PreviewMessage>) => {
      if (event.source !== window.parent || event.data?.type !== "preview") return;
      const { article, siteUrl, dark, images } = event.data;
      scroll.current = window.scrollY;
      setPreviewImages(images);
      base.href = siteUrl;
      document.documentElement.classList.toggle("dark", dark);
      const content = article.content.map((section) => ({
        ...section,
        htmlContent: showVideos(section.htmlContent).replace(/(<img\b[^>]*?\bsrc=")([^"]+)/g, (_, start, src) => start + resolveImage(src)),
      }));
      setPost({ article: { ...article, content }, version: ++version });
    };
    window.addEventListener("message", receive);
    window.parent.postMessage({ type: "preview-ready" }, "*");
    return () => window.removeEventListener("message", receive);
  }, []);

  // Typing re-renders everything; stay at the same place
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => window.scrollTo(0, scroll.current));
    return () => cancelAnimationFrame(frame);
  }, [post]);

  if (!post) return null;
  return (
    <div className="min-h-screen py-8 px-4 sm:px-6 lg:px-8" style={{ background: "var(--background)", color: "var(--foreground)" }}>
      <div className="max-w-4xl mx-auto">
        <PostHeader post={post.article} />
        {/* The renderer edits its own HTML, so give it a fresh start each time */}
        <ContentRenderer key={post.version} content={post.article.content} />
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Preview />);
