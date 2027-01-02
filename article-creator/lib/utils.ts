/*
 * Slugify a title
 * @param {string} title - The title to slugify
 * @returns {string} The slugified title
 */
export function slugifyTitle(title: string): string {
  if (!title) return '';
  
  // Lowercase the title
  let slug = title.toLowerCase().trim();
  
  // Replace & and / with nothing
  slug = slug.replace(/&/g, '').replace(/\//g, '');
  
  // Remove unwanted characters (anything not alphanumeric, dash, or space)
  slug = slug.replace(/[^a-z0-9\s-]/g, '');
  
  // Replace spaces and underscores with dashes
  slug = slug.replace(/[\s_]+/g, '-');
  
  // Replace multiple consecutive dashes with a single dash
  slug = slug.replace(/-+/g, '-');
  
  // Strip dashes from beginning and end
  slug = slug.replace(/^-+|-+$/g, '');
  
  return slug;
}

/*
 * Format a date
 * @param {string} date - The date to format
 * @returns {string} The formatted date
 */
/*
 * Parse a date string. Date-only ISO strings ("2026-11-26") are read as local dates,
 * because new Date("2026-11-26") is midnight UTC and shows as the previous day in US time zones.
 */
function parseLocalDate(date: string): Date {
  const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (isoDate) {
    return new Date(Number(isoDate[1]), Number(isoDate[2]) - 1, Number(isoDate[3]));
  }
  return new Date(date);
}

/* Format a Date as YYYY-MM-DD using its local calendar day */
function toLocalISODate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function formatDate(date: string): string {
  const dateObj = parseLocalDate(date);
  if (isNaN(dateObj.getTime())) {
    return date;
  }
  return dateObj.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
}

export function formatDateFull(date: string): string {
  const dateObj = parseLocalDate(date);
  if (isNaN(dateObj.getTime())) {
    return date;
  }
  return dateObj.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
}

/*
 * Get all categories
 * @returns {string[]} The categories
 */
const categories = [
  {
    name: "theology",
    tags: ["Theology", "God", "Gospel", "Reformed"],
    image: {
      alt: "bible-icon",
      name: "images/icons/bible-icon.png"
    }
  },
  {
    name: "covenant",
    tags: ["Christ", "Covenant", "Reformed", "Gospel"],
    image: {
      alt: "bible-icon",
      name: "images/icons/bible-icon.png"
    }
  },
  {
    name: "thankful",
    tags: ["Christ", "Salvation", "Love", "Thankful"],
    image: {
      alt: "thankful-icon",
      name: "images/icons/thankful.png"
    }
  },
  {
    name: "health",
    tags: ["Health", "Fitness"],
    image: {
      alt: "health-img",
      name: "images/icons/heart_strength.png"
    }
  },
  {
    name: "tech",
    tags: ["Technology", "Engineer"],
    image: {
      alt: "web-dev-img",
      name: "images/icons/web-dev.png"
    }
  },
  {
    name: "technology",
    tags: ["Technology", "Engineer"],
    image: {
      alt: "web-dev-img",
      name: "images/icons/web-dev.png"
    }
  },
  {
    name: "embedded",
    tags: ["Technology", "Embedded", "Engineer"],
    image: {
      alt: "binary-code-img",
      name: "images/icons/binary-code.png"
    }
  },
  {
    name: "quantum",
    tags: ["Technology", "Quantum"],
    image: {
      alt: "physics-img",
      name: "images/icons/physics-icon.png"
    }
  },
  {
    name: "algo",
    tags: ["Data Structures", "Algorithms", "Tech Interview"],
    image: {
      alt: "algo-img",
      name: "images/icons/algorithm.png"
    }
  },
  {
    name: "algorithm",
    tags: ["Data Structures", "Algorithms", "Tech Interview"],
    image: {
      alt: "algo-img",
      name: "images/icons/algorithm.png"
    }
  },
  {
    name: "system design",
    tags: ["System Design", "Technology", "Tech Interview"],
    image: {
      alt: "web-dev-img",
      name: "images/icons/web-dev.png"
    }
  },
  {
    name: "security",
    tags: ["Cybersecurity", "Encryption", "Network Security"],
    image: {
      alt: "image-title",
      name: "images/icons/binary-code.png"
    }
  },
  {
    name: "cloud",
    tags: ["Cloud Computing", "AWS", "Azure", "GCP"],
    image: {
      alt: "image-title",
      name: "images/icons/web-dev.png"
    }
  },
  {
    name: "ai",
    tags: ["Artificial Intelligence", "Machine Learning", "Deep Learning"],
    image: {
      alt: "image-title",
      name: "images/icons/web-dev.png"
    }
  },
  {
    name: "risc-v",
    tags: ["RISC-V", "Embedded Systems", "Microcontrollers"],
    image: {
      alt: "binary-code-img",
      name: "images/icons/binary-code.png"
    }
  },
  {
    name: "linux",
    tags: ["Linux", "Operating Systems", "Kernel Development"],
    image: {
      alt: "image-title",
      name: "images/icons/binary-code.png"
    }
  },
  {
    name: "docker",
    tags: ["Docker", "Containers", "DevOps"],
    image: {
      alt: "docker-image",
      name: "images/icons/docker.png"
    }
  },
  {
    name: "kubernetes",
    tags: ["Kubernetes", "Container Orchestration", "DevOps"],
    image: {
      alt: "image-title",
      name: "images/icons/binary-code.png"
    }
  },
  {
    name: "networking",
    tags: ["Networking", "TCP/IP", "Protocols"],
    image: {
      alt: "image-title",
      name: "images/icons/binary-code.png"
    }
  },
  {
    name: "database",
    tags: ["Database", "SQL", "NoSQL"],
    image: {
      alt: "image-title",
      name: "images/icons/web-dev.png"
    }
  },
  {
    name: "system programming",
    tags: ["Low-Level Programming", "Assembly", "Embedded"],
    image: {
      alt: "binary-code-img",
      name: "images/icons/binary-code.png"
    }
  },
  {
    name: "web development",
    tags: ["HTML", "CSS", "JavaScript", "ReactJS", "NodeJS"],
    image: {
      alt: "web-dev-img",
      name: "images/icons/web-dev.png"
    }
  },
  {
    name: "cryptography",
    tags: ["Cryptography", "Randomness Testing", "Security", "Encryption"],
    image: {
      alt: "crypto-img",
      name: "images/icons/crypto.png"
    }
  },
  {
    name: "embroidery",
    tags: ["Embroidery", "Digitizing", "Hatch"],
    image: {
      alt: "embroidery-img",
      name: "images/icons/embroidery.png"
    }
  },
  {
    name: "default",
    tags: ["Template", "Info", "Beginner"],
    image: {
      alt: "image-title",
      name: "images/icons/image.png"
    }
  }
];

/*
 * Get the tags for a category
 * @param {string} category - The category to get the tags for
 * @returns {string[]} The tags for the category
 */
export interface ParsedMarkdown {
  title: string;
  description: string;
  date: string;
  category: string;
  type: 'article' | 'note';
  content: string;
}

/*
 * Get the tags for a category
 * @param {string} category - The category to get the tags for
 * @returns {string[]} The tags for the category
 */
export function getTagsForCategory(category: string): string[] {
  const normalizedCategory = category.toLowerCase();
  const categoryObj = categories.find(cat => cat.name.toLowerCase() === normalizedCategory);
  const defaultCategory = categories.find(cat => cat.name === "default");
  return categoryObj?.tags || defaultCategory?.tags || [];
}

/*
 * Get the image for a category
 * @param {string} category - The category to get the image for
 * @returns {string} The image for the category
 */
export function getImageForCategory(category: string): { alt: string; name: string } {
  const normalizedCategory = category.toLowerCase();
  const categoryObj = categories.find(cat => cat.name.toLowerCase() === normalizedCategory);
  const defaultCategory = categories.find(cat => cat.name === "default");
  return categoryObj?.image || defaultCategory?.image || { alt: "image-title", name: "images/icons/image.png" };
}

/*
 * Get all categories
 * @returns {string[]} The categories
 */
export function getAllCategories() {
  return categories.filter(cat => cat.name !== "default");
}

/*
 * Parse a markdown file and return the parsed content
 * @param {string} markdownContent - The markdown content to parse
 * @returns {ParsedMarkdown} The parsed content
 */
export function parseMarkdownFile(markdownContent: string): ParsedMarkdown {
  const lines = markdownContent.split('\n');
  
  // Find the Blog/Note Info section heading
  const infoSectionStart = lines.findIndex(line => {
    const trimmed = line.trim().toLowerCase();
    return trimmed.startsWith('##') && (
      trimmed.includes('blog/note info') || 
      trimmed.includes('blog info') ||
      trimmed.includes('note info')
    );
  });
  
  if (infoSectionStart === -1) {
    throw new Error('Blog/Note Info section not found in markdown file. Expected a heading like "## Blog/Note Info"');
  }
  
  // Extract info section lines (until next ## heading or end of file)
  const infoSection: string[] = [];
  let i = infoSectionStart + 1;
  while (i < lines.length) {
    const trimmed = lines[i].trim();
    // Stop at next heading
    if (trimmed.startsWith('##')) {
      break;
    }
    infoSection.push(lines[i]);
    i++;
  }
  
  // Parse info fields (handle both "- Field:" and "* Field:" list formats)
  const titleMatch = infoSection.find(line => {
    const trimmed = line.trim().toLowerCase();
    return trimmed.startsWith('- title:') || 
           trimmed.startsWith('* title:') || 
           trimmed.startsWith('title:');
  });
  const descriptionMatch = infoSection.find(line => {
    const trimmed = line.trim().toLowerCase();
    return trimmed.startsWith('- description:') || 
           trimmed.startsWith('* description:') || 
           trimmed.startsWith('description:');
  });
  const dateMatch = infoSection.find(line => {
    const trimmed = line.trim().toLowerCase();
    return trimmed.startsWith('- date:') || 
           trimmed.startsWith('* date:') || 
           trimmed.startsWith('date:');
  });
  const categoryMatch = infoSection.find(line => {
    const trimmed = line.trim().toLowerCase();
    return trimmed.startsWith('- category:') || 
           trimmed.startsWith('* category:') || 
           trimmed.startsWith('category:');
  });
  const typeMatch = infoSection.find(line => {
    const trimmed = line.trim().toLowerCase();
    return trimmed.startsWith('- type:') || 
           trimmed.startsWith('* type:') || 
           trimmed.startsWith('type:');
  });
  
  // Extract values (handle "- Field: value", "* Field: value", and "Field: value" formats)
  const extractValue = (line: string | undefined): string => {
    if (!line) return '';
    const trimmed = line.trim();
    // Remove list marker if present (- or *)
    const cleaned = trimmed.replace(/^[-*]\s+/, '');
    const colonIndex = cleaned.indexOf(':');
    if (colonIndex === -1) return '';
    return cleaned.substring(colonIndex + 1).trim();
  };
  
  const title = extractValue(titleMatch);
  const description = extractValue(descriptionMatch);
  const date = extractValue(dateMatch);
  const category = extractValue(categoryMatch);
  const typeValue = extractValue(typeMatch).toLowerCase();
  const type = (typeValue === 'note' ? 'note' : 'article') as 'article' | 'note';
  
  // Extract content (everything after the info section)
  const contentStart = i;
  const content = lines.slice(contentStart).join('\n').trim();
  
  // Convert date to ISO format if it's in a readable format
  let dateISO = date;
  if (date && !date.match(/^\d{4}-\d{2}-\d{2}$/)) {
    try {
      const parsedDate = new Date(date);
      if (!isNaN(parsedDate.getTime())) {
        dateISO = toLocalISODate(parsedDate);
      } else {
        // If parsing fails, use current date as fallback
        dateISO = toLocalISODate(new Date());
      }
    } catch (e) {
      // If parsing fails, use current date as fallback
      dateISO = toLocalISODate(new Date());
    }
  } else if (!date) {
    // If no date provided, use current date
    dateISO = toLocalISODate(new Date());
  }
  
  return {
    title,
    description,
    date: dateISO,
    category: category.toLowerCase(),
    type: type === 'note' ? 'note' : 'article',
    content
  };
}

/*
 * Check if the environment is development
 * @returns {boolean} True if the environment is development, false otherwise
 */
export function isDevelopmentEnvironment(): boolean {
  return process.env.NODE_ENV === 'development' || process.env.NEXT_PUBLIC_NODE_ENV === 'development';
}

/*
 * Check if the environment is production
 * @returns {boolean} True if the environment is production, false otherwise
 */
export function isProductionEnvironment(): boolean {
  return process.env.NODE_ENV === 'production' || process.env.NEXT_PUBLIC_NODE_ENV === 'production';
}