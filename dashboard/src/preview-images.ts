let images: Record<string, string> = {};

export const setPreviewImages = (next: Record<string, string>) => {
  images = next;
};

/** Points images that aren't on the public site yet to the copy sent by the dashboard. */
export function resolveImage(src: string) {
  return src.startsWith("/assets/") ? (images[src.slice("/assets/".length)] ?? src) : src;
}
