// The rules for articles and notes: parsing, validation and rendering. Shared by the
// site build, CI and the dashboard, so it must also run in a browser: no node: imports.
// See content/README.md for the authoring guide.
import { Marked } from "marked";
import * as cheerio from "cheerio";
import YAML from "yaml";

export const FOLDERS = { articles: "article", notes: "note" };

const REQUIRED = ["title", "slug", "type", "date", "description", "tags", "image"];
const OPTIONAL = ["style"];
export const SLUG = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** Same rule as slugifyTitle in article-creator/lib/utils.ts, so anchors match the editor's. */
export function slugifyTitle(title) {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** "2026-01-31" or "January 31, 2026" as a UTC timestamp; null if it isn't a real date. */
export function parseDate(value) {
  let y, m, d;
  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match) {
    [y, m, d] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  } else if ((match = /^([A-Z][a-z]+) (\d{1,2}), (\d{4})$/.exec(value))) {
    [y, m, d] = [Number(match[3]), MONTHS.indexOf(match[1]), Number(match[2])];
  } else {
    return null;
  }
  const date = new Date(Date.UTC(y, m, d));
  return m >= 0 && date.getUTCMonth() === m && date.getUTCDate() === d ? date.getTime() : null;
}

// ---------------------------------------------------------------- rendering

const escapeHtml = (s) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function renderCarousel(images) {
  const items = images
    .map(({ src, alt, caption }, i) => {
      const text = caption ? `<div class="article-image-caption">${escapeHtml(caption)}</div>` : "";
      return `<div class="article-carousel-item" data-index="${i}"><img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" class="article-image">${text}</div>`;
    })
    .join("");
  return `<div class="article-carousel" data-total="${images.length}"><div class="article-carousel-container">${items}</div><div class="article-carousel-controls"><button class="article-carousel-prev" aria-label="Previous image">‹</button><span class="article-carousel-counter"><span class="article-carousel-current">1</span> / <span class="article-carousel-total">${images.length}</span></span><button class="article-carousel-next" aria-label="Next image">›</button></div></div>\n`;
}

/** The video a YouTube link points to, and the second it starts at; null if it isn't such a link. */
export function parseYouTube(link) {
  const text = link.trim();
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m)\./, "");
  let id;
  if (host === "youtu.be") id = url.pathname.split("/")[1];
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    id = url.pathname === "/watch" ? url.searchParams.get("v") : /^\/(?:embed|shorts|live)\/([^/]+)/.exec(url.pathname)?.[1];
  }
  if (!/^[\w-]{11}$/.test(id ?? "")) return null;
  // "90", "90s" or "1h2m3s"
  const time = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(url.searchParams.get("t") ?? url.searchParams.get("start") ?? "");
  const [hours, minutes, seconds] = (time ?? []).slice(1).map((part) => Number(part ?? 0));
  return { id, start: time ? hours * 3600 + minutes * 60 + seconds : 0 };
}

/** Always exists, unlike the larger ones. Has black bars above and below, which the site crops. */
export const youtubeThumbnail = (id) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

const youtubeLink = ({ id, start }) => `https://youtu.be/${id}${start ? `?t=${start}` : ""}`;

/** The Markdown for a video: a player, or only its thumbnail with a link to YouTube. */
export function formatYouTube(video, { thumbnail = false, title = "" } = {}) {
  const caption = title.replace(/\s+/g, " ").trim();
  return `:::youtube${thumbnail ? " thumbnail" : ""}\n${youtubeLink(video)}\n${caption && `*${caption}*\n`}:::`;
}

function renderYouTube({ video, thumbnail, title }) {
  const name = escapeHtml(title || "YouTube video");
  const caption = (type) => (title ? `<div class="article-${type}-caption">${escapeHtml(title)}</div>` : "");
  if (thumbnail) {
    return `<div class="article-image-wrapper article-youtube-thumbnail"><a href="${youtubeLink(video)}" target="_blank" rel="noopener noreferrer"><img src="${youtubeThumbnail(video.id)}" alt="" loading="lazy"><span class="article-youtube-play"></span><span class="sr-only">Watch on YouTube: ${name}</span></a>${caption("image")}</div>\n`;
  }
  return `<div class="article-youtube-embed"><iframe src="https://www.youtube-nocookie.com/embed/${video.id}${video.start ? `?start=${video.start}` : ""}" title="${name}" loading="lazy" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>${caption("video")}\n`;
}

