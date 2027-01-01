import { parseFile } from "../../scripts/content/core.mjs";

const IMAGE = /^images\/.+\.(png|jpe?g|gif|webp|svg)$/i;

/**
 * The images worth offering: those stored for articles and notes, and those that entries already
 * use in the same place. That leaves out the site's own, such as its logo and buttons.
 */
export function contentImages(assets: string[], texts: string[], purpose: "cover" | "body") {
  const covers = purpose === "cover" ? texts.map((text) => parseFile(text).data?.image?.name) : [];
  return assets.filter(
    (asset) =>
      IMAGE.test(asset) &&
      (/^images\/(articles|notes)\//.test(asset) || covers.includes(asset) || texts.some((text) => text.includes(`/assets/${asset}`))),
  );
}

/** A description from the file's name: "images/bible-icon.png" becomes "Bible icon". */
export function describeImage(path: string) {
  const words = path.slice(path.lastIndexOf("/") + 1).replace(/\.[^.]*$/, "").replace(/[-_\s]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
