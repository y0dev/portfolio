import type { ImgHTMLAttributes } from "react";
import { resolveImage } from "./preview-images";

/** Stands in for next/image, which the site uses without optimization. */
export default function Image({ src, ...props }: ImgHTMLAttributes<HTMLImageElement>) {
  return <img src={src && resolveImage(src)} {...props} />;
}