const marked = new Marked({
  gfm: true,
  breaks: false,
  extensions: [
    {
      name: "carousel",
      level: "block",
      start: (src) => src.match(/^:::carousel/m)?.index,
      tokenizer(src) {
        const match = /^:::carousel[ \t]*\n([\s\S]*?)\n:::[ \t]*(?:\n|$)/.exec(src);
        if (!match) return;
        const images = [];
        for (const line of match[1].split("\n")) {
          const image = /!\[([^\]]*)\]\(([^)]+)\)/.exec(line);
          if (image) images.push({ alt: image[1], src: image[2] });
          else if (line.trim() && images.length)
            images.at(-1).caption = line.trim().replace(/^([*_])(.+)\1$/, "$2");
        }
        if (images.length) return { type: "carousel", raw: match[0], images };
      },
      renderer: (token) => renderCarousel(token.images),
    },
    {
      // Without a usable link it stays text, which validateEntry reports
      name: "youtube",
      level: "block",
      start: (src) => src.match(/^:::youtube/m)?.index,
      tokenizer(src) {
        const match = /^:::youtube(?:[ \t]+(thumbnail))?[ \t]*\n([\s\S]*?)\n:::[ \t]*(?:\n|$)/.exec(src);
        if (!match) return;
        const [link = "", title = "", ...rest] = match[2].split("\n").map((line) => line.trim()).filter(Boolean);
        const video = parseYouTube(link);
        if (!video || rest.length) return;
        return { type: "youtube", raw: match[0], video, thumbnail: !!match[1], title: title.replace(/^([*_])(.+)\1$/, "$2") };
      },
      renderer: renderYouTube,
    },
  ],
});

function setStyle($el, property, value) {
  const rest = ($el.attr("style") ?? "")
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s && s.split(":")[0].trim() !== property);
  $el.attr("style", [...rest, `${property}: ${value}`].join("; ") + ";");
}

/**
 * Adds the site's classes and inline styles. This is a build-time port of
 * styleHTMLContent in article-creator/lib/markdown.ts; keep the two in step so
 * the editor preview matches the site.
 */
