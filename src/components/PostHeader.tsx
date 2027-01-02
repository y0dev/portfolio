import Image from "next/image";
import ShareButton from "@/components/ShareButton";
import { calculateReadingTime, formatDateFull } from "@/utils";
import type { Article } from "@/types";

/** Top of an article or note page. The dashboard's preview uses it too. */
export default function PostHeader({ post }: { post: Article }) {
  return (
    <div className="post-hero">
      {/* Image, Badge, and Title Container */}
      <div className="post-hero-header">
        {post.image && (
          <div className="post-hero-visual">
            <div className="post-hero-image">
              <Image
                src={`/assets/${post.image.name}`}
                alt={post.image.alt}
                width={200}
                height={200}
                className="post-header-image"
              />
            </div>
          </div>
        )}
        <div className="post-hero-title-section">
          <div className="post-meta-badge">
            <span>{post.type === "note" ? "Note" : "Article"}</span>
          </div>
          <h1 id="post-header-title">{post.title}</h1>
        </div>
      </div>

      {/* Metadata */}
      <div className="post-header-meta">
        <div className="author-info">
          <Image
            src="/assets/images/site/headshot.jpeg"
            alt="Devontae Reid"
            width={48}
            height={48}
            className="post-header-icon"
          />
          <div className="author-details">
            <span className="author-name">Devontae Reid</span>
            <div className="post-date flex items-center gap-3">
              <span>{formatDateFull(post.date)}</span>
              <span className="text-gray-400 dark:text-gray-500">•</span>
              <span>{calculateReadingTime(post.content)} min read</span>
            </div>
          </div>
        </div>
        <ShareButton />
      </div>

      {/* Tags */}
      <div className="post-header-tags">
        {post.tags.map((tag) => (
          <span key={tag} className="post-header-tag">
            {tag}
          </span>
        ))}
      </div>
    </div>
  );
}
