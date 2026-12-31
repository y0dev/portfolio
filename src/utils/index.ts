/** "2026-01-31" alone means midnight UTC, which is the day before in the US. Read it as a local day. */
const localDay = (date: string) => (/^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T00:00:00` : date);

export function formatDate(date: string | number): string {
  if (!date) return "";

  let parsedDate: Date;

  if (typeof date === "string" && /^\d+$/.test(date)) {
    parsedDate = new Date(Number(date));
  } else if (typeof date === "number") {
    parsedDate = new Date(date);
  } else {
    parsedDate = new Date(Date.parse(localDay(date)));
  }

  if (isNaN(parsedDate.getTime())) return String(date);

  return parsedDate.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric"
  });
}

/**
 * Calculate reading time in minutes from article content
 * Assumes average reading speed of 200 words per minute
 */
export function calculateReadingTime(content: { title?: string; htmlContent: string }[]): number {
  // Combine all content sections
  const fullText = content
    .map((section) => section.htmlContent)
    .join(' ');

  // Strip HTML tags and decode HTML entities
  const textContent = fullText
    .replace(/<[^>]*>/g, ' ') // Remove HTML tags
    .replace(/&[a-z]+;/gi, ' ') // Remove HTML entities (basic approach)
    .replace(/\s+/g, ' ') // Normalize whitespace
    .trim();

  // Count words (split by whitespace and filter empty strings)
  const wordCount = textContent.split(/\s+/).filter((word) => word.length > 0).length;

  // Calculate reading time (200 words per minute)
  const wordsPerMinute = 200;
  const readingTime = Math.ceil(wordCount / wordsPerMinute);

  // Return at least 1 minute
  return Math.max(1, readingTime);
}

export function formatDateFull(date: string | number): string {
  if (!date) return "";

  let parsedDate: Date;

  if (typeof date === "string" && /^\d+$/.test(date)) {
    parsedDate = new Date(Number(date));
  } else if (typeof date === "number") {
    parsedDate = new Date(date);
  } else {
    parsedDate = new Date(Date.parse(localDay(date)));
  }

  if (isNaN(parsedDate.getTime())) return String(date);

  return parsedDate.toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric"
  });
}

export function parseDate(date: string | number): number {
  if (!date) return 0;
  if (typeof date === 'string' && /^\d+$/.test(date)) return Number(date); // timestamp string
  if (typeof date === 'number') return date; // numeric timestamp
  const parsed = Date.parse(date);
  return isNaN(parsed) ? 0 : parsed; // fallback
}
