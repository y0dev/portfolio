import { notFound } from "next/navigation";
import { getArticleBySlug, getArticlesSync } from "@/lib/data/articles";
import { parseDate } from "@/utils";
import Link from "next/link";
import ContentRenderer from "@/components/ContentRenderer";
import PostHeader from "@/components/PostHeader";
import ArticleSidebar from "@/components/ArticleSidebar";
import Footer from "@/components/Footer";
import type { Metadata } from "next";

export async function generateStaticParams() {
  // For static export, use static files synchronously
  return getArticlesSync()
    .filter(article => article.type === "note")
    .map(article => ({ slug: article.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const note = await getArticleBySlug(slug);
  
  // Ensure it's a note type
  if (!note || note.type !== "note") {
    return {
      title: "Note Not Found",
      description: "The requested note could not be found.",
    };
  }

  return {
    title: `${note.title} | Devontae Reid`,
    description: note.description || "Personal note and reflection.",
    metadataBase: new URL('https://www.devontaereid.com'),
    keywords: [...note.tags, "note", "reflection", "devontae reid", "personal"],
    authors: [{ name: "Devontae Reid" }],
    creator: "Devontae Reid",
    publisher: "Devontae Reid",
    category: "Personal",
    classification: "Note",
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
      canonical: `https://www.devontaereid.com/note/${slug}`,
    },
    openGraph: {
      title: note.title,
      description: note.description || "Personal note and reflection.",
      url: `https://www.devontaereid.com/note/${slug}`,
      siteName: "Devontae Reid",
      images: [
        {
          url: "/logo512.png",
          width: 512,
          height: 512,
          alt: note.title,
          type: "image/png",
        },
      ],
      locale: "en_US",
      type: "article",
      publishedTime: new Date(parseDate(note.date)).toISOString(),
      modifiedTime: new Date(parseDate(note.date)).toISOString(),
      authors: ["Devontae Reid"],
      tags: note.tags,
    },
    twitter: {
      card: "summary_large_image",
      title: note.title,
      description: note.description || "Personal note and reflection.",
      images: ["/logo512.png"],
      site: "@_yodev_",
      creator: "@_yodev_",
    },
    other: {
      "article:author": "Devontae Reid",
      "article:section": "Personal",
      "article:tag": note.tags.join(", "),
      "article:published_time": new Date(parseDate(note.date)).toISOString(),
      "article:modified_time": new Date(parseDate(note.date)).toISOString(),
    },
  };
}

export default async function NotePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const note = await getArticleBySlug(slug);

  if (!note || note.type !== "note") {
    notFound();
  }

  return (
    <div className="min-h-screen" style={{ background: "var(--dr-cream)" }}>
      <main className="py-20 px-4 sm:px-6 lg:px-8">
        <div className="flex justify-center">
          <div className="flex-1 min-w-0 max-w-4xl">
            {/* Breadcrumb */}
            <nav className="mb-8">
              <Link 
                href="/articles" 
                className="hover:underline"
                style={{ color: "var(--dr-amber-deep)" }}
              >
                ← Back to Articles & Notes
              </Link>
            </nav>

            {/* Note Header */}
            <PostHeader post={note} />

            {/* Note Content */}
            <ContentRenderer content={note.content} />
          </div>

          <ArticleSidebar post={note} showLatest={false} />
        </div>
      </main>
      <Footer />
    </div>
  );
} 