const IMAGE = /^images\/.+\.(png|jpe?g|gif|webp|svg)$/i;

/** Where the icons of articles and notes are: their main images */
export const ICONS = "images/icons/";

/**
 * The images worth offering. As the main image, only icons. In the text, those stored for articles
 * and notes and those that a text already uses, which leaves out the site's own, such as its logo.
 */
export function contentImages(assets: string[], texts: string[], purpose: "cover" | "body") {
  const images = assets.filter((asset) => IMAGE.test(asset));
  if (purpose === "cover") return images.filter((asset) => asset.startsWith(ICONS));
  return images.filter((asset) => /^images\/(articles|notes)\//.test(asset) || texts.some((text) => text.includes(`/assets/${asset}`)));
}

/** A description from the file's name: "images/bible-icon.png" becomes "Bible icon". */
export function describeImage(path: string) {
  const words = path.slice(path.lastIndexOf("/") + 1).replace(/\.[^.]*$/, "").replace(/[-_\s]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