function applySiteStyle(html) {
  const $ = cheerio.load(html, null, false);
  const each = (selector, fn) => $(selector).each((i, el) => fn($(el), i, el));

  each("p", ($p, _, p) => {
    // "**Date:** x\n**Topic:** y" is one Markdown paragraph; show one line per label.
    if ($p.find("strong").length > 1) {
      const groups = [[]];
      p.children.forEach((node, i) => {
        const prev = p.children[i - 1];
        const newLine =
          prev && (prev.name === "br" || (prev.type === "text" && /\n[ \t]*$/.test(prev.data)));
        if (node.name === "strong" && newLine && groups.at(-1).length) {
          const last = groups.at(-1);
          while (
            last.length &&
            (last.at(-1).name === "br" || (last.at(-1).type === "text" && !last.at(-1).data.trim()))
          )
            last.pop();
          groups.push([]);
        }
        groups.at(-1).push(node);
      });
      const lines = groups.filter((g) => $(g).text().trim());
      if (lines.length > 1) {
        const $wrapper = $('<div class="space-y-2 mb-4"></div>');
        for (const line of lines) {
          $('<p class="text-gray-700 dark:text-gray-300 leading-relaxed mb-2"></p>')
            .append($(line).clone())
            .appendTo($wrapper);
        }
        $p.replaceWith($wrapper);
        return;
      }
    }
    setStyle($p, "display", "block");
    $p.attr("class", "text-gray-700 dark:text-gray-300 leading-relaxed mb-4");
  });

  const usedIds = new Set();
  each("h1, h2, h3, h4, h5, h6", ($h, _, h) => {
    let id = slugifyTitle($h.text());
    if (usedIds.has(id)) id = `${id}-${usedIds.size + 1}`;
    usedIds.add(id);
    $h.attr(
      "class",
      h.name === "h2" ? "text-3xl md:text-4xl font-bold mb-5 mt-7" : "text-2xl font-bold mb-4 mt-6",
    );
    setStyle($h, "color", "var(--dr-text)");
    $h.attr("id", id);
  });

  each("ul, ol", ($list, _, list) => {
    const nested = list.parent?.name === "li";
    const marker = list.name === "ul" ? "list-disc" : "list-decimal";
    $list.attr("class", `${nested ? "mb-2 space-y-1" : "mb-4 space-y-2"} ${marker} list-outside ml-6`);
  });
  each("li", ($li) => {
    $li.attr("class", "mb-2 transition-colors duration-200");
    setStyle($li, "color", "var(--dr-text-muted)");
  });
  each("li p", ($p) => {
    $p.attr("class", "leading-relaxed mb-2");
    setStyle($p, "color", "var(--dr-text-muted)");
    setStyle($p, "display", "block");
  });

  each("pre", ($pre) => {
    setStyle($pre, "white-space", "pre");
    $pre.attr("class", "p-4 rounded-lg overflow-x-auto");
  });
  each("code", ($code) => {
    if ($code.closest("pre").length) {
      const language = /language-(\w+)/.exec($code.attr("class") ?? "")?.[1] ?? "text";
      setStyle($code, "white-space", "pre");
      $code.attr("class", `language-${language}`);
    } else {
      $code.attr("class", "px-2 py-1 rounded text-sm font-mono");
      setStyle($code, "background", "var(--dr-amber-pale)");
      setStyle($code, "color", "var(--dr-amber-deep)");
    }
  });

  each("blockquote", ($quote) => {
    $quote.attr("class", "border-l-4 pl-6 py-4 my-6 italic");
    setStyle($quote, "border-color", "var(--dr-amber)");
    setStyle($quote, "background", "var(--dr-amber-pale)");
    setStyle($quote, "color", "var(--dr-text-muted)");
  });
  each("a", ($a) => {
    $a.attr("class", "underline hover:no-underline transition-colors duration-200");
    setStyle($a, "color", "var(--dr-amber-deep)");
  });
  each("strong", ($strong) => {
    $strong.attr("class", "font-bold");
    setStyle($strong, "color", "var(--dr-text)");
  });
  each("em", ($em) => {
    $em.attr("class", "italic");
    setStyle($em, "color", "var(--dr-text)");
  });

  each("table", ($table) => {
    $table.wrap('<div class="overflow-x-auto my-6"></div>');
    $table.attr(
      "class",
      "min-w-full divide-y divide-dr-border border border-dr-border rounded-lg overflow-hidden shadow-sm",
    );
    $table.find("thead").attr("class", "bg-dr-cream");
    $table.find("tbody").attr("class", "bg-dr-surface divide-y divide-dr-border");
    $table.find("tbody tr").each((i, tr) => {
      $(tr).attr("class", `${i % 2 ? "bg-dr-cream" : "bg-dr-surface"} hover:bg-dr-hover transition-colors`);
    });
    $table.find("th, td").each((_, cell) => {
      const $cell = $(cell);
      const align = $cell.attr("align");
      const alignClass =
        align === "center" ? "text-center" : align === "right" ? "text-right" : "text-left";
      $cell.attr(
        "class",
        cell.name === "th"
          ? `px-6 py-3 ${alignClass} text-xs font-medium uppercase tracking-wider border-b`
          : `px-6 py-4 text-sm ${alignClass} border-b`,
      );
      setStyle($cell, "color", "var(--dr-text-muted)");
      setStyle($cell, "border-color", "var(--dr-border)");
      $cell.removeAttr("align");
    });
  });

  $("hr").attr("class", "border-dr-border my-8");
  $("img").addClass("article-image");
  $("video").addClass("article-video");
  return $.html();
}

/**
 * Splits a Markdown body into the sections ContentRenderer expects. As in the
 * editor, every ## to #### heading starts a section; its text is shown as is.
 */
export function renderSections(markdown, { plain = false } = {}) {
  const tokens = marked.lexer(markdown);
  const groups = [{ tokens: [] }];
  for (const token of tokens) {
    if (token.type === "heading" && token.depth >= 2 && token.depth <= 4) {
      groups.push({ title: token.text, tokens: [] });
    } else {
      groups.at(-1).tokens.push(token);
    }
  }
  if (groups[0].tokens.every((t) => t.type === "space")) groups.shift();

  const usedIds = new Set();
  return groups.map(({ title, tokens }) => {
    const html = marked.parser(tokens);
    const htmlContent = plain ? html : applySiteStyle(html);
    if (title === undefined) return { htmlContent };
    const base = slugifyTitle(title);
    let id = base;
    for (let n = 2; id && usedIds.has(id); n++) id = `${base}-${n}`;
    usedIds.add(id);
    return { ...(id && { id }), title, htmlContent };
  });
}

// --------------------------------------------------------------- validation

