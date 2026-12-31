import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import ContentRenderer from "@/components/ContentRenderer";
import PostHeader from "@/components/PostHeader";
import type { Article } from "@/types";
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

function Preview() {
  const [post, setPost] = useState<{ article: Article; version: number }>();

  useEffect(() => {
    let version = 0;
    const receive = (event: MessageEvent<PreviewMessage>) => {
      if (event.source !== window.parent || event.data?.type !== "preview") return;
      const { article, siteUrl, dark } = event.data;
      base.href = siteUrl;
      document.documentElement.classList.toggle("dark", dark);
      setPost({ article, version: ++version });
    };
    window.addEventListener("message", receive);
    window.parent.postMessage({ type: "preview-ready" }, "*");
    return () => window.removeEventListener("message", receive);
  }, []);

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
