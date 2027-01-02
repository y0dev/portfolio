import type { ContentSection } from './markdown';
import { formatDateFull } from './utils';
import { stripCodeBlockWrappers } from './html-cleaner';

/*
 * Standalone preview pages that mirror the portfolio's note/article pages.
 *
 * Keep these in sync with the portfolio when its design changes:
 *   - Theme tokens + content CSS  -> src/app/globals.css
 *   - Page structure              -> src/app/note/[slug]/page.tsx, src/app/article/[slug]/page.tsx
 *   - Nav / footer                -> src/components/Navigation.tsx, src/components/Footer.tsx
 *   - Content processing          -> src/components/ContentRenderer.tsx
 *
 * The portfolio uses Tailwind v4, so the preview uses the matching v4 browser build,
 * which lets globals.css be embedded almost verbatim (as text/tailwindcss).
 */

const TAILWIND_BROWSER_SRC = 'https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4.1.17';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Same algorithm as calculateReadingTime in the portfolio's src/utils/index.ts */
function calculateReadingTime(sections: ContentSection[]): number {
  const text = sections
    .map(section => section.htmlContent)
    .join(' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const wordCount = text.split(/\s+/).filter(word => word.length > 0).length;
  return Math.max(1, Math.ceil(wordCount / 200));
}

/** Mirror of the portfolio's src/app/globals.css (minus the tailwind import). */
function generateThemeStyles(): string {
  return `
    <style type="text/tailwindcss">
      :root {
        --font-geist-sans: 'Geist', system-ui, sans-serif;
        --font-geist-mono: 'Geist Mono', ui-monospace, monospace;

        --background: oklch(97% 0.008 75);
        --foreground: oklch(17% 0.01 72);

        --dr-amber:        oklch(71% 0.17 72);
        --dr-amber-deep:   oklch(52% 0.14 72);
        --dr-amber-pale:   oklch(96% 0.04 75);
        --dr-ink:          oklch(17% 0.01 72);
        --dr-warm-mid:     oklch(44% 0.025 70);
        --dr-cream:        oklch(97% 0.008 75);
        --dr-surface:      oklch(93% 0.012 75);

        --dr-border:       oklch(88% 0.007 75);
        --dr-text:         oklch(17% 0.01 72);
        --dr-text-muted:   oklch(44% 0.012 70);
        --dr-text-faint:   oklch(60% 0.009 70);
        --dr-hover:        oklch(90% 0.009 75);

        --dr-code-surface:  oklch(14% 0.008 72);
        --dr-code-badge:    oklch(22% 0.01 72);
        --dr-code-button:   oklch(30% 0.01 72);

        --dr-code-block-bg:       var(--dr-amber-pale);
        --dr-code-block-fg:       var(--dr-amber-deep);
        --dr-code-block-badge-bg: oklch(90% 0.06 75);
        --dr-code-block-badge-fg: var(--dr-amber-deep);
        --dr-code-block-border:   var(--dr-border);
      }

      .dark {
        --background: oklch(14% 0.008 72);
        --foreground: oklch(93% 0.007 75);

        --dr-amber:        oklch(78% 0.15 72);
        --dr-amber-deep:   oklch(62% 0.16 72);
        --dr-amber-pale:   oklch(25% 0.03 75);
        --dr-ink:          oklch(93% 0.007 75);
        --dr-warm-mid:     oklch(65% 0.02 70);
        --dr-cream:        oklch(14% 0.008 72);
        --dr-surface:      oklch(20% 0.01 72);

        --dr-border:       oklch(30% 0.01 72);
        --dr-text:         oklch(93% 0.007 75);
        --dr-text-muted:   oklch(75% 0.008 70);
        --dr-text-faint:   oklch(62% 0.007 70);
        --dr-hover:        oklch(25% 0.01 72);

        --dr-code-block-bg:       var(--dr-code-surface);
        --dr-code-block-fg:       oklch(90% 0.007 75);
        --dr-code-block-badge-bg: var(--dr-code-badge);
        --dr-code-block-badge-fg: oklch(80% 0.007 75);
        --dr-code-block-border:   var(--dr-code-button);
      }

      @custom-variant dark (&:where(.dark, .dark *));

      @theme inline {
        --color-background:     var(--background);
        --color-foreground:     var(--foreground);
        --font-sans:            var(--font-geist-sans);
        --font-mono:            var(--font-geist-mono);
        --color-dr-amber:       var(--dr-amber);
        --color-dr-amber-deep:  var(--dr-amber-deep);
        --color-dr-amber-pale:  var(--dr-amber-pale);
        --color-dr-cream:       var(--dr-cream);
        --color-dr-surface:     var(--dr-surface);
        --color-dr-ink:         var(--dr-ink);
        --color-dr-border:      var(--dr-border);
        --color-dr-text:        var(--dr-text);
        --color-dr-text-muted:  var(--dr-text-muted);
        --color-dr-text-faint:  var(--dr-text-faint);
        --color-dr-hover:       var(--dr-hover);
      }

      @media (prefers-reduced-motion: reduce) {
        *, *::before, *::after {
          animation-duration: 0.01ms !important;
          animation-iteration-count: 1 !important;
          transition-duration: 0.01ms !important;
          scroll-behavior: auto !important;
        }
      }

      body {
        background: var(--background);
        color: var(--foreground);
        font-family: Geist, system-ui, sans-serif;
      }

      html, body {
        background: var(--background);
      }

      /* Tables */
      .table-responsive-wrapper { margin: 1.5rem 0; }

      .custom-table {
        @apply w-full border-collapse rounded-lg overflow-hidden my-6;
        background: var(--dr-surface);
        color: var(--dr-text);
        box-shadow: 0 2px 8px 0 rgb(0 0 0 / 0.04);
      }
      .custom-table th,
      .custom-table td { padding: 0.75rem 1rem; border-bottom: 1px solid var(--dr-border); }
      .custom-table th { background: var(--dr-hover); font-weight: 600; text-align: left; }
      .custom-table tr:last-child td { border-bottom: none; }
      .custom-table tr:hover td { background: var(--dr-amber-pale); transition: background 0.15s; }

      .table-card-container { display: none; }

      @media (max-width: 768px) {
        .table-responsive-wrapper .custom-table { display: none; }
        .table-card-container { display: block; margin: 1.5rem 0; }
        .table-card {
          background: var(--dr-surface);
          border: 1px solid var(--dr-border);
          border-radius: 0.5rem;
          padding: 1rem;
          margin-bottom: 1rem;
          box-shadow: 0 2px 4px 0 rgb(0 0 0 / 0.05);
        }
        .table-card:last-child { margin-bottom: 0; }
        .table-card-item { margin-bottom: 0.75rem; }
        .table-card-item:last-child { margin-bottom: 0; }
        .table-card-label {
          font-weight: 600;
          font-size: 0.875rem;
          color: var(--dr-text-faint);
          margin-bottom: 0.25rem;
          text-transform: uppercase;
          letter-spacing: 0.025em;
        }
        .table-card-value { color: var(--dr-text); font-size: 0.9375rem; line-height: 1.5; }
        .table-card-value code {
          background: var(--dr-hover);
          color: var(--dr-text);
          padding: 0.125rem 0.375rem;
          border-radius: 0.25rem;
          font-size: 0.875rem;
          font-family: 'Fira Mono', 'Menlo', 'Monaco', 'Consolas', monospace;
        }
      }

      /* Code blocks */
      .code-block-wrapper pre,
      .code-block-wrapper code {
        font-family: 'Fira Mono', 'Menlo', 'Monaco', 'Consolas', monospace;
        font-size: 0.95rem;
        background: none;
        color: inherit;
      }
      .code-block-wrapper pre {
        background: var(--dr-surface);
        color: var(--dr-text);
        border-radius: 0.5rem;
        padding: 1.25rem;
        margin: 0;
        overflow-x: auto;
        border: 1px solid var(--dr-border);
      }
      .code-block-wrapper code { background: none; color: inherit; padding: 0; }
      .code-block-wrapper .language-badge {
        background: var(--dr-hover);
        color: var(--dr-text);
        border: 1px solid var(--dr-border);
      }
      .code-block-wrapper .copy-btn { top: 0.75rem; right: 2.5rem; }
      .code-block-wrapper { box-shadow: 0 2px 8px 0 rgb(0 0 0 / 0.08); transition: box-shadow 0.2s; }
      .code-block-wrapper:hover { box-shadow: 0 4px 16px 0 rgb(0 0 0 / 0.12); }

      pre::-webkit-scrollbar       { height: 6px; }
      pre::-webkit-scrollbar-track { background: var(--dr-surface); border-radius: 3px; }
      pre::-webkit-scrollbar-thumb { background: var(--dr-border); border-radius: 3px; }
      pre::-webkit-scrollbar-thumb:hover { background: var(--dr-text-faint); }

      /* Post hero */
      .post-hero {
        display: flex;
        flex-direction: column;
        gap: 1.5rem;
        margin-bottom: 3rem;
        padding: 2rem 0;
      }
      @media (max-width: 1024px) { .post-hero { padding: 1.5rem 0; margin-bottom: 2rem; } }
      @media (max-width: 640px)  { .post-hero { gap: 1rem; padding: 1rem 0; margin-bottom: 1.5rem; } }

      .post-hero-header { display: flex; gap: 2rem; align-items: flex-start; }
      @media (max-width: 1024px) { .post-hero-header { gap: 1.5rem; } }
      @media (max-width: 640px)  { .post-hero-header { gap: 1rem; } }

      .post-hero-title-section { display: flex; flex-direction: column; gap: 1rem; flex: 1; min-width: 0; }
      @media (max-width: 640px) { .post-hero-title-section { gap: 0.75rem; } }

      .post-meta-badge {
        display: inline-flex;
        align-items: center;
        gap: 0.5rem;
        padding: 0.5rem 1rem;
        background: var(--dr-amber);
        color: white;
        border-radius: 20px;
        font-size: 0.875rem;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        width: fit-content;
        margin-left: 0;
      }

      #post-header-title {
        font-size: clamp(1.75rem, 4vw, 3.5rem);
        font-weight: 700;
        line-height: 1.2;
        color: var(--dr-text);
        margin: 0;
      }
      @media (max-width: 640px) {
        #post-header-title { font-size: clamp(1.5rem, 5vw, 2rem); line-height: 1.3; }
      }

      .post-header-meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
        flex-wrap: wrap;
      }
      @media (max-width: 640px) {
        .post-header-meta { flex-direction: column; align-items: flex-start; gap: 0.75rem; }
      }

      .author-info { display: flex; align-items: center; gap: 1rem; }

      .post-header-icon {
        width: 48px;
        height: 48px;
        border-radius: 50%;
        object-fit: cover;
        border: 3px solid var(--dr-amber);
        box-shadow: 0 4px 12px oklch(from var(--dr-amber) l c h / 0.3);
      }

      .author-details { display: flex; flex-direction: column; gap: 0.25rem; }
      .author-name { font-weight: 600; color: var(--dr-text); font-size: 1rem; }

      .post-date {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        color: var(--dr-text-muted);
        font-size: 0.875rem;
      }

      .post-header-shareButton {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        padding: 0.75rem 1.5rem;
        background: var(--dr-amber-pale);
        color: var(--dr-amber-deep);
        border: 1px solid var(--dr-amber);
        border-radius: 8px;
        font-weight: 500;
        cursor: pointer;
        transition: all 0.2s ease;
        font-size: 0.875rem;
      }
      @media (max-width: 640px) {
        .post-header-shareButton {
          width: 100%;
          justify-content: center;
          padding: 0.625rem 1.25rem;
          font-size: 0.8125rem;
        }
      }
      .post-header-shareButton:hover {
        background: var(--dr-amber);
        color: white;
        transform: translateY(-2px);
        box-shadow: 0 8px 20px oklch(from var(--dr-amber) l c h / 0.3);
      }

      .post-header-tags { display: flex; flex-wrap: wrap; gap: 0.5rem; }

      .post-header-tag {
        padding: 0.375rem 0.75rem;
        background: var(--dr-amber-pale);
        color: var(--dr-amber-deep);
        border: 1px solid var(--dr-amber);
        border-radius: 6px;
        font-size: 0.75rem;
        font-weight: 500;
        text-transform: capitalize;
        transition: all 0.2s ease;
      }
      .post-header-tag:hover { background: var(--dr-amber); color: white; transform: translateY(-1px); }

      .post-hero-visual { display: flex; align-items: flex-start; justify-content: flex-start; flex-shrink: 0; }

      .post-hero-image {
        width: 120px;
        height: 120px;
        border-radius: 12px;
        overflow: hidden;
        box-shadow: 0 8px 24px rgb(0 0 0 / 0.1);
        background: var(--dr-surface);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 1rem;
        flex-shrink: 0;
      }
      @media (max-width: 1024px) {
        .post-hero-image { width: 100px; height: 100px; padding: 0.875rem; border-radius: 10px; }
      }
      @media (max-width: 640px) {
        .post-hero-image { width: 80px; height: 80px; padding: 0.75rem; margin: 0; }
      }

      .post-header-image { width: 100%; height: 100%; object-fit: contain; border-radius: 8px; }

      /* Prose / article content */
      .prose ol,
      .prose ul { margin-top: 1rem; margin-bottom: 1rem; padding-left: 1.5rem; display: block; }
      .prose ol { list-style-type: decimal; list-style-position: outside; }
      .prose ul { list-style-type: disc;    list-style-position: outside; }
      .prose li { margin-bottom: 0.5rem; padding-left: 0.5rem; display: list-item; color: var(--dr-text-muted); }
      .prose ol li,
      .prose ul li { display: list-item !important; visibility: visible !important; opacity: 1 !important; }
      .prose ul ul,
      .prose ol ol,
      .prose ul ol,
      .prose ol ul { margin-top: 0.5rem; margin-bottom: 0.5rem; margin-left: 1.5rem; }

      .prose .article-image,
      .prose .article-image-wrapper img {
        width: 100%;
        height: auto;
        border-radius: 0.75rem;
        box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -1px rgb(0 0 0 / 0.06);
        margin-top: 1.5rem;
        margin-bottom: 0.5rem;
        display: block;
      }
      .prose .article-image-wrapper { margin: 1.5rem 0; text-align: center; }
      .prose .article-image-caption {
        margin-top: 0.5rem;
        margin-bottom: 1.5rem;
        font-style: italic;
        font-size: 0.875rem;
        color: var(--dr-text-faint);
        text-align: center;
      }

      .prose .article-carousel { margin: 1.5rem 0; position: relative; }
      .prose .article-carousel-container { position: relative; width: 100%; }
      .prose .article-carousel-item { display: none; text-align: center; }
      .prose .article-carousel-item:first-child { display: block; }
      .prose .article-carousel-item img {
        width: 100%;
        height: auto;
        border-radius: 0.75rem;
        box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -1px rgb(0 0 0 / 0.06);
        margin-bottom: 0.5rem;
      }
      .prose .article-carousel-controls {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 1rem;
        margin-top: 1rem;
        padding: 0.5rem;
      }
      .prose .article-carousel-prev,
      .prose .article-carousel-next {
        background: var(--dr-amber-pale);
        border: 1px solid var(--dr-amber);
        color: var(--dr-amber-deep);
        width: 2.5rem;
        height: 2.5rem;
        border-radius: 50%;
        font-size: 1.5rem;
        font-weight: bold;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: all 0.2s ease;
        line-height: 1;
        padding: 0;
      }
      .prose .article-carousel-prev:hover,
      .prose .article-carousel-next:hover { background: var(--dr-amber); color: white; transform: scale(1.1); }
      .prose .article-carousel-prev:active,
      .prose .article-carousel-next:active { transform: scale(0.95); }
      .prose .article-carousel-counter {
        font-size: 0.875rem;
        color: var(--dr-text-faint);
        font-weight: 500;
        min-width: 3rem;
        text-align: center;
      }
      .prose .article-carousel-current { font-weight: 600; color: var(--dr-amber-deep); }

      .prose .article-video,
      .prose .article-video-wrapper { margin: 1.5rem 0; width: 100%; }
      .prose .article-video-wrapper video,
      .prose .article-video-wrapper iframe {
        width: 100%;
        height: auto;
        min-height: 400px;
        border-radius: 0.75rem;
        box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -1px rgb(0 0 0 / 0.06);
      }
      .prose .article-youtube-embed {
        position: relative;
        padding-bottom: 56.25%;
        height: 0;
        overflow: hidden;
        margin: 1.5rem 0;
        border-radius: 0.75rem;
        box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -1px rgb(0 0 0 / 0.06);
      }
      .prose .article-youtube-embed iframe {
        position: absolute;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        border: none;
        border-radius: 0.75rem;
      }
      .prose .article-video-caption {
        margin-top: 0.5rem;
        margin-bottom: 1.5rem;
        font-style: italic;
        font-size: 0.875rem;
        color: var(--dr-text-faint);
        text-align: center;
      }

      .prose p { margin-top: 1.25em; margin-bottom: 1.25em; line-height: 1.75; color: var(--dr-text-muted); }
      .prose p:first-child { margin-top: 0; }
      .prose p:last-child  { margin-bottom: 0; }

      .prose .article-link {
        color: var(--dr-amber-deep);
        text-decoration: none;
        font-weight: 500;
        position: relative;
        display: inline;
        transition: color 0.2s ease-in-out;
        background-image: linear-gradient(to right, var(--dr-amber-pale), var(--dr-amber-pale));
        background-size: 0% 2px;
        background-repeat: no-repeat;
        background-position: left bottom;
        padding-bottom: 2px;
      }
      .prose .article-link:hover { color: var(--dr-amber); background-size: 100% 2px; }
      .prose .article-link:focus { outline: 2px solid var(--dr-amber); outline-offset: 2px; border-radius: 2px; }
      .prose .article-link[target="_blank"]::after {
        content: " ↗";
        font-size: 0.875em;
        opacity: 0.6;
        margin-left: 3px;
        display: inline-block;
        transition: opacity 0.2s ease-in-out, transform 0.2s ease-in-out;
        transform: translateX(0);
      }
      .prose .article-link[target="_blank"]:hover::after { opacity: 1; transform: translateX(2px) translateY(-2px); }
    </style>
  `;
}

function generateHead(title: string, description: string): string {
  return `
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeHtml(title)} | Devontae Reid</title>
    <meta name="description" content="${escapeHtml(description || '')}">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Geist:wght@100..900&family=Geist+Mono:wght@100..900&display=swap" rel="stylesheet">
    <script>
      // Apply the saved/system theme before paint (same logic as the portfolio's Navigation)
      (function() {
        try {
          var stored = localStorage.getItem('theme');
          var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
          if (stored === 'dark' || (!stored && prefersDark)) {
            document.documentElement.classList.add('dark');
          }
        } catch (e) {}
      })();
    </script>
    <script src="${TAILWIND_BROWSER_SRC}"></script>
    ${generateThemeStyles()}
  `;
}

const NAV_ITEMS = [
  { href: '/', label: 'Home' },
  { href: '/projects', label: 'Projects' },
  { href: '/articles', label: 'Articles' },
  { href: '/gospel', label: 'Gospel' },
  { href: '/bible-reading', label: 'Bible Reading' },
  { href: '/resources', label: 'Resources' },
];

const SUN_ICON = `<svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5 hidden dark:block" fill="none" viewBox="0 0 24 24" stroke="currentColor"><circle cx="12" cy="12" r="5" stroke="currentColor" stroke-width="2" /><path stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M12 1v2m0 18v2m11-11h-2M3 12H1m16.95 7.07l-1.41-1.41M6.34 6.34L4.93 4.93m12.02 0l-1.41 1.41M6.34 17.66l-1.41 1.41" /></svg>`;
const MOON_ICON = `<svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5 block dark:hidden" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M21 12.79A9 9 0 1111.21 3a7 7 0 109.79 9.79z" /></svg>`;

/** Mirror of src/components/Navigation.tsx with "Articles" active */
function generateNavigationHTML(): string {
  const activeClass = 'bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300';
  const idleClass = 'text-gray-700 dark:text-gray-300 hover:text-amber-700 dark:hover:text-amber-300';
  const link = (item: { href: string; label: string }, base: string) =>
    `<a href="${item.href}" class="${base} ${item.href === '/articles' ? activeClass : idleClass}">${item.label}</a>`;

  return `
    <nav class="sticky top-0 z-50 backdrop-blur-md border-b border-dr-border" style="background: color-mix(in oklch, var(--dr-surface) 85%, transparent);">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div class="flex justify-between items-center h-16">
          <a href="/" class="flex items-center space-x-3 group">
            <img src="/logo192.png" alt="Devontae Reid Logo" width="32" height="32" class="rounded-full group-hover:scale-110 transition-transform duration-300" />
            <span class="text-xl font-bold text-gray-900 dark:text-white group-hover:text-amber-700 dark:group-hover:text-amber-300 transition-colors">
              DEVONTAE REID
            </span>
          </a>

          <div class="hidden md:flex items-center space-x-6">
            ${NAV_ITEMS.map(item => link(item, 'px-3 py-2 rounded-md text-sm font-medium transition-colors')).join('\n            ')}
            <button onclick="toggleTheme()" aria-label="Toggle theme" class="ml-4 p-2 rounded-full transition-colors text-gray-700 dark:text-gray-300 hover:text-amber-700 dark:hover:text-amber-300" style="background: var(--dr-cream);">
              ${SUN_ICON}${MOON_ICON}
            </button>
          </div>

          <div class="md:hidden flex items-center">
            <button onclick="toggleTheme()" aria-label="Toggle theme" class="p-2 rounded-full transition-colors text-gray-700 dark:text-gray-300 hover:text-amber-700 dark:hover:text-amber-300" style="background: var(--dr-cream);">
              ${SUN_ICON}${MOON_ICON}
            </button>
            <button id="mobile-menu-toggle" onclick="toggleMobileMenu()" aria-expanded="false" aria-controls="mobile-menu" aria-label="Open menu" class="ml-2 text-gray-700 dark:text-gray-300 hover:text-amber-700 dark:hover:text-amber-300">
              <svg id="menu-icon-open" class="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16" /></svg>
              <svg id="menu-icon-close" class="h-6 w-6 hidden" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          </div>
        </div>
      </div>

      <div id="mobile-menu" class="md:hidden hidden" style="background: color-mix(in oklch, var(--dr-surface) 95%, transparent);">
        <div class="px-2 pt-2 pb-3 space-y-1 sm:px-3">
          ${NAV_ITEMS.map(item => link(item, 'block px-3 py-2 rounded-md text-base font-medium transition-colors')).join('\n          ')}
        </div>
      </div>
    </nav>

    <script>
      function toggleTheme() {
        var isDark = document.documentElement.classList.toggle('dark');
        try { localStorage.setItem('theme', isDark ? 'dark' : 'light'); } catch (e) {}
      }
      function toggleMobileMenu() {
        var menu = document.getElementById('mobile-menu');
        var button = document.getElementById('mobile-menu-toggle');
        var isOpen = menu.classList.toggle('hidden') === false;
        button.setAttribute('aria-expanded', String(isOpen));
        button.setAttribute('aria-label', isOpen ? 'Close menu' : 'Open menu');
        document.getElementById('menu-icon-open').classList.toggle('hidden', isOpen);
        document.getElementById('menu-icon-close').classList.toggle('hidden', !isOpen);
      }
    </script>
  `;
}

/** Mirror of src/components/Footer.tsx (rendered on note pages) */
function generateFooterHTML(): string {
  const year = new Date().getFullYear();
  const social = (href: string, label: string, svg: string, external = true) =>
    `<a href="${href}"${external ? ' target="_blank" rel="noopener noreferrer"' : ''} class="text-gray-400 hover:text-white transition-colors duration-200" aria-label="${label}">${svg}</a>`;

  return `
    <footer class="text-white" style="background: oklch(17% 0.01 72);">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div class="grid grid-cols-1 md:grid-cols-4 gap-8">
          <div class="col-span-1 md:col-span-2">
            <div class="flex items-center mb-4">
              <div class="w-10 h-10 rounded-lg flex items-center justify-center mr-3" style="background: var(--dr-amber, oklch(71% 0.17 72));">
                <span class="text-white font-bold text-lg">DR</span>
              </div>
              <h3 class="text-xl font-bold">Devontae Reid</h3>
            </div>
            <p class="text-gray-300 mb-6 max-w-md">
              Servant of Christ. Senior Software Engineer. Building things that matter, in code and otherwise.
            </p>
            <div class="flex space-x-4">
              ${social('https://github.com/y0dev', 'GitHub', '<svg class="w-6 h-6" fill="currentColor" viewBox="0 0 24 24"><path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z"/></svg>')}
              ${social('https://www.linkedin.com/in/devontaereid/', 'LinkedIn', '<svg class="w-6 h-6" fill="currentColor" viewBox="0 0 24 24"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/></svg>')}
              ${social('https://twitter.com/_yodev_', 'Twitter', '<svg class="w-6 h-6" fill="currentColor" viewBox="0 0 24 24"><path d="M23.953 4.57a10 10 0 01-2.825.775 4.958 4.958 0 002.163-2.723c-.951.555-2.005.959-3.127 1.184a4.92 4.92 0 00-8.384 4.482C7.69 8.095 4.067 6.13 1.64 3.162a4.822 4.822 0 00-.666 2.475c0 1.71.87 3.213 2.188 4.096a4.904 4.904 0 01-2.228-.616v.06a4.923 4.923 0 003.946 4.827 4.996 4.996 0 01-2.212.085 4.936 4.936 0 004.604 3.417 9.867 9.867 0 01-6.102 2.105c-.39 0-.779-.023-1.17-.067a13.995 13.995 0 007.557 2.209c9.053 0 13.998-7.496 13.998-13.985 0-.21 0-.42-.015-.63A9.935 9.935 0 0024 4.59z"/></svg>')}
              ${social('mailto:devontae.reid@gmail.com', 'Email', '<svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 8l7.89 4.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" /></svg>', false)}
            </div>
          </div>

          <div>
            <h4 class="text-lg font-semibold mb-4">Quick Links</h4>
            <ul class="space-y-2">
              <li><a href="/" class="text-gray-300 hover:text-white transition-colors duration-200">Home</a></li>
              <li><a href="/projects" class="text-gray-300 hover:text-white transition-colors duration-200">Projects</a></li>
              <li><a href="/articles" class="text-gray-300 hover:text-white transition-colors duration-200">Articles</a></li>
              <li><a href="/gospel" class="text-gray-300 hover:text-white transition-colors duration-200">Gospel</a></li>
            </ul>
          </div>

          <div>
            <h4 class="text-lg font-semibold mb-4">Contact</h4>
            <div class="space-y-2 text-gray-300">
              <p class="flex items-center">
                <svg class="w-4 h-4 mr-2" fill="currentColor" viewBox="0 0 20 20"><path d="M2.003 5.884L10 9.882l7.997-3.998A2 2 0 0016 4H4a2 2 0 00-1.997 1.884z" /><path d="M18 8.118l-8 4-8-4V14a2 2 0 002 2h12a2 2 0 002-2V8.118z" /></svg>
                devontae.reid@gmail.com
              </p>
              <p class="flex items-center">
                <svg class="w-4 h-4 mr-2" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M5.05 4.05a7 7 0 119.9 9.9L10 18.9l-4.95-4.95a7 7 0 010-9.9zM10 11a2 2 0 100-4 2 2 0 000 4z" clip-rule="evenodd" /></svg>
                Remote / Worldwide
              </p>
            </div>
          </div>
        </div>

        <div class="mt-8 pt-8 flex flex-col md:flex-row justify-between items-center" style="border-top: 1px solid oklch(25% 0.01 72);">
          <p class="text-gray-400 text-sm">© ${year} Devontae Reid. All rights reserved.</p>
        </div>
      </div>
    </footer>
  `;
}

/** Shared hero block from the note/article pages */
function generateHeroHTML(
  badge: 'Note' | 'Article',
  title: string,
  date: string,
  tags: string[],
  imagePath: string,
  imageAlt: string,
  readingTime: number
): string {
  return `
    <div class="post-hero">
      <div class="post-hero-header">
        ${imagePath ? `
        <div class="post-hero-visual">
          <div class="post-hero-image">
            <img src="/assets/${escapeHtml(imagePath)}" alt="${escapeHtml(imageAlt || `${badge} image`)}" width="200" height="200" class="post-header-image">
          </div>
        </div>` : ''}
        <div class="post-hero-title-section">
          <div class="post-meta-badge">
            <span>${badge}</span>
          </div>
          <h1 id="post-header-title">${escapeHtml(title)}</h1>
        </div>
      </div>

      <div class="post-header-meta">
        <div class="author-info">
          <img src="/assets/images/site/headshot.jpeg" alt="Devontae Reid" width="48" height="48" class="post-header-icon">
          <div class="author-details">
            <span class="author-name">Devontae Reid</span>
            <div class="post-date flex items-center gap-3">
              <span>${formatDateFull(date)}</span>
              <span class="text-gray-400 dark:text-gray-500">•</span>
              <span>${readingTime} min read</span>
            </div>
          </div>
        </div>
        <button class="post-header-shareButton" id="shareButton" onclick="if (navigator.share) { navigator.share({title: document.title, text: document.querySelector('meta[name=description]')?.content || '', url: window.location.href}).catch(() => {}); } else { navigator.clipboard.writeText(window.location.href).then(() => alert('Link copied to clipboard!')).catch(() => {}); }">
          Share
        </button>
      </div>

      <div class="post-header-tags">
        ${tags.map(tag => `<span class="post-header-tag">${escapeHtml(tag)}</span>`).join('')}
      </div>
    </div>
  `;
}

/**
 * Mirror of ContentRenderer: the sections are rendered from the same cleaned HTML
 * the portfolio receives (code-block wrappers stripped), then processed client-side.
 */
function generateContentHTML(sections: ContentSection[]): string {
  const sectionsHTML = sections.map(section => `
        <section${section.id ? ` id="${escapeHtml(section.id)}"` : ''} class="mb-12">
          ${section.title ? `<h2 class="text-2xl font-bold mb-6">${escapeHtml(section.title)}</h2>` : ''}
          <div data-section-content>${stripCodeBlockWrappers(section.htmlContent || '')}</div>
        </section>`).join('');

  return `
    <article id="post-content" class="prose prose-lg dark:prose-invert max-w-none">
      ${sectionsHTML}
    </article>
  `;
}

/** Client-side processing ported from src/components/ContentRenderer.tsx */
function generateContentScript(): string {
  return `
    <script>
      (function() {
        function escapeHtml(value) {
          return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        }

        function processSection(root) {
          // Images and captions (skip carousels)
          Array.from(root.querySelectorAll('img')).reverse().forEach(function(img) {
            if (img.closest('.article-image-wrapper') || img.closest('.article-carousel')) return;
            img.classList.add('article-image');

            var imgParent = img.parentElement;
            if (!imgParent) return;

            var nextSibling = null;
            if (imgParent.parentNode === root) {
              var children = Array.from(root.children);
              var index = children.indexOf(imgParent);
              if (index >= 0 && index < children.length - 1) nextSibling = children[index + 1];
            } else {
              nextSibling = imgParent.nextElementSibling;
            }

            var captionText = null;
            if (nextSibling && nextSibling.tagName === 'P') {
              var italic = nextSibling.querySelector('em');
              if (italic) captionText = italic.textContent || nextSibling.textContent || null;
            }

            var wrapper = document.createElement('div');
            wrapper.className = 'article-image-wrapper';
            imgParent.removeChild(img);
            wrapper.appendChild(img);

            if (captionText && nextSibling) {
              var caption = document.createElement('div');
              caption.className = 'article-image-caption';
              caption.textContent = captionText;
              wrapper.appendChild(caption);
            }

            if (imgParent.tagName === 'P') {
              if (imgParent.parentNode) imgParent.parentNode.replaceChild(wrapper, imgParent);
            } else if (imgParent.parentNode) {
              imgParent.parentNode.insertBefore(wrapper, imgParent.nextSibling);
            } else {
              imgParent.appendChild(wrapper);
            }

            if (captionText && nextSibling && nextSibling.parentNode) {
              nextSibling.parentNode.removeChild(nextSibling);
            }
          });

          // Videos
          root.querySelectorAll('video').forEach(function(video) {
            if (video.closest('.article-video-wrapper')) return;
            video.classList.add('article-video');
            var wrapper = document.createElement('div');
            wrapper.className = 'article-video-wrapper';
            video.parentNode.replaceChild(wrapper, video);
            wrapper.appendChild(video);
          });

          // YouTube embeds and iframes
          root.querySelectorAll('iframe').forEach(function(iframe) {
            var src = iframe.getAttribute('src') || '';
            var isYouTube = src.includes('youtube.com/embed/') || src.includes('youtu.be/') || src.includes('youtube-nocookie.com/embed/');
            if (isYouTube && !iframe.closest('.article-youtube-embed')) {
              var yt = document.createElement('div');
              yt.className = 'article-youtube-embed';
              iframe.parentNode.replaceChild(yt, iframe);
              yt.appendChild(iframe);
            } else if (!iframe.closest('.article-video-wrapper') && !iframe.closest('.article-youtube-embed')) {
              var vw = document.createElement('div');
              vw.className = 'article-video-wrapper';
              iframe.parentNode.replaceChild(vw, iframe);
              vw.appendChild(iframe);
            }
          });

          // Lists
          root.querySelectorAll('ol, ul').forEach(function(list) {
            list.style.display = 'block';
            list.style.marginTop = '1rem';
            list.style.marginBottom = '1rem';
            list.style.paddingLeft = '1.5rem';
            list.querySelectorAll('li').forEach(function(item) {
              item.style.display = 'list-item';
              item.style.marginBottom = '0.5rem';
              item.style.color = '';
            });
          });

          // Links
          root.querySelectorAll('a').forEach(function(link) {
            link.classList.add('article-link');
            var href = link.getAttribute('href') || '';
            if (href.startsWith('http://') || href.startsWith('https://')) {
              var isExternal = !/^https?:\\/\\/(www\\.)?devontaereid\\.com/.test(href);
              if (isExternal) {
                link.setAttribute('target', '_blank');
                link.setAttribute('rel', 'noopener noreferrer');
                link.setAttribute('aria-label', (link.textContent || 'External link') + ' (opens in new tab)');
              }
            } else if (href.startsWith('/') || href.startsWith('#')) {
              link.setAttribute('rel', '');
            }
          });
        }

        function processContainer(container) {
          // Tables: add card versions for mobile
          container.querySelectorAll('table').forEach(function(table) {
            if (table.closest('.table-responsive-wrapper')) return;
            var thead = table.querySelector('thead');
            var tbody = table.querySelector('tbody');
            if (!thead || !tbody) return;

            var headers = Array.from(thead.querySelectorAll('th')).map(function(th) { return (th.textContent || '').trim(); });
            var cards = document.createElement('div');
            cards.className = 'table-card-container';

            Array.from(tbody.querySelectorAll('tr')).forEach(function(row) {
              var card = document.createElement('div');
              card.className = 'table-card';
              Array.from(row.querySelectorAll('td')).forEach(function(cell, index) {
                if (!headers[index]) return;
                var item = document.createElement('div');
                item.className = 'table-card-item';
                var label = document.createElement('div');
                label.className = 'table-card-label';
                label.textContent = headers[index];
                var value = document.createElement('div');
                value.className = 'table-card-value';
                value.innerHTML = cell.innerHTML;
                item.appendChild(label);
                item.appendChild(value);
                card.appendChild(item);
              });
              cards.appendChild(card);
            });

            var wrapper = document.createElement('div');
            wrapper.className = 'table-responsive-wrapper';
            table.parentNode.insertBefore(wrapper, table);
            wrapper.appendChild(table);
            wrapper.appendChild(cards);
          });

          // Code blocks
          container.querySelectorAll('pre > code').forEach(function(codeElement) {
            var pre = codeElement.parentElement;
            if (!pre) return;
            var codeContent = codeElement.textContent || '';
            var language = codeElement.className.replace('language-', '') || 'text';

            var wrapper = document.createElement('div');
            wrapper.className = 'code-block-wrapper';
            wrapper.innerHTML =
              '<div class="not-prose relative group my-6">' +
                '<div class="absolute top-0 right-0 z-10 flex items-center gap-1">' +
                  '<button class="copy-btn opacity-0 group-hover:opacity-100 transition-opacity duration-200 p-1.5 rounded-md" style="background: var(--dr-code-block-badge-bg); color: var(--dr-code-block-badge-fg);" title="Copy code">' +
                    '<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"></path></svg>' +
                  '</button>' +
                  '<div style="background: var(--dr-code-block-badge-bg); color: var(--dr-code-block-badge-fg); font-size: 0.75rem; padding: 0.25rem 0.75rem; border-bottom-left-radius: 0.5rem; font-family: monospace;">' + escapeHtml(language) + '</div>' +
                '</div>' +
                '<div style="border-radius: 0.5rem; overflow: hidden; border: 1px solid var(--dr-code-block-border);">' +
                  '<pre style="background: var(--dr-code-block-bg); margin: 0; padding: 1rem; overflow-x: auto;"><code style="color: var(--dr-code-block-fg); font-size: 0.875rem; line-height: 1.625; font-family: monospace; background: transparent;">' + escapeHtml(codeContent) + '</code></pre>' +
                '</div>' +
              '</div>';

            var copyBtn = wrapper.querySelector('.copy-btn');
            copyBtn.addEventListener('click', function() {
              navigator.clipboard.writeText(codeContent).then(function() {
                var original = copyBtn.innerHTML;
                copyBtn.innerHTML = '<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"></path></svg>';
                copyBtn.classList.add('bg-green-600');
                setTimeout(function() {
                  copyBtn.innerHTML = original;
                  copyBtn.classList.remove('bg-green-600');
                }, 2000);
              }).catch(function(err) { console.error('Failed to copy code:', err); });
            });

            pre.parentNode.replaceChild(wrapper, pre);
          });

          // Carousels
          container.querySelectorAll('.article-carousel').forEach(function(carousel) {
            if (carousel.dataset.initialized === 'true') return;
            carousel.dataset.initialized = 'true';

            var items = Array.from(carousel.querySelectorAll('.article-carousel-item'));
            var prevBtn = carousel.querySelector('.article-carousel-prev');
            var nextBtn = carousel.querySelector('.article-carousel-next');
            var currentSpan = carousel.querySelector('.article-carousel-current');
            if (!carousel.querySelector('.article-carousel-container') || items.length === 0) return;

            var currentIndex = 0;
            function showSlide(index) {
              items.forEach(function(item, i) { item.style.display = i === index ? 'block' : 'none'; });
              currentIndex = index;
              if (currentSpan) currentSpan.textContent = String(currentIndex + 1);
            }
            showSlide(0);

            if (prevBtn) prevBtn.addEventListener('click', function() { showSlide((currentIndex - 1 + items.length) % items.length); });
            if (nextBtn) nextBtn.addEventListener('click', function() { showSlide((currentIndex + 1) % items.length); });

            carousel.setAttribute('tabindex', '0');
            carousel.addEventListener('keydown', function(e) {
              if (e.key === 'ArrowLeft') showSlide((currentIndex - 1 + items.length) % items.length);
              else if (e.key === 'ArrowRight') showSlide((currentIndex + 1) % items.length);
            });
          });
        }

        function run() {
          var article = document.getElementById('post-content');
          if (!article) return;
          article.querySelectorAll('[data-section-content]').forEach(processSection);
          processContainer(article);
        }

        if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', run);
        } else {
          run();
        }
      })();
    </script>
  `;
}

export function generateNoteHTML(
  id: string,
  title: string,
  description: string,
  date: string,
  tags: string[],
  imagePath: string,
  imageAlt: string,
  sections: ContentSection[]
): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
    ${generateHead(title, description)}
</head>
<body class="antialiased" style="background-color: var(--background); color: var(--foreground);">
    ${generateNavigationHTML()}
    <main id="main-content" class="min-h-screen">
      <div class="min-h-screen" style="background: var(--dr-cream);">
        <main class="py-20 px-4 sm:px-6 lg:px-8">
          <div class="max-w-4xl mx-auto">
            <nav class="mb-8">
              <a href="/articles" class="hover:underline" style="color: var(--dr-amber-deep);">
                ← Back to Articles &amp; Notes
              </a>
            </nav>

            ${generateHeroHTML('Note', title, date, tags, imagePath, imageAlt, calculateReadingTime(sections))}

            ${generateContentHTML(sections)}
          </div>
        </main>
        ${generateFooterHTML()}
      </div>
    </main>
    ${generateContentScript()}
</body>
</html>`;
}

export function generateArticleHTML(
  id: string,
  title: string,
  description: string,
  date: string,
  tags: string[],
  imagePath: string,
  imageAlt: string,
  sections: ContentSection[]
): string {
  const footerTagsHTML = tags.map(tag => `
                <a href="/articles?tag=${encodeURIComponent(tag)}" class="bg-dr-cream text-gray-700 dark:text-gray-300 px-3 py-1 rounded-full text-sm hover:text-amber-700 dark:hover:text-amber-300 transition-colors border border-dr-border">
                  ${escapeHtml(tag)}
                </a>`).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
    ${generateHead(title, description)}
</head>
<body class="antialiased" style="background-color: var(--background); color: var(--foreground);">
    ${generateNavigationHTML()}
    <main id="main-content" class="min-h-screen">
      <div class="min-h-screen py-20 px-4 sm:px-6 lg:px-8">
        <div class="max-w-7xl mx-auto">
          <div class="flex flex-col xl:flex-row">
            <div class="flex-1 max-w-4xl">
              <nav class="mb-8">
                <a href="/articles" class="hover:underline" style="color: var(--dr-amber-deep);">
                  ← Back to Articles
                </a>
              </nav>

              ${generateHeroHTML('Article', title, date, tags, imagePath, imageAlt, calculateReadingTime(sections))}

              ${generateContentHTML(sections)}

              <footer class="mt-16 pt-8 border-t border-dr-border">
                <div class="flex flex-wrap gap-4">
                  <span class="text-gray-600 dark:text-gray-400">Tags:</span>
                  ${footerTagsHTML}
                </div>
              </footer>
            </div>
          </div>
        </div>
      </div>
    </main>
    ${generateContentScript()}
</body>
</html>`;
}