function validateFrontmatter(data, { folder, filename, assetExists }) {
  const type = FOLDERS[folder];
  const errors = [];
  const isText = (v) => typeof v === "string" && v.trim() !== "";
  const has = (key) => data[key] !== undefined && data[key] !== null;

  for (const key of REQUIRED) if (!has(key)) errors.push(`missing required field "${key}"`);
  for (const key of Object.keys(data)) {
    if (![...REQUIRED, ...OPTIONAL].includes(key)) errors.push(`unknown field "${key}"`);
  }
  for (const key of ["title", "description"]) {
    if (has(key) && !isText(data[key])) errors.push(`"${key}" must be non-empty text (put it in quotes)`);
  }
  if (has("slug")) {
    if (typeof data.slug !== "string" || !SLUG.test(data.slug)) {
      errors.push(
        `slug "${data.slug}" is not URL-safe: use lowercase letters and numbers, separated by single - or _`,
      );
    }
    if (String(data.slug) !== filename) {
      errors.push(`slug "${data.slug}" does not match the filename "${filename}.md"`);
    }
  }
  if (has("type") && data.type !== type) {
    errors.push(`type "${data.type}" does not match the folder: files in content/${folder}/ need type "${type}"`);
  }
  if (has("date") && (typeof data.date !== "string" || parseDate(data.date) === null)) {
    errors.push(`date "${data.date}" is not a valid date: use "YYYY-MM-DD" or "Month D, YYYY"`);
  }
  if (has("tags") && !(Array.isArray(data.tags) && data.tags.length && data.tags.every(isText))) {
    errors.push(`"tags" must be a list with at least one tag, for example ["Docker"]`);
  }
  if (has("image")) {
    const image = data.image;
    if (typeof image !== "object" || Array.isArray(image) || !isText(image.name) || !isText(image.alt)) {
      errors.push(`"image" needs both "name" and "alt"`);
    } else {
      for (const key of Object.keys(image)) {
        if (!["name", "alt"].includes(key)) errors.push(`unknown field "image.${key}"`);
      }
      if (!assetExists(image.name)) {
        errors.push(`image "${image.name}" was not found in public/assets/ (names are case-sensitive)`);
      }
    }
  }
  if (has("style") && data.style !== "plain") errors.push(`"style" can only be "plain", or left out`);
  return errors;
}

function validateBody(body) {
  const errors = [];
  if (!body.trim()) errors.push("the file has no content below the frontmatter");
  if (body.includes(":::youtube")) {
    marked.walkTokens(marked.lexer(body), (token) => {
      if (token.type === "paragraph" && /^:::youtube/m.test(token.raw)) {
        errors.push(`the video block "${token.raw.trim().split("\n").slice(0, 2).join(" ")}" can't be read: it needs a link to a YouTube video, optionally a title on the next line, and then a line with :::`);
      }
    });
  }
  return errors;
}

/** Splits a file into its fields and Markdown body. */
export function parseFile(text) {
  const source = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const match = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(source);
  if (!match) return { errors: ["missing frontmatter: the file must start with a --- block"] };
  const doc = YAML.parseDocument(match[1]);
  if (doc.errors.length) {
    return { errors: doc.errors.map((e) => `invalid frontmatter: ${e.message.split("\n")[0].replace(/:$/, "")}`) };
  }
  const data = doc.toJS();
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { errors: ["invalid frontmatter: expected a list of fields"] };
  }
  return { data, body: source.slice(match[0].length), errors: [] };
}

/**
 * Checks one file. `data` is missing if the frontmatter can't be read.
 * @param {string} source
 * @param {object} context
 * @param {string} context.folder "articles" or "notes"
 * @param {string} context.filename Without ".md"
 * @param {(name: string) => boolean} context.assetExists Looks up a path inside public/assets/, matching case
 * @param {(slug: string) => string | undefined} [context.slugOwner] Another file already using the slug
 */
export function validateEntry(source, { folder, filename, assetExists, slugOwner = () => undefined }) {
  const { data, body, errors } = parseFile(source);
  if (!data) return { errors };
  errors.push(...validateFrontmatter(data, { folder, filename, assetExists }));
  const owner = typeof data.slug === "string" ? slugOwner(data.slug) : undefined;
  if (owner) errors.push(`duplicate slug "${data.slug}": already used by ${owner}`);
  errors.push(...validateBody(body));
  return { data, body, errors };
}

/** Shape must match Article in src/types.ts. */
export function toArticle(data, body) {
  return {
    id: data.slug,
    title: data.title,
    description: data.description,
    date: data.date,
    tags: data.tags,
    type: data.type,
    image: { alt: data.image.alt, name: data.image.name },
    content: renderSections(body, { plain: data.style === "plain" }),
  };
}
