import { notFound } from "next/navigation";
import { getArticleBySlug, getArticlesSync } from "@/lib/data/articles";
import Link from "next/link";
import { parseDate } from "@/utils";
import ContentRenderer from "@/components/ContentRenderer";
import PostHeader from "@/components/PostHeader";
import ArticleSidebar from "@/components/ArticleSidebar";
import type { Metadata } from "next";

export function generateStaticParams() {
  // For static export, use static files synchronously
  return getArticlesSync()
    .filter(article => article.type === "article")
    .map((article) => ({
      slug: article.id,
    }));
}


export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const article = await getArticleBySlug(slug);
  
  // Ensure it's an article type
  if (!article || article.type !== "article") {
    return {
      title: "Article Not Found",
      description: "The requested article could not be found.",
    };
  }

  return {
    title: `${article.title} | Devontae Reid`,
    description: article.description || "Blog post about technology and development insights.",
    metadataBase: new URL('https://www.devontaereid.com'),
    keywords: [...article.tags, "blog", "article", "devontae reid", "technology", "development"],
    authors: [{ name: "Devontae Reid" }],
    creator: "Devontae Reid",
    publisher: "Devontae Reid",
    category: "Technology",
    classification: "Blog",
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        'max-video-preview': -1,
        'max-image-preview': 'large',
        'max-snippet': -1,
      },
    },
    alternates: {
      canonical: `https://www.devontaereid.com/article/${slug}`,
    },
    openGraph: {
      title: article.title,
      description: article.description || "Blog post about technology and development insights.",
      url: `https://www.devontaereid.com/article/${slug}`,
      siteName: "Devontae Reid",
      images: [
        {
          url: "/logo512.png",
          width: 512,
          height: 512,
          alt: article.title,
          type: "image/png",
        },
      ],
      locale: "en_US",
      type: "article",
      publishedTime: new Date(parseDate(article.date)).toISOString(),
      modifiedTime: new Date(parseDate(article.date)).toISOString(),
      authors: ["Devontae Reid"],
      tags: article.tags,
    },
    twitter: {
      card: "summary_large_image",
      title: article.title,
      description: article.description || "Blog post about technology and development insights.",
      images: ["/logo512.png"],
      site: "@_yodev_",
      creator: "@_yodev_",
    },
    other: {
      "article:author": "Devontae Reid",
      "article:section": "Technology",
      "article:tag": article.tags.join(", "),
      "article:published_time": new Date(parseDate(article.date)).toISOString(),
      "article:modified_time": new Date(parseDate(article.date)).toISOString(),
    },
  };
}

export default async function ArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const article = await getArticleBySlug(slug);

  if (!article || article.type !== "article") {
    notFound();
  }

  return (
    <div className="min-h-screen py-20 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto">
        <div className="flex flex-col xl:flex-row">
          {/* Main Content */}
          <div className="flex-1 max-w-4xl">
            {/* Breadcrumb */}
            <nav className="mb-8">
              <Link href="/articles" className="hover:underline" style={{ color: "var(--dr-amber-deep)" }}>
                ← Back to Articles
              </Link>
            </nav>

            {/* Header */}
            <PostHeader post={article} />

            {/* Content */}
            <ContentRenderer content={article.content} />

            {/* Footer */}
            <footer className="mt-16 pt-8 border-t border-dr-border">
              <div className="flex flex-wrap gap-4">
                <span className="text-gray-600 dark:text-gray-400">Tags:</span>
                {article.tags.map((tag) => (
                  <Link
                    key={tag}
                    href={`/articles?tag=${tag}`}
                    className="bg-dr-cream text-gray-700 dark:text-gray-300 px-3 py-1 rounded-full text-sm hover:text-amber-700 dark:hover:text-amber-300 transition-colors border border-dr-border"
                  >
                    {tag}
                  </Link>
                ))}
              </div>
            </footer>
          </div>

          {/* Sidebar */}
          <ArticleSidebar currentArticleId={article.id} />
        </div>
      </div>
    </div>
  );
}
