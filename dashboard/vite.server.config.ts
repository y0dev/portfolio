import { defineConfig } from "vite";

// Bundles the program for running the dashboard without Cloudflare into one file
export default defineConfig({
  resolve: { dedupe: ["marked", "cheerio", "yaml"] },
  ssr: { noExternal: true, target: "node" },
  build: {
    ssr: "server/main.ts",
    outDir: "dist-server",
    target: "node22",
    minify: false,
    rollupOptions: { output: { entryFileNames: "main.mjs" } },
  },
});
