import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// "preview" adds dist/preview.html, one file with everything inside. The preview runs in
// a sandbox without the sign-in cookie, so it couldn't load separate files.
export default defineConfig(({ mode }) => {
  const preview = mode === "preview";
  return {
    plugins: [react(), tailwindcss(), preview && viteSingleFile()],
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    // Tailwind runs as a plugin; ignore the PostCSS config of the site
    css: { postcss: { plugins: [] } },
    resolve: {
      alias: [
        { find: "next/image", replacement: here("src/next-image.tsx") },
        { find: /^@\//, replacement: here("../src/") },
      ],
      // Files shared with the site must use this app's copies
      dedupe: ["react", "react-dom", "marked", "cheerio", "yaml", "tailwindcss"],
    },
    build: {
      outDir: "dist",
      emptyOutDir: !preview,
      chunkSizeWarningLimit: 900,
      rollupOptions: { input: here(preview ? "preview.html" : "index.html") },
    },
  };
});
