import type { ImgHTMLAttributes } from "react";

/** Stands in for next/image, which the site uses without optimization. */
export default function Image(props: ImgHTMLAttributes<HTMLImageElement>) {
  return <img {...props} />;
}
