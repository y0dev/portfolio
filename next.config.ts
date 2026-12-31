import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  // distDir: "dist", // Output build folder
  images: {
    unoptimized: true
  },
  output: "export",
  // Routes are TypeScript only. Keeps the legacy Create React App .js files in src/pages from being treated as routes.
  pageExtensions: ["tsx", "ts"],
  trailingSlash: true,
  // Pin the workspace root so Turbopack doesn't resolve modules (e.g. tailwindcss) from F:\Programming
  turbopack: {
    root: path.resolve(__dirname),
  },
};

export default nextConfig;
